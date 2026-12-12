import {Buffer} from 'node:buffer'
import {crc32} from 'node:zlib'
import {allow} from './auth.mjs'
import {all,check,digest,exists,fail,fields,first,id,now,page,run} from './common.mjs'

const limit=4*1024*1024, maxSide=8192, maxPixels=8*1024*1024
const pngSignature=Buffer.from([137,80,78,71,13,10,26,10])
const invalid=()=>fail(400,'invalid_image','图片格式错误、损坏或不受支持。请转换为静态 PNG 或 JPEG。')
function dimensions(width,height) {
  if(!width||!height)invalid()
  if(width>maxSide||height>maxSide||width*height>maxPixels)
    fail(413,'image_dimensions','图片单边上限为 8192 像素，总像素不能超过 8388608。')
}

// Adam7 scanline dimensions, or one pass for a normal image. Validate filter
// bytes and the exact inflated length without retaining the decoded pixels.
async function pngRows(parts,width,height,bpp,interlace) {
  const passes=interlace?
    [[0,0,8,8],[4,0,8,8],[0,4,4,8],[2,0,4,4],[0,2,2,4],[1,0,2,2],[0,1,1,2]]:
    [[0,0,1,1]]
  const rows=[]
  let expected=0
  for(const [left,top,dx,dy] of passes) {
    if(width<=left||height<=top)continue
    const length=1+Math.ceil(Math.ceil((width-left)/dx)*bpp/8)
    for(let y=top;y<height;y+=dy){rows.push(expected);expected+=length}
  }
  if(expected>34*1024*1024)fail(413,'image_dimensions','请使用 8 位通道或较低的图片分辨率。')
  let offset=0,next=0
  try {
    const stream=new Response(Buffer.concat(parts)).body.pipeThrough(new DecompressionStream('deflate'))
    for await(const chunk of stream) {
      const end=offset+chunk.byteLength
      if(end>expected)invalid()
      while(next<rows.length && rows[next]<end)if(chunk[rows[next++]-offset]>4)invalid()
      offset=end
    }
  } catch {invalid()}
  if(offset!==expected||next!==rows.length)invalid()
}

async function png(bytes) {
  let width,height,depth,color,bpp,interlace,palette=false,afterData=false
  const data=[]
  for(let p=8,index=0;p+12<=bytes.length&&index<4096;index++) {
    const length=bytes.readUInt32BE(p),end=p+8+length
    if(end+4>bytes.length||crc32(bytes.subarray(p+4,end))!==bytes.readUInt32BE(end))invalid()
    const name=bytes.toString('latin1',p+4,p+8)
    if(!/^[A-Za-z]{2}[A-Z][A-Za-z]$/.test(name))invalid()
    if(index===0) {
      if(name!=='IHDR'||length!==13)invalid()
      width=bytes.readUInt32BE(p+8);height=bytes.readUInt32BE(p+12)
      dimensions(width,height)
      depth=bytes[p+16];color=bytes[p+17];interlace=bytes[p+20]
      const channels=[1,0,3,1,2,0,4][color]
      const allowed=color===3?[1,2,4,8]:color===0?[1,2,4,8,16]:[8,16]
      if(!channels||!allowed.includes(depth)||bytes[p+18]||bytes[p+19]||interlace>1)invalid()
      bpp=channels*depth
    } else if(name==='PLTE') {
      if(palette||data.length||color===0||color===4||!length||length%3||length>768||
          (color===3&&length>3*(1<<depth)))invalid()
      palette=true
    } else if(name==='IDAT') {
      if(afterData||color===3&&!palette)invalid()
      data.push(bytes.subarray(p+8,end))
    } else if(name==='IEND') {
      if(length||end+4!==bytes.length||!data.length)invalid()
      await pngRows(data,width,height,bpp,interlace)
      return {mime:'image/png',width,height}
    } else {
      if(/^[A-Z]/.test(name)||['acTL','fcTL','fdAT'].includes(name))invalid()
      if(data.length)afterData=true
    }
    p=end+4
  }
  invalid()
}

// Bound and walk JPEG segments, frame/component declarations, quantization and
// Huffman tables, scan headers and escaped entropy segments. No SVG or URL input.
function jpeg(bytes) {
  let width,height,mode,restarts=0,scans=0
  const components=new Map(),seen=new Set(),quant=new Set(),huffman=new Set()
  let p=2
  for(let markers=0;p<bytes.length&&markers<4096;markers++) {
    if(bytes[p++]!==255)invalid()
    while(bytes[p]===255)p++
    const code=bytes[p++]
    if(code===0xd9) {
      if(!scans||seen.size!==components.size||p!==bytes.length)invalid()
      return {mime:'image/jpeg',width,height}
    }
    if(p+2>bytes.length)invalid()
    const length=bytes.readUInt16BE(p),end=p+length
    if(length<2||end>bytes.length)invalid()
    p+=2
    if(code===0xc0||code===0xc1||code===0xc2) {
      if(mode||length<11||bytes[p]!==8)invalid()
      mode=code;height=bytes.readUInt16BE(p+1);width=bytes.readUInt16BE(p+3)
      dimensions(width,height)
      const n=bytes[p+5]
      if(![1,3,4].includes(n)||length!==8+n*3)invalid()
      for(p+=6;p<end;p+=3) {
        const key=bytes[p],h=bytes[p+1]>>4,v=bytes[p+1]&15,table=bytes[p+2]
        if(components.has(key)||!h||h>4||!v||v>4||table>3)invalid()
        components.set(key,table)
      }
    } else if(code===0xdb) {
      if(length===2)invalid()
      while(p<end) {
        const meta=bytes[p++],table=meta&15,precision=meta>>4
        if(table>3||precision>1)invalid()
        p+=64*(precision+1)
        if(p>end)invalid()
        quant.add(table)
      }
    } else if(code===0xc4) {
      if(length===2)invalid()
      while(p<end) {
        const table=bytes[p++]
        if((table&15)>3||table>0x13||p+16>end)invalid()
        let count=0,capacity=1
        for(let i=0;i<16;i++) {
          const n=bytes[p++]
          capacity=capacity*2-n
          if(capacity<=0)invalid()
          count+=n
        }
        if(!count||count>256||p+count>end)invalid()
        p+=count
        huffman.add(table)
      }
    } else if(code===0xdd) {
      if(length!==4)invalid()
      restarts=bytes.readUInt16BE(p)
    } else if(code===0xda) {
      if(!mode||++scans>128||length<8)invalid()
      const n=bytes[p++],low=bytes[end-3],high=bytes[end-2],refine=bytes[end-1]
      if(!n||n>components.size||length!==6+n*2||low>high||high>63||
          (mode!==0xc2&&(low||high!==63||refine))||
          (mode===0xc2&&(low===0?high!==0:n!==1)))invalid()
      const ids=new Set()
      for(let i=0;i<n;i++) {
        const key=bytes[p++],selector=bytes[p++]
        if(ids.has(key)||!quant.has(components.get(key))||
            (low===0&&!huffman.has(selector>>4))||(high>0&&!huffman.has(16+(selector&15))))invalid()
        ids.add(key)
        if(low===0)seen.add(key)
      }
      p=end
      let entropy=false
      while(p<bytes.length) {
        const at=bytes.indexOf(255,p)
        if(at<0)invalid()
        if(at>p)entropy=true
        const tag=bytes[at+1]
        if(tag===0){entropy=true;p=at+2;continue}
        if(tag>=0xd0&&tag<=0xd7){if(!restarts)invalid();p=at+2;continue}
        p=at;break
      }
      if(!entropy)invalid()
      continue
    } else if(!(code>=0xe0&&code<=0xef)&&code!==0xfe)invalid()
    p=end
  }
  invalid()
}

export async function inspectImage(bytes) {
  if(!(bytes instanceof Uint8Array)||!bytes.byteLength)invalid()
  if(bytes.byteLength>limit)fail(413,'image_size','图片不能超过 4 MiB。')
  const b=Buffer.from(bytes.buffer,bytes.byteOffset,bytes.byteLength)
  let meta
  if(b.subarray(0,8).equals(pngSignature))meta=await png(b)
  else if(b[0]===255&&b[1]===216)meta=jpeg(b)
  else fail(415,'unsupported_image','仅接受静态 PNG 和 JPEG 图片。')
  return {...meta,size:b.length,sha256:await digest(b),crc32:crc32(b)}
}

function decode(base64) {
  check(typeof base64==='string'&&base64.length>0&&base64.length%4===0,'base64 须为标准编码，不带数据 URL 前缀。')
  if(base64.length>4*Math.ceil(limit/3))fail(413,'image_size','图片不能超过 4 MiB。')
  const bytes=Buffer.from(base64,'base64')
  check(bytes.toString('base64')===base64,'base64 格式无效。')
  return bytes
}

const columns='id,mime,width,height,size,sha256,crc32,created_at AS createdAt'
const urlFor=id=>'/api/media/'+id
const view=row=>({...row,url:urlFor(row.id)})
const objectKey=id=>'media/'+id
const matching=(env,sha)=>first(env,'SELECT '+columns+' FROM media WHERE sha256=? ORDER BY rowid LIMIT 1',sha)

async function existingUpload(env,row,bytes,options) {
  if(!row)fail(409,'media_changed','图片已被其他请求删除，请重试。')
  const key=objectKey(row.id)
  // A missing object must be repaired at its original URL. Never overwrite an
  // object or delete one here: an administrator could be restoring this key.
  let stored=await env.BUCKET.head(key)
  if(!stored) {
    stored=await env.BUCKET.put(key,bytes,options)??await env.BUCKET.head(key)
    if(!await first(env,'SELECT id FROM media WHERE id=? AND sha256=?',row.id,row.sha256))
      fail(409,'media_changed','图片已被其他请求删除，请重试。')
  }
  if(!stored||stored.size!==row.size)fail(503,'missing_asset','媒体对象与记录不一致，请检查文件存储。')
  return view(row)
}

async function upload(env,input) {
  fields(input,['base64'])
  const bytes=decode(input.base64)
  const meta=await inspectImage(bytes)
  const options={httpMetadata:{contentType:meta.mime},onlyIf:{etagDoesNotMatch:'*'}}
  const existing=await matching(env,meta.sha256)
  if(existing)return existingUpload(env,existing,bytes,options)
  const mid=id(),key=objectKey(mid),createdAt=now()
  const result=await env.BUCKET.put(key,bytes,options)
  if(!result)fail(409,'object_conflict','媒体编号冲突，请重试。')
  let inserted
  try {
    // Serialize the final digest check with the insert. Historical backups can
    // still contain multiple IDs with the same bytes without losing references.
    inserted=await first(env,'INSERT INTO media(id,mime,size,width,height,sha256,crc32,created_at) '+
      'SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS(SELECT 1 FROM media WHERE sha256=?) RETURNING id',
      mid,meta.mime,meta.size,meta.width,meta.height,meta.sha256,meta.crc32,createdAt,meta.sha256)
  } catch(error) {
    // A write may have committed before a transport error. Clean up only after
    // confirming that this object is not attached to an existing D1 row.
    const committed=await first(env,'SELECT '+columns+' FROM media WHERE id=?',mid)
    if(committed?.sha256===meta.sha256)return view(committed)
    if(!committed)await env.BUCKET.delete(key)
    throw error
  }
  if(!inserted) {
    await env.BUCKET.delete(key)
    return existingUpload(env,await matching(env,meta.sha256),bytes,options)
  }
  return view({id:mid,...meta,createdAt})
}

async function remove(env,mid) {
  try {
    // The FK is authoritative even if an article was linked during the request.
    // Its successful deletion creates a durable cleanup ticket via trigger.
    await run(env,'DELETE FROM media WHERE id=?',mid)
  } catch(error) {
    if(/constraint|restore in progress/i.test(error.message))
      fail(409,'media_in_use','图片仍有关联文章或正在恢复，未删除文件。')
    throw error
  }
  const owner=id()
  const claimed=await first(env,'UPDATE media_deletions SET owner=? WHERE id=? AND owner IS NULL RETURNING id',owner,mid)
  if(!claimed) {
    exists(await first(env,'SELECT id FROM media_deletions WHERE id=?',mid))
    fail(409,'cleanup_busy','文件清理正在执行，请勿并发删除。')
  }
  try {
    await env.BUCKET.delete(objectKey(mid))
  } catch {
    await run(env,'UPDATE media_deletions SET owner=NULL WHERE id=? AND owner=?',mid,owner)
    fail(503,'cleanup_pending','媒体已从列表移除，文件清理失败。请重试同一删除请求。')
  }
  await run(env,'DELETE FROM media_deletions WHERE id=? AND owner=?',mid,owner)
  return {deleted:true,id:mid}
}

export async function mediaRoute(env,method,path,input,actor) {
  if(method!=='GET')allow(actor,'admin','read_write')
  else if(path==='/api/media'||input.base64)allow(actor,'admin','read','read_write')
  else allow(actor,'admin','read','read_write','guest')
  if(path==='/api/media') {
    if(method==='POST')return upload(env,input)
    if(method!=='GET')fail(405,'method','仅支持 GET 或 POST。')
    fields(input,['page'])
    const p=page(input),size=32
    const rows=await all(env,'SELECT '+columns+' FROM media ORDER BY created_at DESC,id LIMIT 33 OFFSET ?',size*(p-1))
    return {page:p,pageSize:size,hasMore:rows.length>size,media:rows.slice(0,size).map(view)}
  }
  const mid=path.match(/^\/api\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/)?.[1]
  if(!mid)fail(404,'not_found','不存在此媒体。')
  if(method==='DELETE') { fields(input,[]);return remove(env,mid) }
  if(method!=='GET')fail(405,'method','仅支持 GET 或 DELETE。')
  fields(input,['base64'])
  check(input.base64==null||['1',1,true].includes(input.base64),'base64 仅支持 1。')
  const row=exists(await first(env,'SELECT '+columns+' FROM media WHERE id=?',mid))
  const stored=await env.BUCKET.get(objectKey(mid))
  if(!stored||stored.size!==row.size)fail(503,'missing_asset','存储文件缺失或异常，请检查文件存储。')
  if(input.base64)return {...view(row),base64:Buffer.from(await stored.arrayBuffer()).toString('base64')}
  return new Response(stored.body,{headers:{'Content-Type':row.mime,'Content-Length':String(row.size),
    'X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; sandbox"}})
}
