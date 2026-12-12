// R2 is the primary object store. When R2 has not been activated, use immutable
// private KV objects with an atomic D1 index. These bindings are never public.
import {first,run,digest,fail} from './common.mjs'

const unavailable=()=>fail(503,'storage_pending','文件暂时无法读取，请稍后重试。')
const encoder=new TextEncoder()
export const chunkSize=8*1024*1024
export function releasePath(sha,part){
  if(!/^[\da-f]{64}$/.test(sha)||!Number.isSafeInteger(part)||part<0)throw Error('Invalid release part')
  return 'bundles/'+sha+'/'+part
}

// KV can pipe directly into the ZIP or a standalone download. workerd cannot
// pipe an intermediate FixedLengthStream into a second TransformStream.
async function pipeParts(kv,meta,writable){
  const count=Math.ceil(meta.size/chunkSize)
  if(count>40||count<1)unavailable()
  for(let i=0;i<count;i++){
    const {value,metadata}=await kv.getWithMetadata(releasePath(meta.sha256,i),'stream')
    if(!value||metadata?.size!==Math.min(chunkSize,meta.size-i*chunkSize)){
      await value?.cancel()
      unavailable()
    }
    await value.pipeTo(writable,{preventClose:true})
  }
}
function releaseFile(kv,meta){
  let body
  return {
    ...file(meta),
    writeTo:writable=>pipeParts(kv,meta,writable),
    get body(){
      if(!body){
        const stream=typeof FixedLengthStream==='function'?new FixedLengthStream(meta.size):new TransformStream()
        body=stream.readable
        this.writeTo(stream.writable).then(()=>stream.writable.close()).catch(e=>stream.writable.abort(e).catch(()=>{}))
      }
      return body
    },
    arrayBuffer(){return new Response(this.body).arrayBuffer()},
    text(){return new Response(this.body).text()}
  }
}
function file(meta,body){
  const info={size:meta.size,etag:meta.sha256,httpEtag:'"'+meta.sha256+'"'}
  return body?{...info,body,arrayBuffer:()=>new Response(body).arrayBuffer(),text:()=>new Response(body).text()}:info
}
export function bindStorage(env){
  if(!env.FILES)return env
  const kv=env.FILES,primary=env.BUCKET
  // A manifest cannot be reused across requests, versions or accounts.
  const manifests=new Map()
  const info=name=>first(env,'SELECT size,sha256,object_key FROM private_files WHERE name=?',name)
  async function get(name,body){
    if(primary){
      const found=await (body?primary.get(name):primary.head(name))
      if(found)return found
    }
    const match=/^releases\/([0-9a-f]{40})\/(source\.json|source\.zip|WJSync\.exe)$/.exec(name)
    if(match){
      const [,version,kind]=match
      if(!manifests.has(version))manifests.set(version,first(env,'SELECT manifest FROM private_releases WHERE version=?',version))
      const row=await manifests.get(version)
      if(!row)return null
      if(kind==='source.json'){
        const bytes=encoder.encode(row.manifest)
        return file({size:bytes.length,sha256:await digest(bytes)},body&&new Response(bytes).body)
      }
      const release=JSON.parse(row.manifest)
      const meta=kind==='source.zip'?release:release.helper
      if(!meta||version!==release.release)return null
      return body?releaseFile(kv,meta):file(meta)
    }
    if(!name.startsWith('media/'))return null
    const row=await info(name)
    if(!row)return null
    if(!body)return file(row)
    const data=await kv.get(row.object_key,'stream')
    if(!data)unavailable()
    return file(row,data)
  }
  const bucket={
    get:name=>get(name,true),head:name=>get(name,false),
    async put(name,bytes,opts){
      if(!/^media\/[0-9a-f-]{36}$/.test(name)||opts?.onlyIf?.etagDoesNotMatch!=='*')throw Error('Expected an immutable image')
      if(await info(name))return null
      if(primary)return primary.put(name,bytes,opts)
      const key='images/'+crypto.randomUUID()
      const sha=await digest(bytes)
      await kv.put(key,bytes)
      // Never overwrite a concurrent restore. An ambiguous D1 timeout must
      // not cause a committed object to be removed.
      const result=await run(env,'INSERT OR IGNORE INTO private_files VALUES(?,?,?,?)',name,key,bytes.byteLength,sha)
      if(result.meta.changes!==1){await kv.delete(key);return null}
      return file({size:bytes.byteLength,sha256:sha})
    },
    async delete(name){
      if(!name.startsWith('media/'))throw Error('Expected a media key')
      const row=await info(name)
      if(primary)await primary.delete(name)
      if(!row)return
      await kv.delete(row.object_key)
      await run(env,'DELETE FROM private_files WHERE name=? AND object_key=?',name,row.object_key)
    }
  }
  return {...env,BUCKET:bucket}
}
