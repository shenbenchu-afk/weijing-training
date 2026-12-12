import {bindStorage} from './storage.mjs'
import {json,readJSON,asError,fail,safeTree,plain} from './common.mjs'
import {allow,authenticate,sessionRoute,credentialsRoute} from './auth.mjs'
import {matchRoute,ingest,snapshot} from './matches.mjs'
import {statsRoute} from './stats.mjs'

export async function business(env,method,path,input,actor){
  if(!plain(input))fail(400,'invalid_input','需要 JSON 对象。')
  if(method==='GET')allow(actor,'guest','admin','read','read_write')
  else allow(actor,'admin','read_write')
  if(path==='/api/media' || path.startsWith('/api/media/')){
    if(method==='GET'&&(path==='/api/media'||input.base64))allow(actor,'admin','read','read_write')
    return (await import('./media.mjs')).mediaRoute(env,method,path,input,actor)
  }
  safeTree(input)
  if(/^\/api\/(accounts|matches|snapshots)(\/|$)/.test(path))return matchRoute(env,method,path,input,actor)
  if(/^\/api\/training-cycle(\/|$)/.test(path))return (await import('./cycles.mjs')).cycleRoute(env,method,path,input,actor)
  if(/^\/api\/(stats|rank|benchmarks|analyses)(\/|$)/.test(path))return statsRoute(env,method,path,input,actor)
  if(/^\/api\/(articles|builds|heroes|catalog)(\/|$)/.test(path))return (await import('./library.mjs')).libraryRoute(env,method,path,input,actor)
  fail(404,'not_found','没有此接口。')
}
async function handle(req,env){
  const url=new URL(req.url),path=url.pathname,method=req.method
  if(env.MCP_ONLY==='1'&&path!=='/mcp'&&path!=='/api/health'&&!path.startsWith('/oauth/')&&!path.startsWith('/.well-known/'))fail(404,'not_found','独立服务仅提供 MCP。')
  const origin=req.headers.get('Origin')
  if((path.startsWith('/oauth/')||path.startsWith('/.well-known/')))return (await import('./oauth.mjs')).oauthRoute(req,env)
  if((origin&&origin!==url.origin)||req.headers.get('Sec-Fetch-Site')==='cross-site')fail(403,'bad_origin','不允许跨站操作。')
  if(url.protocol!=='https:'&&!['127.0.0.1','localhost','[::1]'].includes(url.hostname))
    fail(403,'tls','请使用 HTTPS。')
  if(path==='/api/health'&&method==='GET')return json({ok:true,release:env.RELEASE})
  const actor=await authenticate(req,env)
  if(path==='/mcp'){
    allow(actor,'read','read_write')
    return (await import('./mcp.mjs')).handleMcp(req,env,actor,business)
  }
  if(method!=='GET'&&!(method==='HEAD'&&path==='/api/admin/helper')&&(!req.headers.has('Authorization')||path.startsWith('/api/session'))&&
     (origin!==url.origin||req.headers.get('X-WJ-Request')!=='1'))fail(403,'csrf','需要同源请求和 X-WJ-Request。')
  if(path==='/api/session'||path==='/api/session/setup')return sessionRoute(req,env,actor,path)
  if(path.startsWith('/api/admin/')){
    allow(actor,'admin')
    if(path==='/api/admin/helper'&&['GET','HEAD'].includes(method)){
      const key='releases/'+env.RELEASE+'/WJSync.exe'
      const obj=method==='HEAD'?await env.BUCKET.head(key):await env.BUCKET.get(key)
      if(!obj)fail(404,'unpublished','这个版本的 Windows 助手尚未发布。')
      return new Response(obj.body??null,{headers:{'Content-Type':'application/octet-stream','Content-Length':String(obj.size),
        'Content-Disposition':'attachment; filename="WJSync.exe"','ETag':obj.httpEtag}})
    }
    if(/^\/api\/admin\/(exports|restore)(\/|$)/.test(path))return (await import('./archive.mjs')).archiveRoute(req,env,actor.hash)
    return credentialsRoute(req,env,path)
  }
  if(path.startsWith('/api/sync/')){
    allow(actor,'sync')
    if(path==='/api/sync/status' && method==='GET'){
      return json({ok:true,scope:'sync',queueId:420,release:env.RELEASE})
    }
    if(method!=='POST')fail(405,'method','战绩与段位同步需要 POST，连接检查需要 GET。')
    const input=await readJSON(req)
    safeTree(input)
    if(path==='/api/sync/matches')return json(await ingest(env,input))
    if(path==='/api/sync/snapshots')return json(await snapshot(env,input))
    fail(404,'not_found','没有此同步接口。')
  }
  if(method!=='GET')allow(actor,'admin','read_write')
  const query=Object.fromEntries(url.searchParams)
  const input=method==='GET'?query:{...query,...await readJSON(req,path==='/api/media'?6*1024*1024:1024*1024)}
  const value=await business(env,method,path,input,actor)
  return value instanceof Response?value:json(value)
}
export default {
  async fetch(req,env){
    let response
    try{response=await handle(req,bindStorage(env))}
    catch(error){
      const e=asError(error)
      response=json({code:e.code||'failure',message:e.message},e.status,e.status===401?{'WWW-Authenticate':'Bearer realm="weijing"'}:{})
    }
    const headers=new Headers(response.headers)
    headers.set('X-Content-Type-Options','nosniff')
    headers.set('Cache-Control','private, no-store')
    headers.set('Cross-Origin-Resource-Policy','same-origin')
    // HTML form submissions may send Origin: null under no-referrer. The
    // consent form requires a verifiable Origin and always posts to itself.
    const consentPage=req.method==='GET'&&response.ok&&new URL(req.url).pathname==='/oauth/authorize'
    headers.set('Referrer-Policy',consentPage?'same-origin':'no-referrer')
    if(!headers.has('Content-Security-Policy'))headers.set('Content-Security-Policy',"default-src 'none'; sandbox")
    if(response.status===401&&new URL(req.url).pathname==='/mcp'&&env.MCP_CLIENT_ID&&env.MCP_REDIRECT_URI)
      headers.set('WWW-Authenticate','Bearer resource_metadata="'+new URL(req.url).origin+'/.well-known/oauth-protected-resource/mcp"')
    return new Response(response.body,{status:response.status,headers})
  }
}
