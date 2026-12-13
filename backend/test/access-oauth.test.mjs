import test from 'node:test'
import assert from 'node:assert/strict'
import {auth} from '@modelcontextprotocol/sdk/client/auth.js'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {admin,client,makeEnv,origin} from '../testing/env.mjs'
import worker from '../worker.mjs'

const serverUrl=new URL(origin+'/mcp')
async function registeredClient(scope='read',secret='sdk%+test:with:a:colon'){
  const env=Object.assign(await makeEnv(),{
    MCP_CLIENT_ID:'assistant', MCP_REDIRECT_URI:'https://client.example/oauth/callback', MCP_CLIENT_SECRET:secret
  })
  const request=await admin(env)
  const key=await (await request('/api/admin/mcp/keys','POST',{name:'sdk',scope})).json()
  const fetchFn=(input,init)=>worker.fetch(new Request(input,init),env)
  let verifier,credentials,url
  const provider={
    redirectUrl:env.MCP_REDIRECT_URI,clientMetadata:{redirect_uris:[env.MCP_REDIRECT_URI]},
    clientInformation:()=>({client_id:env.MCP_CLIENT_ID,...(secret?{client_secret:secret}:{})}),
    saveCodeVerifier:v=>{verifier=v},codeVerifier:()=>verifier,
    saveTokens:tokens=>{credentials=tokens},tokens:()=>credentials,
    redirectToAuthorization:link=>{url=link}
  }
  const login=authorizationCode=>auth(provider,{serverUrl,fetchFn,authorizationCode})
  assert.equal(await login(),'REDIRECT')
  assert.equal(url.searchParams.has('state'),false)
  assert.equal(url.searchParams.get('resource'),serverUrl.href)
  const consent=(link=url)=>fetchFn(link,{method:'POST',headers:{Origin:origin},body:new URLSearchParams({key:key.secret})})
  return {fetchFn,login,url,key,request,provider,env,consent}
}
test('official MCP SDK discovers OAuth, exchanges PKCE without optional state, refreshes, and respects parent scope',async t=>{
  const {fetchFn,login,url,key,request,provider,env,consent}=await registeredClient()
  const page=await fetchFn(url)
  assert.equal(page.status,200)
  assert.equal(page.headers.get('Referrer-Policy'),'same-origin')
  assert.equal(page.headers.get('Cache-Control'),'private, no-store')
  for(const Origin of ['null','https://unrelated.example']){
    const denied=await fetchFn(url,{method:'POST',headers:{Origin},body:new URLSearchParams({key:key.secret})})
    assert.equal(denied.status,400)
    assert.equal(denied.headers.get('Referrer-Policy'),'no-referrer')
  }
  const redirect=await consent()
  assert.equal(redirect.status,303)
  assert.equal(redirect.headers.get('Referrer-Policy'),'no-referrer')
  const callback=new URL(redirect.headers.get('Location'))
  assert.equal(callback.searchParams.has('state'),false)
  assert.equal(callback.searchParams.get('iss'),origin)
  assert.equal(await login(callback.searchParams.get('code')),'AUTHORIZED')
  const initial=provider.tokens()
  assert.equal(await login(),'AUTHORIZED')
  assert.notEqual(initial.refresh_token,provider.tokens().refresh_token)
  const sdk=new Client({name:'oauth-test',version:'1'},{capabilities:{}})
  await sdk.connect(new StreamableHTTPClientTransport(serverUrl,{authProvider:provider,fetch:fetchFn}))
  t.after(()=>sdk.close())
  assert.ok((await sdk.listTools()).tools.some(tool=>tool.name==='get_match'))
  assert.ok(!(await sdk.listTools()).tools.some(tool=>tool.name==='delete_match'))
  await assert.rejects(sdk.callTool({name:'delete_match',arguments:{id:'demo',revision:1}}),/无权/)
  const call=await client(env,{Authorization:'Bearer '+provider.tokens().access_token})
  assert.equal((await call('/api/accounts')).status,401)
  assert.equal((await request('/api/admin/mcp/keys/'+key.key.id,'DELETE')).status,204)
  assert.equal((await call('/mcp','POST',{jsonrpc:'2.0',id:1,method:'ping'})).status,401)
  assert.equal(env._db.prepare('SELECT count(*) AS n FROM oauth_grants').get().n,0)
})
test('OAuth rejects mixed, malformed, duplicated parameters and bound-resource changes, single-use grant is transactional',async()=>{
  const {fetchFn,env,url,consent,provider}=await registeredClient('read_write')
  const duplicate=new URL(url)
  duplicate.searchParams.append('client_id','other')
  assert.equal((await consent(duplicate)).status,400)
  const redirect=await consent()
  assert.equal(redirect.status,303)
  const code=new URL(redirect.headers.get('Location')).searchParams.get('code')
  const data={
    grant_type:'authorization_code',code,code_verifier:provider.codeVerifier(),
    redirect_uri:env.MCP_REDIRECT_URI,resource:serverUrl.href
  }
  const token=(params,basic)=>fetchFn(origin+'/oauth/token',{method:'POST',body:new URLSearchParams(params),
    headers:basic?{Authorization:'Basic '+btoa(basic)}:{}})
  const encoded=encodeURIComponent(env.MCP_CLIENT_ID)+':'+encodeURIComponent(env.MCP_CLIENT_SECRET)
  const post={...data,...provider.clientInformation()}
  assert.equal((await token(data,'assistant:%')).status,401)
  assert.equal((await token(post,encoded)).status,400)
  assert.equal((await token({...post,scope:'admin'})).status,400)
  assert.equal((await token({...post,resource:origin+'/api'})).status,400)
  assert.equal((await token([...Object.entries(post),['code','other']])).status,400)
  env._db.exec("CREATE TRIGGER inject_error BEFORE INSERT ON oauth_grants WHEN NEW.kind='refresh' BEGIN SELECT raise(ABORT,'test failure'); END")
  assert.equal((await token(data,encoded)).status,500)
  assert.equal(env._db.prepare('SELECT stage FROM oauth_status').get().stage,'server_error')
  env._db.exec('DROP TRIGGER inject_error')
  assert.equal(env._db.prepare('SELECT kind FROM oauth_grants').get().kind,'code')
  const result=await Promise.all([token(data,encoded),token(data,encoded)])
  assert.deepEqual(result.map(r=>r.status).sort(),[200,400])
  const pair=await result.find(r=>r.ok).json()
  const renewed=await token({grant_type:'refresh_token',refresh_token:pair.refresh_token,resource:serverUrl.href,...provider.clientInformation()})
  assert.equal(renewed.status,200)
})
test('OAuth excludes dedicated sync keys from the consent flow',async()=>{
  const {consent}=await registeredClient('sync',null)
  assert.equal((await consent()).status,403)
})
test('pre-registered public MCP clients can validate the callback issuer and complete sign-in',async t=>{
  const {fetchFn,consent,login,provider}=await registeredClient('read',null)
  const metadata=await (await fetchFn(origin+'/.well-known/oauth-authorization-server')).json()
  assert.equal(metadata.authorization_response_iss_parameter_supported,true)
  assert.deepEqual(metadata.token_endpoint_auth_methods_supported,['none'])
  const redirect=await consent()
  assert.equal(redirect.status,303)
  const callback=new URL(redirect.headers.get('Location'))
  assert.equal(callback.searchParams.get('iss'),metadata.issuer)
  assert.equal(await login(callback.searchParams.get('code')),'AUTHORIZED')
  const sdk=new Client({name:'public-client-test',version:'1'},{capabilities:{}})
  t.after(()=>sdk.close())
  await sdk.connect(new StreamableHTTPClientTransport(serverUrl,{authProvider:provider,fetch:fetchFn}))
  const result=await sdk.callTool({name:'list_accounts',arguments:{}})
  assert.ok(Array.isArray(result.structuredContent?.accounts))
})
test('public OAuth tracks consent, token exchange and actual tool discovery without storing request fields',async()=>{
  const {fetchFn,request,consent,provider,env,key}=await registeredClient('read_write',null)
  const status=async()=> (await (await request('/api/admin/mcp')).json()).keys[0].oauthStage
  const code=new URL((await consent()).headers.get('location')).searchParams.get('code')
  assert.equal(await status(),'pending')
  const params={code,grant_type:'authorization_code',client_id:env.MCP_CLIENT_ID,redirect_uri:env.MCP_REDIRECT_URI,
    code_verifier:provider.codeVerifier(),client_secret:'',scope:''}
  const token=(args,base=origin)=>fetchFn(base+'/oauth/token',{method:'POST',body:new URLSearchParams(args)})
  assert.equal((await token({...params,client_secret:'unexpected'})).status,401)
  assert.equal(await status(),'unexpected_secret')
  assert.equal((await token({...params,resource:origin+'/other'})).status,400)
  assert.equal(await status(),'resource')
  assert.equal((await token({...params,code_verifier:'x'.repeat(64)})).status,400)
  assert.equal(await status(),'verifier')
  assert.equal((await token(params,'https://other.example')).status,400)
  assert.equal((await token({...params,redirect_uri:'https://elsewhere.example'})).status,400)
  assert.equal(await status(),'redirect')
  const exchange=await token(params)
  assert.equal(exchange.status,200)
  const tokens=await exchange.json()
  assert.equal(await status(),'token')
  const call=await client(env,{Authorization:'Bearer '+tokens.access_token})
  const tools=await (await call('/mcp','POST',{jsonrpc:'2.0',id:1,method:'tools/list'})).json()
  for(const name of ['list_accounts','list_matches','create_article','get_article']){
    assert.ok(tools.result.tools.some(t=>t.name===name))
  }
  assert.equal(await status(),'tools')
  const saved=env._db.prepare('SELECT * FROM oauth_status').get()
  assert.deepEqual(Object.keys(saved).sort(),['code_expires','credential','stage','updated_at'])
  assert.equal((await token(params)).status,400)
  assert.equal(await status(),'tools')
  assert.equal((await request('/api/admin/mcp/keys/'+key.key.id,'DELETE')).status,204)
  assert.equal(env._db.prepare('SELECT count(*) AS n FROM oauth_status').get().n,0)
})
