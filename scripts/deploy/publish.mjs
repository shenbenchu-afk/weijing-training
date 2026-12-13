// Runs on a GitHub-hosted runner using Node builtins. The release artifact is
// built without OIDC privileges. Long-lived credentials stay on Cloudflare.
import {createHash} from 'node:crypto'
import {readFile,readdir} from 'node:fs/promises'
import {extname,join} from 'node:path'
import {setTimeout as pause} from 'node:timers/promises'
import {contentType} from '../content-types.mjs'
import {chunkSize} from '../../backend/storage.mjs'

const {PUBLISH_ORIGIN,SITE_ORIGIN,MCP_ORIGIN,GITHUB_SHA}=process.env
for(const origin of [PUBLISH_ORIGIN,SITE_ORIGIN,MCP_ORIGIN]){
  if(!/^https:\/\/[a-z0-9.-]+$/.test(origin)||new URL(origin).origin!==origin)throw Error('Missing HTTPS target')
}
if(!/^[a-f0-9]{40}$/.test(GITHUB_SHA)||process.env.GITHUB_REF!=='refs/heads/main')throw Error('Expected main')
const dist='backend/.local',site=dist+'/site'
const file=name=>readFile(join(dist,'release',name))
const sha=bytes=>createHash('sha256').update(bytes).digest('hex')
const info=JSON.parse(await file('source.json'))
if(info.release!==GITHUB_SHA)throw Error('Not the artifact for this commit')

let proof
async function identity(){
  if(!proof||Date.now()>proof.renew){
    const url=new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL)
    url.searchParams.set('audience',PUBLISH_ORIGIN)
    const res=await fetch(url,{redirect:'error',headers:{Authorization:'Bearer '+process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN}})
    if(!res.ok)throw Error('GitHub identity unavailable')
    const {value}=await res.json()
    if(!value)throw Error('No signed identity')
    proof={value,renew:Date.now()+150000}
  }
  return proof.value
}
async function send(path,body,headers={}){
  for(let i=0;i<5;i++){
    const id=await identity()
    const response=await fetch(PUBLISH_ORIGIN+path,{method:'POST',body,redirect:'error',signal:AbortSignal.timeout(150000),
      headers:{Authorization:'Bearer '+id,...headers}}).catch(()=>null)
    if(response?.ok)return response.json()
    const error=await response?.json().catch(()=>null)
    const status=response?.status||0
    console.warn('Publication',path.split('/')[1],status,'upstream',error?.upstream,'codes',error?.codes)
    if([401,403,409,413,422].includes(status)||i===4)throw Error('Could not publish '+path.split('/')[1])
    await pause(2000*2**i)
  }
}

async function uploadFiles(){
  for(const [name,path,meta] of [['source','source.zip',info],['helper','WJSync.exe',info.helper]]){
    const bytes=await file(path)
    if(bytes.length!==meta.size||sha(bytes)!==meta.sha256)throw Error('Artifact integrity: '+path)
    for(let i=0;i*chunkSize<bytes.length;i++){
      const piece=bytes.subarray(i*chunkSize,(i+1)*chunkSize)
      const saved=await send('/part/'+name+'/'+meta.sha256+'/'+i,piece,{'X-Chunk-Sha256':sha(piece)})
      if(saved.stored!==piece.length)throw Error('Part size mismatch')
    }
    console.log('Verified private artifact',name,bytes.length)
  }
}

async function publishAssets(){
  const manifest=Object.create(null)
  const blobs=new Map()
  async function walk(dir){
    for(const e of await readdir(join(site,dir),{withFileTypes:true})){
      const path=dir+e.name
      if(e.name.startsWith('.')||e.isSymbolicLink())throw Error('Unexpected file in public build')
      if(e.isDirectory()){await walk(path+'/');continue}
      if(path==='_headers')continue
      if(!contentType(path)||!e.isFile())throw Error('Not a public type: '+path)
      const bytes=await readFile(join(site,path))
      const hash=createHash('sha256').update(extname(path)).update('\0').update(bytes).digest('hex').slice(0,32)
      manifest['/'+path]={hash,size:bytes.length}
      blobs.set(hash,path)
    }
  }
  await walk('')
  if(!manifest['/index.html']||!manifest['/sw.js'])throw Error('Incomplete website')
  const {buckets,receipt}=await send('/manifest',JSON.stringify({manifest}))
  if(!Array.isArray(buckets)||!receipt)throw Error('Invalid upload session')
  console.log('Static files',Object.keys(manifest).length,'requested by Cloudflare',buckets.flat().length)
  let done=buckets.length?null:receipt
  for(const bucket of buckets){
    const form=new FormData()
    for(const hash of bucket){
      const path=blobs.get(hash)
      if(!path)throw Error('Unknown asset hash')
      const bytes=await readFile(join(site,path))
      form.append(hash,new Blob([bytes.toString('base64')],{type:contentType(path)}),hash)
    }
    const result=await send('/upload',form,{'X-Asset-Session':receipt})
    if(result.receipt)done=result.receipt
  }
  if(!done)throw Error('Incomplete asset upload')
  return done
}
async function health(origin){
  for(let i=0;i<25;i++){
    const data=await fetch(origin+'/api/health',{redirect:'error',cache:'no-store',signal:AbortSignal.timeout(10000)})
      .then(r=>r.ok?r.json():null).catch(()=>null)
    if(data?.ok&&data.release===GITHUB_SHA){console.log('Healthy',origin,GITHUB_SHA);return}
    await pause(4000)
  }
  throw Error('Deployment not visible at '+origin)
}

const dir='backend/migrations'
const migrations=[]
for(const name of (await readdir(dir)).filter(n=>n.endsWith('.sql')).sort()){
  migrations.push({name,sql:await readFile(join(dir,name),'utf8')})
}
const worker=await readFile(join(dist,'dist','worker.js'))
const rules=await readFile(join(site,'_headers'))
// Keep the current schema in place during the large uploads. The uploaded
// objects become a release only after the additive migration succeeds.
const session=await publishAssets()
await uploadFiles()
const {applied}=await send('/migrations',JSON.stringify(migrations))
console.log('New migrations',applied)
const entry=await send('/release',JSON.stringify(info))
if(entry.indexed!==GITHUB_SHA)throw Error('Uncommitted release')
await send('/mcp',worker)
await health(MCP_ORIGIN)
await send('/site',worker,{'X-Asset-Session':session,'X-Asset-Headers':rules.toString('base64')})
await health(SITE_ORIGIN)
await send('/prune','{}')
console.log('Release complete.')
