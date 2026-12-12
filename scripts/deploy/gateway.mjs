// A separate Worker with no public data routes and no deploy credentials in CI.
// Only this Worker's operator can change the target pair or the trusted repository.
import {authorize} from './identity.mjs'
import {chunkSize,releasePath} from '../../backend/storage.mjs'
import {digest} from '../../backend/common.mjs'

const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}
const answer=(body,status=200)=>Response.json(body,{headers,status})
const requireValue=(v,status=400)=>{if(!v)throw Object.assign(Error('Rejected operation'),{status})}
const types=['source','helper']
const text=new TextEncoder()
const read=(obj,key)=>key==='source'?obj:obj.helper
const apiBase='https://api.cloudflare.com/client/v4/accounts/'

// Keep even the short-lived Cloudflare asset session inside Cloudflare. The
// opaque return ticket works only for one verified workflow run and commit.
async function seal(env,job,value,open=false){
  const key=await crypto.subtle.importKey('raw',await crypto.subtle.digest('SHA-256',text.encode('assets:'+env.PUBLISH_TOKEN)),'AES-GCM',false,['encrypt','decrypt'])
  const data=open?Uint8Array.from(atob(value),c=>c.charCodeAt(0)):text.encode(value)
  const iv=open?data.slice(0,12):crypto.getRandomValues(new Uint8Array(12))
  const algorithm={name:'AES-GCM',iv,additionalData:text.encode(job.sha+':'+job.run)}
  if(open)return new TextDecoder().decode(await crypto.subtle.decrypt(algorithm,key,data.slice(12)))
  const box=new Uint8Array(await crypto.subtle.encrypt(algorithm,key,data))
  return btoa(String.fromCharCode(...iv,...box))
}
async function cloud(env,path,method,body,contentType,token=env.PUBLISH_TOKEN){
  const res=await fetch(apiBase+env.ACCOUNT+path,{method,body,redirect:'manual',headers:{
    Authorization:'Bearer '+token,...(contentType?{'Content-Type':contentType}:{})
  }})
  const data=await res.json().catch(()=>({}))
  if(!res.ok||!data.success){
    const codes=(data.errors||[]).map(e=>Number(e.code)).slice(0,5)
    throw Object.assign(Error('Cloudflare API'),{status:502,details:{upstream:res.status,codes}})
  }
  return data.result
}
const length=req=>Number(req.headers.get('content-length'))
async function assets(req,env,job,begin){
  const name='/workers/scripts/'+env.SITE
  const content=req.headers.get('content-type')
  let result
  if(begin){
    requireValue(length(req)>0&&length(req)<4e6)
    result=await cloud(env,name+'/assets-upload-session','POST',req.body,'application/json')
  }else{
    requireValue(length(req)>0&&length(req)<100e6&&content?.startsWith('multipart/form-data;'))
    const jwt=await seal(env,job,req.headers.get('X-Asset-Session'),true)
    result=await cloud(env,'/workers/assets/upload?base64=true','POST',req.body,content,jwt)
  }
  return answer({buckets:result.buckets,receipt:result.jwt?await seal(env,job,result.jwt):null})
}

// Atomic, additive D1 changes only. Existing Wrangler migrations stay in D1.
// Complex data conversions always need a separate, reviewed migration.
export async function migrate(db,files){
  requireValue(Array.isArray(files)&&files.length>0&&files.length<200)
  const {results}=await db.prepare('SELECT name FROM d1_migrations ORDER BY id').all()
  requireValue(results.length<=files.length,409)
  const applied=[]
  for(const [i,{name,sql}] of files.entries()){
    requireValue(/^\d{4}_[a-z0-9_]+\.sql$/.test(name)&&typeof sql==='string'&&(!i||files[i-1].name<name))
    if(i<results.length){requireValue(name===results[i].name,409);continue}
    const statements=sql.replace(/^--.*$/gm,'').split(';').map(q=>q.trim()).filter(Boolean)
    requireValue(statements.length>0&&statements.length<=30)
    for(const q of statements){
      requireValue(/^(CREATE (?:UNIQUE )?(?:TABLE|INDEX) |ALTER TABLE [a-z0-9_]+ ADD (?:COLUMN )?)/i.test(q)&&
        !/\b(?:DELETE|DROP|UPDATE|REPLACE|RENAME|TRIGGER|ATTACH|INSERT|SELECT|PRAGMA|VACUUM)\b|\/\*|--/i.test(q),409)
    }
    await db.batch([...statements.map(q=>db.prepare(q)),db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name)])
    applied.push(name)
  }
  return {applied}
}

async function putPart(req,env,job,path){
  const part=path.match(/^\/part\/(source|helper)\/([a-f0-9]{64})\/(\d{1,2})$/)
  requireValue(part)
  const [,kind,sha,index]=part
  const size=length(req)
  requireValue(size>0&&size<=chunkSize&&index<32&&(kind==='source'||index==='0'))
  const key=releasePath(sha,Number(index))
  const expected=req.headers.get('X-Chunk-Sha256')
  requireValue(/^[\da-f]{64}$/.test(expected))
  const data=await req.arrayBuffer()
  requireValue(data.byteLength===size&&await digest(data)===expected,422)
  await env.FILES.put(key,data,{metadata:{size,hash:expected}})
  return answer({stored:size})
}
async function recordRelease(env,job,info){
  requireValue(info.release===job.sha&&JSON.stringify(info).length<4096)
  for(const kind of types){
    const file=read(info,kind)
    requireValue(file&&Number.isSafeInteger(file.size)&&file.size>0&&file.size<=chunkSize*(kind==='source'?32:1))
    requireValue(/^[\da-f]{64}$/.test(file.sha256)&&Number.isSafeInteger(file.crc32))
    const rows=await env.FILES.list({prefix:'bundles/'+file.sha256+'/'})
    const count=Math.ceil(file.size/chunkSize)
    for(let i=0;i<count;i++){
      const row=rows.keys.find(item=>item.name===releasePath(file.sha256,i))
      requireValue(row?.metadata?.size===Math.min(chunkSize,file.size-chunkSize*i),425)
    }
  }
  await env.DB.prepare('INSERT INTO private_releases VALUES (?,?,?) ON CONFLICT(version) DO UPDATE SET manifest=excluded.manifest,created_at=excluded.created_at')
    .bind(job.sha,JSON.stringify(info),Date.now()).run()
  return answer({indexed:job.sha})
}

async function deploy(req,env,job,isSite){
  requireValue(length(req)>0&&length(req)<8e6)
  requireValue(await env.DB.prepare('SELECT version FROM private_releases WHERE version=?').bind(job.sha).first(),409)
  const script=isSite?env.SITE:env.MCP
  const bindings=[
    {name:'DB',type:'d1',id:env.DATABASE_ID},
    {name:'FILES',type:'kv_namespace',namespace_id:env.NAMESPACE_ID},
    {name:'RELEASE',type:'plain_text',text:job.sha},
    isSite?{name:'MCP_ENDPOINT',type:'plain_text',text:env.MCP_ORIGIN+'/mcp'}:{name:'MCP_ONLY',type:'plain_text',text:'1'}
  ]
  if(env.R2_BUCKET)bindings.push({type:'r2_bucket',name:'BUCKET',bucket_name:env.R2_BUCKET})
  const metadata={main_module:'worker.js',bindings,compatibility_date:'2026-05-01',compatibility_flags:['nodejs_compat'],
    observability:{enabled:false},keep_bindings:['secret_text','secret_key'],
    annotations:{'workers/message':'main '+job.sha.slice(0,12)}}
  if(isSite){
    const jwt=await seal(env,job,req.headers.get('X-Asset-Session'),true)
    const rules=new TextDecoder().decode(Uint8Array.from(atob(req.headers.get('X-Asset-Headers')),c=>c.charCodeAt(0)))
    requireValue(rules.includes('Content-Security-Policy:')&&!rules.includes('\0'))
    metadata.assets={jwt,config:{html_handling:'auto-trailing-slash',not_found_handling:'none',
      run_worker_first:['/api/*','/mcp','/mcp/*','/oauth/*','/.well-known/*'],_headers:rules}}
  }
  const form=new FormData()
  form.append('metadata',new Blob([JSON.stringify(metadata)],{type:'application/json'}))
  form.append('worker.js',new Blob([await req.arrayBuffer()],{type:'application/javascript+module'}),'worker.js')
  const res=await cloud(env,'/workers/scripts/'+script,'PUT',form)
  requireValue(res.id===script,502)
  return answer({script,version:res.version_id,commit:job.sha})
}

// Remove only old machine-generated release bundles in this dedicated namespace.
// Keep the active build, its predecessors, and any uploads still in flight.
async function prune(env,job){
  const rows=(await env.DB.prepare('SELECT version,manifest FROM private_releases ORDER BY created_at DESC').all()).results
  if(!rows.length||rows[0].version!==job.sha||rows.length<=4)return answer({removed:0})
  const hashes=row=>types.map(k=>read(JSON.parse(row.manifest),k))
  const kept=new Set(rows.slice(0,4).flatMap(hashes).map(f=>f.sha256))
  const old=rows.at(-1)
  for(const file of hashes(old)){
    if(kept.has(file.sha256))continue
    for(let i=0;i<Math.ceil(file.size/chunkSize);i++)await env.FILES.delete(releasePath(file.sha256,i))
  }
  await env.DB.prepare('DELETE FROM private_releases WHERE version=?').bind(old.version).run()
  return answer({removed:1})
}
export default {
  async fetch(req,env){
    if(req.method!=='POST')return answer({error:'Not found'},404)
    let job
    try{job=await authorize(req,env)}catch{return answer({error:'Unauthorized'},401)}
    const path=new URL(req.url).pathname
    try{
      if(path==='/migrations')return answer(await migrate(env.DB,await req.json()))
      if(path==='/manifest'||path==='/upload')return await assets(req,env,job,path==='/manifest')
      if(path.startsWith('/part/'))return await putPart(req,env,job,path)
      if(path==='/release')return await recordRelease(env,job,await req.json())
      if(path==='/mcp'||path==='/site')return await deploy(req,env,job,path==='/site')
      if(path==='/prune')return await prune(env,job)
      return answer({error:'Not found'},404)
    }catch(e){
      return answer({error:'Publication failed',...e.details},Number.isInteger(e.status)?e.status:500)
    }
  }
}
