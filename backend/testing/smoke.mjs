// Exercise the actual Wrangler output under its pinned workerd/Miniflare runtime.
// Uses a fresh in-memory D1 and R2 for each site. No remote resources.
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {createReadStream,createWriteStream,readFileSync,readdirSync,mkdtempSync,rmSync} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {random} from '../common.mjs'
import {chunkSize,releasePath} from '../storage.mjs'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {restoreArchive,verifyArchive,exportArchive} from '../restore.mjs'
const {Miniflare,convertV4MiniflareOptions}=createRequire(import.meta.resolve('wrangler'))('miniflare')
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'))
const dir=mkdtempSync(join(tmpdir(),'wj-accept-')),archive=join(dir,'data.zip')
const archiveSecret=random()
const releaseDir=process.env.WJ_TEST_RELEASE
const privateFiles=process.env.WJ_TEST_KV==='1'
const manifest=releaseDir&&JSON.parse(readFileSync(join(releaseDir,'source.json'),'utf8'))
async function loadPrivateRelease({bucket,db}) {
  if(privateFiles){
    for(const [name,meta] of [['source.zip',manifest],['WJSync.exe',manifest.helper]]){
      let i=0
      for await(const data of createReadStream(join(releaseDir,name),{highWaterMark:chunkSize}))
        await bucket.put(releasePath(meta.sha256,i++),data,{metadata:{size:data.byteLength}})
    }
    await db.prepare('INSERT INTO private_releases VALUES(?,?,?)').bind(manifest.release,JSON.stringify(manifest),Date.now()).run()
    return
  }
  const prefix='releases/'+manifest.release+'/'
  const upload=await bucket.createMultipartUpload(prefix+'source.zip')
  const parts=[]
  try {
    for await(const bytes of createReadStream(join(releaseDir,'source.zip'),{highWaterMark:8*1024*1024}))
      parts.push(await upload.uploadPart(parts.length+1,bytes))
    const result=await upload.complete(parts)
    assert.equal(result.size,manifest.size)
  } catch(e) {
    await upload.abort().catch(()=>{})
    throw e
  }
  await bucket.put(prefix+'source.json',JSON.stringify(manifest))
}
const runtimes=[]
const image='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
async function site(host){
  const origin='https://'+host
  const vars={ARCHIVE_SECRET:archiveSecret,RELEASE:manifest?.release??'2'.repeat(40),BOOTSTRAP_TOKEN:random(),PASSWORD_PEPPER:random()}
  const entry=readdirSync('.local/dist').find(p=>/^worker\.m?js$/.test(p))
  assert.ok(entry,'Run pnpm run build first')
  const mf=new Miniflare(convertV4MiniflareOptions({script:readFileSync(resolve('.local/dist',entry),'utf8'),
    modules:true,compatibilityFlags:config.compatibility_flags,compatibilityDate:config.compatibility_date,cf:false,
    d1Databases:['DB'],...(privateFiles?{kvNamespaces:['FILES']}:{r2Buckets:['BUCKET']}),bindings:vars}))
  runtimes.push(mf)
  const db=await mf.getD1Database('DB')
  for(const file of readdirSync('migrations').filter(x=>x.endsWith('.sql')).sort()){
    const sql=readFileSync('migrations/'+file,'utf8')
    const queries=sql.replace(/^--.*$/gm,'').split(/;(?!\s*END\b)/i).map(q=>q.trim()).filter(Boolean)
    await db.batch(queries.map(q=>db.prepare(q)))
  }
  let cookie
  const fetch=(path,options={})=>mf.dispatchFetch(origin+path,{...options,headers:{Origin:origin,'X-WJ-Request':'1',
    'Content-Type':'application/json',...(cookie?{Cookie:cookie}:{}),...options.headers}})
  const request=async(path,body,method=body?'POST':'GET',headers={})=>{
    const res=await fetch(path,{method,headers,body:body?JSON.stringify(body):undefined})
    if(!res.ok)throw Error(path+' '+res.status+' '+await res.text())
    if(res.headers.get('Set-Cookie'))cookie=res.headers.get('Set-Cookie').split(';')[0]
    return res.json()
  }
  await request('/api/session/setup',{username:'admin',password:random()},'POST',{'X-Bootstrap-Token':vars.BOOTSTRAP_TOKEN})
  return {request,fetch,db,bucket:privateFiles?await mf.getKVNamespace('FILES'):await mf.getR2Bucket('BUCKET'),endpoint:new URL('/mcp',await mf.ready)}
}
try{
  const a=await site('before.example')
  const account='workerd',matchIds=[]
  const {secret}=await a.request('/api/admin/mcp/keys',{name:'helper',scope:'sync'})
  assert.equal((await a.request('/api/sync/status',null,'GET',{Authorization:'Bearer '+secret})).scope,'sync')
  for(let i=1;i<=3;i++){
    const match={account,region:'HN1',season:'2026',queueId:420,gameId:String(i),duration:1300,win:true,champion:'Sylas',time:new Date(Date.UTC(2026,0,1,i)).toISOString(),kills:8}
    const sync=()=>a.request('/api/sync/matches',match,'POST',{Authorization:'Bearer '+secret})
    matchIds.push((await sync()).id)
    assert.equal((await sync()).action,'skipped')
  }
  const media=await a.request('/api/media',{base64:image})
  await a.request('/api/training-cycle',{account,round:12,revision:0,matchIds},'PUT')
  const article={account,section:'reviews',title:'工作记录',body:'![图]('+media.url+')',matchIds:[matchIds[0]]}
  const {id}=await a.request('/api/articles',article)
  await a.request('/api/articles/'+id,{...article,revision:1,title:'第二次记录'},'PUT')
  const matchup=await a.request('/api/articles',{account,section:'matchups',champion:'Sylas',opponent:'Ahri',role:'jungle',title:'河道视野',body:'先检查入口。'})
  await a.request('/api/analyses',{account,kind:'stats'})
  const reader=await a.request('/api/admin/mcp/keys',{name:'mcp',scope:'read'})
  const reply=await a.request('/mcp',{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_training_cycle',arguments:{account}}},
    'POST',{Authorization:'Bearer '+reader.secret})
  assert.equal(reply.result.structuredContent.reviewed,1)
  const sdk=new Client({name:'workerd-acceptance',version:'1'},{capabilities:{}})
  try{
    await sdk.connect(new StreamableHTTPClientTransport(a.endpoint,{requestInit:{headers:{Authorization:'Bearer '+reader.secret}}}))
    const result=await sdk.callTool({name:'get_article',arguments:{id}})
    assert.equal(result.structuredContent.matches[0].id,matchIds[0])
    assert.equal((await sdk.callTool({name:'get_media',arguments:{id:media.id}})).content[0].data,image)
  }finally{await sdk.close()}
  await exportArchive(archive,a.fetch,'data')
  assert.equal(verifyArchive(archive).tables.matches,3)
  async function direct(kind) {
    const {url}=await a.request('/api/admin/exports',{kind})
    const response=await a.fetch(url)
    assert.equal(response.status,200)
    const file=join(dir,'direct-'+kind+'.zip')
    await pipeline(response.body,createWriteStream(file,{flags:'wx'}))
    const header=verifyArchive(file)
    assert.equal(header.kind,kind)
    if(kind!=='source')assert.equal(header.tables.matches,3)
    if(kind!=='data')assert.equal(header.source.sha256,manifest.sha256)
  }
  await direct('data')
  let restoreFrom=archive
  if(manifest){
    await loadPrivateRelease(a)
    if(privateFiles){
      const binary=await a.fetch('/api/admin/helper')
      assert.equal(binary.status,200)
      assert.deepEqual(Buffer.from(await binary.arrayBuffer()),readFileSync(join(releaseDir,'WJSync.exe')))
    }
    for(const kind of ['source','full']){
      await direct(kind)
      const path=join(dir,kind+'.zip')
      const verified=await exportArchive(path,a.fetch,kind)
      assert.equal(verified.release,manifest.release)
      assert.equal(verified.source.sha256,manifest.sha256)
      assert.equal(verified.source.size,manifest.size)
      assert.equal(verified.kind,kind)
      if(kind==='full')restoreFrom=path
    }
    console.log('Local',privateFiles?'KV':'R2','source and full ZIPs verified against',manifest.release,manifest.size,'bytes')
  }
  const b=await site('after.example')
  await restoreArchive(restoreFrom,b.fetch)
  await assert.rejects(restoreArchive(restoreFrom,b.fetch),/已有业务数据/)
  const restored=await b.request('/api/articles/'+id)
  assert.equal(restored.matches[0].id,matchIds[0])
  assert.equal(restored.title,'第二次记录')
  assert.equal((await b.request('/api/articles/'+matchup.id)).role,'jungle')
  const cycle=await b.request('/api/training-cycle?account='+account)
  assert.deepEqual(cycle.matchIds,matchIds)
  assert.equal(cycle.round,12)
  assert.equal(cycle.progress,'1/3')
  assert.equal((await b.request('/api/matches?account='+account)).total,3)
  assert.deepEqual(restored.mediaIds,[media.id])
  assert.equal(Buffer.from(await (await b.fetch(media.url)).arrayBuffer()).toString('base64'),image)
  assert.equal((await b.request('/api/admin/mcp')).keys.length,0)
  console.log('workerd, D1 and',privateFiles?'KV':'R2','synced three games, reviewed one, verified MCP, migrated to separate empty instance, checked relations and PNG.')
}finally{
  for(const runtime of runtimes)await runtime.dispose()
  rmSync(dir,{recursive:true,force:true})
}
