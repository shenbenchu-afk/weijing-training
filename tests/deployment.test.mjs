import {test} from 'node:test'
import assert from 'node:assert/strict'
import {generateKeyPairSync,sign} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {createRequire} from 'node:module'
import {fileURLToPath} from 'node:url'
import {authorize} from '../scripts/deploy/identity.mjs'
import publish,{migrate} from '../scripts/deploy/gateway.mjs'
import worker from '../backend/worker.mjs'

const env={REPO:'team/project',REPO_ID:'1717',OWNER_ID:'2233',PUBLISH_ORIGIN:'https://deploy.example.com'}
const {privateKey,publicKey}=generateKeyPairSync('rsa',{modulusLength:2048})
const jwk=publicKey.export({format:'jwk'})
const keyFor=k=>k==='test-key'?jwk:null
const encode=o=>Buffer.from(JSON.stringify(o)).toString('base64url')

function request(changes={},changedHeader={}){
  const now=Math.floor(Date.now()/1000)
  const sha='a'.repeat(40)
  const claims={iss:'https://token.actions.githubusercontent.com',aud:env.PUBLISH_ORIGIN,
    iat:now,nbf:now,exp:now+300,repository:env.REPO,repository_id:env.REPO_ID,
    repository_owner_id:env.OWNER_ID,repository_visibility:'public',ref:'refs/heads/main',
    workflow_ref:env.REPO+'/.github/workflows/task-c.yml@refs/heads/main',workflow_sha:sha,sha,
    event_name:'push',environment:'production',runner_environment:'github-hosted',run_id:'123',run_attempt:'1',...changes}
  const token=encode({typ:'JWT',alg:'RS256',kid:'test-key',...changedHeader})+'.'+encode(claims)
  const jwt=token+'.'+sign('RSA-SHA256',Buffer.from(token),privateKey).toString('base64url')
  return new Request(env.PUBLISH_ORIGIN+'/manifest',{method:'POST',headers:{Authorization:'Bearer '+jwt}})
}
test('only the configured main workflow on a hosted GitHub runner can publish',async()=>{
  assert.deepEqual(await authorize(request(),env,keyFor),{run:'123.1',sha:'a'.repeat(40)})
  for(const change of [{exp:1},{aud:'https://other.example.com'},{repository:'other/project'},{repository_id:'000'},
    {repository_visibility:'private'},{repository_owner_id:'99'},{ref:'refs/heads/test'},{event_name:'pull_request'},
    {environment:'development'},{runner_environment:'self-hosted'},{workflow_ref:'different'},{workflow_sha:'b'.repeat(40)}]){
    await assert.rejects(authorize(request(change),env,keyFor))
  }
  await assert.rejects(authorize(request({},{alg:'none'}),env,keyFor))
  await assert.rejects(authorize(request({},{kid:'other'}),env,keyFor))
  const changed=request()
  changed.headers.set('Authorization',changed.headers.get('Authorization').slice(0,-8)+'AAAAAAAA')
  await assert.rejects(authorize(changed,env,keyFor))
  assert.equal((await publish.fetch(new Request(env.PUBLISH_ORIGIN+'/site',{method:'POST'}),env)).status,401)
})
test('workerd verifies the signed job and refuses redirects at both network boundaries',async()=>{
  const require=createRequire(new URL('../backend/package.json',import.meta.url))
  const {Miniflare,convertV4MiniflareOptions}=createRequire(require.resolve('wrangler'))('miniflare')
  const bundle=await require('esbuild').build({
    entryPoints:[fileURLToPath(new URL('../scripts/deploy/gateway.mjs',import.meta.url))],
    format:'esm',bundle:true,write:false
  })
  const keys='https://token.actions.githubusercontent.com/.well-known/jwks'
  const assets='https://api.cloudflare.com/client/v4/accounts/fixture/workers/scripts/site/assets-upload-session'
  const redirects=new Set([keys])
  const calls=[]
  const mf=new Miniflare(convertV4MiniflareOptions({
    script:bundle.outputFiles[0].text,modules:true,compatibilityDate:'2026-05-01',cf:false,
    bindings:{...env,ACCOUNT:'fixture',SITE:'site',PUBLISH_TOKEN:'fixture-only'},
    outboundService:async req=>{
      calls.push([req.url,req.headers.has('authorization')])
      if(redirects.has(req.url))return Response.redirect('https://untrusted.example.com/')
      if(req.url===keys)return Response.json({keys:[{...jwk,kid:'test-key',use:'sig',alg:'RS256'}]})
      if(req.url===assets)return Response.json({success:true,result:{jwt:'temporary',buckets:[]}})
      return new Response('Unexpected outbound request',{status:403})
    }
  }))
  async function send(){
    const {url,headers}=request()
    return mf.dispatchFetch(url,{method:'POST',headers,body:'{"manifest":{}}'})
  }
  try{
    assert.equal((await send()).status,401)
    redirects.delete(keys)
    redirects.add(assets)
    assert.equal((await send()).status,502)
    redirects.clear()
    const response=await send()
    assert.equal(response.status,200)
    const receipt=await response.json()
    assert.ok(receipt.receipt&&receipt.receipt!=='temporary')
    assert.deepEqual(calls,[[keys,false],[keys,false],[assets,true],[assets,true]])
  }finally{await mf.dispose()}
})
test('only new additive migrations run and re-deploying cannot clear data',async()=>{
  const db=new DatabaseSync(':memory:')
  try{
    db.exec("CREATE TABLE d1_migrations(id INTEGER PRIMARY KEY,name TEXT UNIQUE);INSERT INTO d1_migrations(name) VALUES ('0001_core.sql');CREATE TABLE accounts(name TEXT);INSERT INTO accounts VALUES ('user')")
    const adapter={prepare:sql=>({all:()=>({results:db.prepare(sql).all()}),run:()=>db.prepare(sql).run(),
      bind:name=>({run:()=>db.prepare(sql).run(name)})}),batch:ops=>ops.forEach(s=>s.run())}
    const initial={name:'0001_core.sql',sql:'CREATE TABLE accounts(name TEXT)'}
    const files=[initial,{name:'0002_index.sql',sql:'CREATE INDEX account_name ON accounts(name);'}]
    assert.deepEqual(await migrate(adapter,files),{applied:['0002_index.sql']})
    assert.deepEqual(await migrate(adapter,files),{applied:[]})
    await assert.rejects(migrate(adapter,[initial]))
    await assert.rejects(migrate(adapter,[...files,{name:'0003_invalid.sql',sql:'DROP TABLE accounts;'}]))
    assert.equal(db.prepare('SELECT name FROM accounts').get().name,'user')
  }finally{db.close()}
})
test('standalone MCP is healthy but exposes no admin, game, or helper endpoints',async()=>{
  const send=p=>worker.fetch(new Request('https://mcp.example.com'+p),{MCP_ONLY:'1',RELEASE:'test'})
  assert.equal((await send('/api/health')).status,200)
  assert.equal((await send('/mcp')).status,401)
  for(const p of ['/','/api/accounts','/api/admin/helper','/api/session','/api/session/setup','/api/sync/status']){
    assert.equal((await send(p)).status,404)
  }
})
