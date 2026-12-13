import {Buffer} from 'node:buffer'
import {timingSafeEqual} from 'node:crypto'
import {check,digest,fail,first,json,random,stmt} from './common.mjs'

export const configured=env=>!!(env.MCP_CLIENT_ID&&env.MCP_REDIRECT_URI)
const audience=(env,origin)=>JSON.stringify([origin+'/mcp',env.MCP_CLIENT_ID,env.MCP_REDIRECT_URI])
const codeLifetime=90_000
// Only a code issued here can update its own attempt. Never persist request
// bodies, callback parameters, headers, or errors returned by a third party.
function exchangeStatus(env,hash,aud,stage,time){
  return stmt(env,`UPDATE oauth_status SET stage=?,updated_at=?
    WHERE (credential,code_expires) IN
    (SELECT credential,expires FROM oauth_grants WHERE hash=? AND audience=? AND kind='code')`,
    stage,time,hash,aud)
}
export async function oauthActor(req,env,token){
  if(!configured(env)||new URL(req.url).pathname!=='/mcp')return null
  return first(env,"SELECT c.id,c.scope,1 AS oauth FROM oauth_grants g JOIN credentials c ON g.credential=c.id WHERE g.hash=? AND g.kind='access' AND g.audience=? AND g.expires>?",
    await digest(token),audience(env,new URL(req.url).origin),Date.now())
}
async function form(req){
  check(/^application\/x-www-form-urlencoded(?:;|$)/i.test(req.headers.get('Content-Type')||''))
  const reader=req.body?.getReader()
  check(reader)
  let data=''
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    check(value.length+data.length<=16384,'表单过长。')
    data+=Buffer.from(value).toString('latin1')
  }
  return new URLSearchParams(Buffer.from(data,'latin1').toString('utf8'))
}
function duplicates(params){
  const keys=new Set()
  for(const k of params.keys()){
    if(keys.has(k))return true
    keys.add(k)
  }
  return false
}
const equal=async(a,b)=>timingSafeEqual(Buffer.from(await digest(a)),Buffer.from(await digest(b)))
async function authenticateClient(env,params,header){
  const {MCP_CLIENT_ID:id,MCP_CLIENT_SECRET:secret}=env
  if(header===null){
    if(params.get('client_id')!==id)return false
    return secret?equal(params.get('client_secret')||'',secret):!params.has('client_secret')
  }
  if(!secret||!/^Basic [A-Za-z0-9+/]+={0,2}$/i.test(header))return false
  // The SDK sends the raw pair. RFC 6749 clients may form-encode each part.
  const pair=Buffer.from(header.slice(6),'base64').toString('utf8')
  if(await equal(pair,id+':'+secret))return true
  const split=pair.indexOf(':')
  if(split<1)return false
  const decode=value=>decodeURIComponent(value.replaceAll('+',' '))
  try{return decode(pair.slice(0,split))===id&&equal(decode(pair.slice(split+1)),secret)}
  catch{return false}
}
async function rotate(env,hash,kind,challenge,aud){
  // Every statement uses the same expiry boundary. A retry can only mint a
  // pair if its grant still exists, and a failed insert rolls back the batch.
  const access='wa_'+random(),next='wr_'+random(),time=Date.now()
  const where=' WHERE hash=? AND kind=? AND challenge=? AND audience=? AND expires>?'
  const args=[hash,kind,challenge,aud,time]
  const issue=(key,type,ttl)=>stmt(env,
    "INSERT INTO oauth_grants SELECT ?,credential,?,audience,'',? FROM oauth_grants"+where,
    key,type,time+ttl*1000,...args)
  const results=await env.DB.batch([
    issue(await digest(access),'access',3600),issue(await digest(next),'refresh',30*86400),
    ...(kind==='code'?[stmt(env,`UPDATE oauth_status SET stage='token',updated_at=?
      WHERE (credential,code_expires) IN (SELECT credential,expires FROM oauth_grants`+where+')',time,...args)]:[]),
    stmt(env,'DELETE FROM oauth_grants'+where,...args),
    stmt(env,'DELETE FROM oauth_grants WHERE expires<=?',time)
  ])
  const consumed=results.at(-2)
  if(!consumed.meta.changes)return json({error:'invalid_grant'},400)
  return json({access_token:access,token_type:'Bearer',expires_in:3600,refresh_token:next,scope:'mcp'})
}
const esc=s=>s.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;')
export async function oauthRoute(req,env){
  if(!configured(env))fail(404,'oauth_disabled','此站点未配置 OAuth。')
  const {origin,pathname:p,searchParams:q}=new URL(req.url),resource=origin+'/mcp'
  const redirect=new URL(env.MCP_REDIRECT_URI)
  check(redirect.protocol==='https:'&&!redirect.hash&&!redirect.username&&!redirect.password&&origin.startsWith('https://'),'请核对 HTTPS 回调地址。')
  if(req.method==='GET'&&['/.well-known/oauth-protected-resource/mcp','/.well-known/oauth-protected-resource'].includes(p))
    return json({resource,authorization_servers:[origin],scopes_supported:['mcp'],bearer_methods_supported:['header']})
  if(p==='/.well-known/oauth-authorization-server'&&req.method==='GET')return json({
    issuer:origin,authorization_endpoint:origin+'/oauth/authorize',token_endpoint:origin+'/oauth/token',
    authorization_response_iss_parameter_supported:true,
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],scopes_supported:['mcp'],
    code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:env.MCP_CLIENT_SECRET?['client_secret_basic','client_secret_post']:['none']
  })
  const aud=audience(env,origin)
  if(p==='/oauth/authorize'&&['GET','POST'].includes(req.method)){
    check(!duplicates(q)&&q.get('client_id')===env.MCP_CLIENT_ID&&q.get('redirect_uri')===redirect.href&&q.get('response_type')==='code'
      &&q.get('code_challenge_method')==='S256'&&/^[\w-]{43}$/.test(q.get('code_challenge')||'')
      &&(!q.has('state')||(q.get('state')&&q.get('state').length<=2048))&&q.get('resource')===resource&&(!q.has('scope')||q.get('scope')==='mcp'),'授权请求参数无效。')
    if(req.method==='GET')return new Response('<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><title>未境之事 · 授权</title><h1>授权 '+esc(env.MCP_CLIENT_ID)+'</h1><p>回调地址 '+esc(redirect.href)+'</p><p>请确认这是你发起的连接。仅输入为此客户端新建的 AI 密钥。读写密钥允许修改或删除业务记录。可在设置页撤销。</p><form method="post"><label>AI 密钥 <input type="password" name="key" required autocomplete="off"></label><button>授权并返回</button></form></html>',
      {headers:{'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; frame-ancestors 'none'; base-uri 'none'"}})
    check(req.headers.get('Origin')===origin,'授权必须同源提交。')
    const body=await form(req)
    check(!duplicates(body),'授权参数重复。')
    const token=body.get('key')
    const cred=token&&await first(env,"SELECT id FROM credentials WHERE hash=? AND scope IN ('read','read_write')",await digest(token))
    if(!cred)fail(403,'access_denied','请使用有效的 AI 密钥。')
    const code=random()
    const time=Date.now(),expires=time+codeLifetime
    await env.DB.batch([
      stmt(env,'DELETE FROM oauth_grants WHERE expires<=?',time),
      stmt(env,"INSERT INTO oauth_grants VALUES(?,?,'code',?,?,?)",await digest(code),cred.id,aud,q.get('code_challenge'),expires),
      stmt(env,`INSERT INTO oauth_status (credential,code_expires,stage,updated_at) VALUES(?,?,'pending',?)
        ON CONFLICT(credential) DO UPDATE SET code_expires=excluded.code_expires,stage='pending',updated_at=excluded.updated_at`,
        cred.id,expires,time)
    ])
    redirect.searchParams.set('code',code)
    if(q.has('state'))redirect.searchParams.set('state',q.get('state'))
    redirect.searchParams.set('iss',origin)
    return new Response(null,{status:303,headers:{Location:redirect.href}})
  }
  if(p!=='/oauth/token'||req.method!=='POST')fail(404,'not_found','未知端点。')
  let params
  try{params=await form(req)}catch{return json({error:'invalid_request'},400)}
  const h=req.headers.get('Authorization')
  const refresh=params.get('grant_type')==='refresh_token'
  const hash=await digest(params.get(refresh?'refresh_token':'code')||'')
  async function reject(error,stage=error){
    if(!refresh&&params.get('code'))await exchangeStatus(env,hash,aud,stage,Date.now()).run()
    if(error==='invalid_client')return json({error},401,h?{'WWW-Authenticate':'Basic realm="mcp"'}:{})
    return json({error},400)
  }
  if(duplicates(params))return reject('invalid_request','duplicate')
  // RFC 6749 §3.2 treats a field with no value as omitted. Check duplicates first.
  for(const field of ['client_secret','scope'])if(params.get(field)==='')params.delete(field)
  if(h!==null&&(params.has('client_id')||params.has('client_secret')))return reject('invalid_request','mixed_auth')
  if(!await authenticateClient(env,params,h)){
    const unexpectedSecret=!env.MCP_CLIENT_SECRET&&(h!==null||params.has('client_secret'))
    return reject('invalid_client',unexpectedSecret?'unexpected_secret':'invalid_client')
  }
  if(params.has('scope')&&params.get('scope')!=='mcp')return reject('invalid_scope')
  if(!refresh&&params.get('grant_type')!=='authorization_code')return reject('unsupported_grant_type')
  // A public client may omit the already selected, single resource at exchange.
  // The grant is always checked against the exact origin, client and callback.
  if((params.has('resource')||env.MCP_CLIENT_SECRET)&&params.get('resource')!==resource)return reject('invalid_target','resource')
  if(!refresh&&params.get('redirect_uri')!==redirect.href)return reject('invalid_target','redirect')
  const verifier=params.get('code_verifier')||''
  if(!refresh&&!/^[\w.~\-]{43,128}$/.test(verifier))return reject('invalid_grant','verifier')
  const challenge=refresh?'':Buffer.from(await digest(verifier),'hex').toString('base64url')
  let response
  try{
    response=await rotate(env,hash,refresh?'refresh':'code',challenge,aud)
  }catch(error){
    if(!refresh)await exchangeStatus(env,hash,aud,'server_error',Date.now()).run()
    throw error
  }
  if(!refresh&&response.status===400)return reject('invalid_grant','verifier')
  return response
}
