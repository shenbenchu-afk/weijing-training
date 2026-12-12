import {test} from 'node:test'
import assert from 'node:assert/strict'
import {crc32,deflateSync} from 'node:zlib'
import {makeEnv,client,admin} from '../testing/env.mjs'
import {inspectImage} from '../media.mjs'

const validPNG=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64')
// Two opaque test pixels encoded by System.Drawing.
const validJPG=Buffer.from('/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwgJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/2wBDAQkJCQwLDBgNDRgyIRwhMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjIyMjL/wAARCAABAAIDASIAAhEBAxEB/8QAHwAAAQUBAQEBAQEAAAAAAAAAAAECAwQFBgcICQoL/8QAtRAAAgEDAwIEAwUFBAQAAAF9AQIDAAQRBRIhMUEGE1FhByJxFDKBkaEII0KxwRVS0fAkM2JyggkKFhcYGRolJicoKSo0NTY3ODk6Q0RFRkdISUpTVFVWV1hZWmNkZWZnaGlqc3R1dnd4eXqDhIWGh4iJipKTlJWWl5iZmqKjpKWmp6ipqrKztLW2t7i5usLDxMXGx8jJytLT1NXW19jZ2uHi4+Tl5ufo6erx8vP09fb3+Pn6/8QAHwEAAwEBAQEBAQEBAQAAAAAAAAECAwQFBgcICQoL/8QAtREAAgECBAQDBAcFBAQAAQJ3AAECAxEEBSExBhJBUQdhcRMiMoEIFEKRobHBCSMzUvAVYnLRChYkNOEl8RcYGRomJygpKjU2Nzg5OkNERUZHSElKU1RVVldYWVpjZGVmZ2hpanN0dXZ3eHl6goOEhYaHiImKkpOUlZaXmJmaoqOkpaanqKmqsrO0tba3uLm6wsPExcbHyMnK0tPU1dbX2Nna4uPk5ebn6Onq8vP09fb3+Pn6/9oADAMBAAIRAxEAPwD5/ooooA//2Q==','base64')
const upload={base64:validPNG.toString('base64')}
const status=expected=>e=>e.status===expected

function chunk(type,data) {
  const out=Buffer.alloc(data.length+12)
  out.writeUInt32BE(data.length);out.write(type,4);data.copy(out,8)
  out.writeUInt32BE(crc32(out.subarray(4,-4)),out.length-4)
  return out
}
function png(width,height,rows,extra=[]) {
  const header=Buffer.alloc(13)
  header.writeUInt32BE(width);header.writeUInt32BE(height,4)
  header[8]=8;header[9]=6
  return Buffer.concat([validPNG.subarray(0,8),chunk('IHDR',header),...extra,
    chunk('IDAT',deflateSync(rows)),chunk('IEND',Buffer.alloc(0))])
}
test('PNG scanlines, dimensions, CRC and format restrictions',async()=>{
  assert.deepEqual(await inspectImage(validPNG),{
    mime:'image/png',size:68,width:1,height:1,crc32:1896493875,
    sha256:'431ced6916a2a21a156e38701afe55bbd7f88969fbbfc56d7fe099d47f265460'
  })
  const corrupt=Buffer.from(validPNG)
  corrupt[45]^=1
  for(const invalid of [corrupt,validPNG.subarray(0,-1),validPNG.subarray(0,8),
    Buffer.concat([validPNG,Buffer.from('<script>')]),png(1,1,Buffer.alloc(40000)),png(1,1,Buffer.alloc(4)),
    png(1,1,Buffer.of(9,0,0,0,0)),png(1,1,Buffer.alloc(5),[chunk('acTL',Buffer.alloc(8))])])
    await assert.rejects(inspectImage(invalid),status(400))
  await assert.rejects(inspectImage(png(8193,1,Buffer.of(0))),status(413))
  await assert.rejects(inspectImage(png(4000,4000,Buffer.of(0))),status(413))
  await assert.rejects(inspectImage(Buffer.alloc(4194305)),status(413))
  await assert.rejects(inspectImage(Buffer.from('<svg onload="example"/>')),status(415))
  assert.equal((await inspectImage(png(96,120,Buffer.alloc(120*385)))).height,120)
})

test('JPEG marker and scan constraints',async()=>{
  const valid=await inspectImage(validJPG)
  assert.equal(valid.mime,'image/jpeg')
  assert.equal(valid.width,2)
  assert.equal(valid.height,1)
  const broken=Buffer.from(validJPG)
  broken.writeUInt16BE(0,4)
  const huge=Buffer.from(validJPG)
  huge.writeUInt16BE(9900,huge.indexOf(Buffer.of(255,192))+7)
  await assert.rejects(inspectImage(huge),status(413))
  for(const invalid of [broken,Buffer.of(255,216,255,217),validJPG.subarray(0,-1),
    Buffer.concat([validJPG,validPNG]),Buffer.concat([validJPG.subarray(0,20),Buffer.of(255,217)])])
    await assert.rejects(inspectImage(invalid),status(400))
})

async function data(request,path,method,body) {
  const res=await request(path,method,body)
  const value=await res.json()
  assert.equal(res.ok,true,res.status+' '+JSON.stringify(value))
  return value
}
async function token(env,request,scope) {
  const {secret}=await data(request,'/api/admin/mcp/keys','POST',{scope,name:'media-test-'+scope})
  return client(env,{Authorization:'Bearer '+secret})
}
test('parallel identical uploads keep one object and repair missing bytes at the same URL',async t=>{
  const env=await makeEnv(),request=await admin(env)
  t.after(()=>env._db.close())
  const put=env.BUCKET.put.bind(env.BUCKET),keys=[]
  // Hold both R2 puts until both requests have missed the initial digest lookup.
  let unlock
  const barrier=new Promise(resolve=>{unlock=resolve})
  env.BUCKET.put=async(key,...args)=>{
    keys.push(key)
    if(keys.length===2)unlock()
    await barrier
    return put(key,...args)
  }
  const [a,b]=await Promise.all([1,2].map(()=>data(request,'/api/media','POST',upload)))
  assert.equal(a.id,b.id)
  assert.equal((await data(request,'/api/media')).media.length,1)
  assert.equal((await Promise.all(keys.map(key=>env.BUCKET.head(key)))).filter(Boolean).length,1)
  await env.BUCKET.delete('media/'+a.id)
  assert.equal((await request(a.url)).status,503)
  assert.equal((await data(request,'/api/media','POST',upload)).url,a.url)
  assert.deepEqual(Buffer.from(await (await request(a.url)).arrayBuffer()),validPNG)
})

test('Markdown preserves tables, math and static diagrams and rejects unsafe fences after entity decoding',async t=>{
  const env=await makeEnv(),request=await admin(env)
  t.after(()=>env._db.close())
  await data(request,'/api/snapshots','POST',{account:'test',region:'HN1',season:'2025',time:'2025-01-01T00:00:00Z',
    rank:'钻石',division:'II',lp:22,source:'fixture'})
  const media=await data(request,'/api/media','POST',upload)
  const post=body=>({account:'test',section:'insights',title:'复盘记录',body})
  const good=[
    '|符文|伤害|\n|---|---|\n|A|12|', '$x < 2$ 和 $\\frac{1}{2}$',
    '~~~mermaid title\nflowchart LR\n A --> B\n~~~',
    '~~~dot\ndigraph { A -> B }\n~~~',
    '~~~svg title\n<svg viewBox="0 0 20 20" xmlns="http://www.w3.org/2000/svg"><g><circle cx="10" cy="10" r="3" fill="#c0ffee"/><text x="0" y="12">测试</text></g></svg>\n~~~',
    '[![图]('+media.url+')](https://example.test/)'
  ].join('\n\n')
  const result=await data(request,'/api/articles','POST',post(good))
  assert.deepEqual(result.mediaIds,[media.id])
  assert.equal((await data(request,'/api/articles/'+result.id)).body,good)
  for(const bad of [
    '~~~mermaid title\n%% {init: {}}\nflowchart LR\nA --> B\n~~~',
    '~~~merm&#97;id\nclick A foo\n~~~',
    '~~~svg title\n<svg onload="foo()"></svg>\n~~~',
    '~~~svg\n<svg><g></svg></g>\n~~~',
    '~~~svg\n<svg><path fill="url(#x)"/></svg>\n~~~',
    '~~~svg\n<svg><use href="#a"/></svg>\n~~~',
    '~~~svg\n<svg><rect width="2" width="4"/></svg>\n~~~',
    '~~~svg\n<svg><path'+' '.repeat(22000)+'\n~~~',
    '~~~dot custom\ndigraph { a [image="x.png"] }\n~~~',
    '[![图](https://example.test/x.png)](https://example.test/)',
    '[危险](jav&#x61;script:foo)', '![图](/api/media/'+'-'.repeat(36)+')'
  ])assert.equal((await request('/api/articles','POST',post(bad))).status,400,bad.slice(0,80))
})

test('shared media, public image, privileged list and bytes, article refs and permission scopes',async()=>{
  const env=await makeEnv(),request=await admin(env),guest=await client(env)
  const writer=await token(env,request,'read_write'),reader=await token(env,request,'read')
  const sync=await token(env,request,'sync')
  assert.equal((await guest('/api/media')).status,401)
  assert.equal((await guest('/api/media','POST',upload)).status,401)
  assert.equal((await reader('/api/media','POST',upload)).status,403)
  assert.equal((await sync('/api/media','POST',upload)).status,403)
  assert.equal((await writer('/api/media','POST',{base64:'not?'})).status,400)
  assert.equal((await writer('/api/media','POST',{...upload,name:'wrong.jpg'})).status,400)
  const media=await data(writer,'/api/media','POST',upload)
  assert.equal((await data(request,'/api/media','POST',upload)).id,media.id)
  assert.equal(media.url,'/api/media/'+media.id)
  const link=media.url
  const binary=await guest(link)
  assert.equal(binary.status,200)
  assert.equal(binary.headers.get('content-type'),'image/png')
  assert.equal(binary.headers.get('x-content-type-options'),'nosniff')
  assert.deepEqual(Buffer.from(await binary.arrayBuffer()),validPNG)
  assert.equal((await guest(link+'?base64=1')).status,401)
  assert.equal((await data(reader,link+'?base64=1')).base64,upload.base64)
  assert.equal((await data(reader,'/api/media')).media.length,1)
  assert.equal((await data(reader,'/api/media?page=2')).media.length,0)
  assert.equal((await reader(link,'DELETE',{})).status,403)
  await data(request,'/api/snapshots','POST',{account:'test',region:'HN1',season:'2025',time:'2025-01-01T00:00:00Z',
    rank:'钻石',division:'II',lp:22,source:'fixture'})
  const article={account:'test',section:'insights',title:'配图测试',body:'![图片]('+link+')'}
  const a=await data(writer,'/api/articles','POST',article)
  const b=await data(writer,'/api/articles','POST',{...article,body:'第二篇',mediaIds:[media.id]})
  assert.deepEqual(a.mediaIds,[media.id])
  assert.equal((await request(link,'DELETE',{})).status,409)
  await data(writer,'/api/articles/'+a.id,'PUT',{...article,body:'已替换',revision:1})
  assert.equal((await request(link,'DELETE',{})).status,409)
  assert.ok(await env.BUCKET.head('media/'+media.id))
  await data(writer,'/api/articles/'+b.id,'DELETE',{revision:1})
  await data(request,link,'DELETE',{})
  assert.equal((await guest(link)).status,404)
  assert.equal(await env.BUCKET.head('media/'+media.id),null)
  assert.equal((await writer('/api/articles','POST',article)).status,409)
  env._db.close()
})

test('R2 failure persists a single retryable ticket and excludes restoration to the same key',async()=>{
  const env=await makeEnv(),request=await admin(env)
  const file=await data(request,'/api/media','POST',upload)
  const remove=env.BUCKET.delete
  env.BUCKET.delete=async()=>{throw new Error('fixture')}
  assert.equal((await request(file.url,'DELETE',{})).status,503)
  assert.equal((await request(file.url)).status,404)
  assert.ok(await env.BUCKET.head('media/'+file.id))
  const restore=()=>env._db.prepare("INSERT INTO archive_jobs VALUES('job','restore','a',?,'{}','sig')").run(Date.now()+120000)
  assert.throws(restore,/media deletion pending/)
  let release,locked
  const hold=new Promise(resolve=>{release=resolve})
  const ready=new Promise(resolve=>{locked=resolve})
  env.BUCKET.delete=async key=>{locked();await hold;await remove(key)}
  const once=request(file.url,'DELETE',{})
  await ready
  assert.equal((await request(file.url,'DELETE',{})).status,409)
  assert.throws(restore,/media deletion pending/)
  release()
  assert.equal((await once).status,200)
  assert.equal(await env.BUCKET.head('media/'+file.id),null)
  assert.equal(env._db.prepare('SELECT count(*) n FROM media_deletions').get().n,0)
  restore()
  const added=await data(request,'/api/media','POST',upload)
  assert.equal((await request(added.url,'DELETE',{})).status,409)
  assert.deepEqual(Buffer.from(await (await request(added.url)).arrayBuffer()),validPNG)
  env._db.close()
})
