import {createRequire} from 'node:module'
import {randomBytes} from 'node:crypto'
import {createReadStream,existsSync} from 'node:fs'
import {mkdir,readFile,readdir,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {verifyRelease} from './publish.mjs'

const base=fileURLToPath(new URL('./',import.meta.url))
const {Miniflare,convertV4MiniflareOptions}=createRequire(import.meta.resolve('wrangler'))('miniflare')
const load=async file=>JSON.parse(await readFile(file,'utf8'))

async function settings(directory){
  await mkdir(directory,{recursive:true,mode:0o700})
  const file=join(directory,'private.json')
  if(!existsSync(file)){
    const secret=()=>randomBytes(32).toString('hex')
    await writeFile(file,JSON.stringify({PASSWORD_PEPPER:secret(),ARCHIVE_SECRET:secret(),BOOTSTRAP_TOKEN:secret()}),
      {mode:0o600,flag:'wx'})
  }
  const {PASSWORD_PEPPER,ARCHIVE_SECRET,BOOTSTRAP_TOKEN}=await load(file)
  const keys=[PASSWORD_PEPPER,ARCHIVE_SECRET,BOOTSTRAP_TOKEN]
  if(keys.some(k=>!/^[a-f0-9]{64}$/.test(k))||new Set(keys).size!==keys.length)throw Error('本机密钥文件异常，请从备份还原。')
  return {PASSWORD_PEPPER,ARCHIVE_SECRET,BOOTSTRAP_TOKEN}
}
async function migrate(db){
  const dir=join(base,'migrations')
  await db.prepare('CREATE TABLE IF NOT EXISTS d1_migrations (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE, applied_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP)').run()
  const applied=new Set((await db.prepare('SELECT name FROM d1_migrations').all()).results.map(r=>r.name))
  for(const name of (await readdir(dir)).filter(s=>s.endsWith('.sql')).sort()){
    if(applied.has(name))continue
    const sql=await readFile(join(dir,name),'utf8')
    const parts=sql.replace(/^--.*$/gm,'').split(/;(?!\s*END\b)/i).map(q=>q.trim()).filter(Boolean)
    await db.batch([...parts.map(q=>db.prepare(q)),db.prepare('INSERT INTO d1_migrations (name) VALUES (?)').bind(name)])
  }
}
export async function loadSource(bucket,dir,info){
  const prefix='releases/'+info.release+'/'
  const file=join(dir,'source.zip')
  const existing=await bucket.get(prefix+'source.json')
  if(existing && (await existing.json()).sha256===info.sha256 && (await bucket.head(prefix+'source.zip'))?.size===info.size)return
  await verifyRelease(file,info)
  const upload=await bucket.createMultipartUpload(prefix+'source.zip')
  const parts=[]
  try {
    for await(const chunk of createReadStream(file,{highWaterMark:8*1024*1024}))
      parts.push(await upload.uploadPart(parts.length+1,chunk))
    const result=await upload.complete(parts)
    if(result.size!==info.size)throw Error('本机源码包写入失败')
  }catch(e){await upload.abort().catch(()=>{});throw e}
  await bucket.put(prefix+'source.json',JSON.stringify(info))
}
export async function startWorker(directory,releaseDir){
  const config=await load(join(base,'wrangler.jsonc'))
  const dist=join(base,'.local/dist')
  const file=(await readdir(dist)).find(p=>/^worker\.m?js$/.test(p))
  const keys=await settings(directory)
  const distribution=join(base,'../RELEASE.json')
  const info=existsSync(distribution)?await load(distribution):null
  let manifest=existsSync(join(releaseDir,'source.json'))?await load(join(releaseDir,'source.json')):null
  if(!manifest&&info?.sha256){
    releaseDir=join(directory,'releases',info.release)
    if(existsSync(join(releaseDir,'source.json')))manifest=await load(join(releaseDir,'source.json'))
  }
  const RELEASE=manifest?.release??info?.release??'local'
  const mf=new Miniflare(convertV4MiniflareOptions({
    script:await readFile(join(dist,file),'utf8'),modules:true,
    compatibilityFlags:config.compatibility_flags,compatibilityDate:config.compatibility_date,cf:false,
    d1Databases:['DB'],r2Buckets:['BUCKET'],bindings:{...keys,RELEASE},
    resourcePersistencePath:join(directory,'state'),isolatedResourcePersistencePath:join(directory,'state/isolated')
  }))
  try {
    const db=await mf.getD1Database('DB')
    await migrate(db)
    const bucket=await mf.getR2Bucket('BUCKET')
    const packaged=join(releaseDir,'WJSync.exe')
    const helper=manifest?.helper&&existsSync(packaged)?packaged:join(base,'../helper/dist/WJSync.exe')
    if(helper===packaged)await verifyRelease(helper,manifest.helper)
    if(existsSync(helper))await bucket.put('releases/'+RELEASE+'/WJSync.exe',await readFile(helper))
    let pending
    return {
      async request(url,init,local) {
        const path=new URL(url).pathname
        const setup=local&&path==='/api/session/setup'&&init.method==='POST'&&init.headers.origin===new URL(url).origin
        if(setup)init.headers['x-bootstrap-token']=keys.BOOTSTRAP_TOKEN
        if((manifest||info?.sha256)&&path==='/api/admin/exports'&&init.method==='POST'&&init.headers.cookie){
          let kind
          try{kind=JSON.parse(init.body).kind}catch{}
          if(['source','full'].includes(kind)){
            const check=await mf.dispatchFetch(new URL('/api/session',url).href,{headers:{cookie:init.headers.cookie}})
            if((await check.json()).role==='admin'){
              pending??=(async()=>{
                if(!manifest){
                  const {localSource}=await import('../scripts/local-source.mjs')
                  manifest=await localSource(join(base,'..'),releaseDir,info)
                }
                await loadSource(bucket,releaseDir,manifest)
              })().catch(err=>{pending=null;throw err})
              await pending
            }
          }
        }
        const response=await mf.dispatchFetch(url,init)
        if(local&&path==='/api/session'&&init.method==='GET'&&response.ok) {
          const result=await response.json()
          if(result.role==='guest')result.setupRequired=!(await db.prepare('SELECT 1 FROM admin LIMIT 1').first())
          return Response.json(result,{headers:{'cache-control':'private, no-store','x-content-type-options':'nosniff'}})
        }
        return response
      },
      close:()=>mf.dispose()
    }
  }catch(e){await mf.dispose();throw e}
}
