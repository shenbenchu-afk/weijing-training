// Re-create a downloadable release from the packaged files only, never by walking the user's folders.
import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
import {join,relative,resolve,sep} from 'node:path'
import {realpath,readFile,mkdir,writeFile,rename,unlink} from 'node:fs/promises'
import {createWriteStream} from 'node:fs'
import {pipeline} from 'node:stream/promises'
import {zipChunks} from './zip.mjs'

export async function localSource(root,dir,meta){
  const location=await realpath(root)
  if(!/^[0-9a-f]{40}$/.test(meta.release)||!Array.isArray(meta.files)||!meta.sha256)
    throw Error('源码包缺少可验证的发布记录。')
  async function* entries(){
    for(const name of meta.files){
      if(!/^(?:backend|helper|public|src|scripts|tests|docs|\.github)\/|^[^/]+$/.test(name) ||
        /(?:^|\/)\.\.?(?:\/|$)|[\\:\x00]|(?:^|\/)(?:\.env|\.local|\.wrangler|\.git\/|node_modules|\.dev\.vars(?!\.example$))/.test(name))
        throw Error('发布清单中有不可归档的路径。')
      const file=resolve(location,name)
      if(relative(location,await realpath(file)).split(sep).join('/')!==name)throw Error('源码路径发生变更。')
      const bytes=await readFile(file)
      if(createHash('sha256').update(bytes).digest('hex')!==meta.sha256[name])throw Error('已修改的源文件须重新从 Git 发布。')
      yield {name,bytes}
    }
    yield {name:'RELEASE.json',bytes:Buffer.from(JSON.stringify(meta,null,2))}
  }
  await mkdir(dir,{recursive:true,mode:0o700})
  const file=join(dir,'source.zip.tmp')
  const hash=createHash('sha256')
  let size=0,check=0
  async function* contents(){
    for await(const bytes of zipChunks(entries(),new Date(meta.date))){
      size+=bytes.length
      hash.update(bytes)
      check=crc32(bytes,check)
      yield bytes
    }
  }
  try{
    await pipeline(contents(),createWriteStream(file,{mode:0o600}))
    const manifest={release:meta.release,size,sha256:hash.digest('hex'),crc32:check}
    await rename(file,join(dir,'source.zip'))
    await writeFile(join(dir,'source.json'),JSON.stringify(manifest))
    return manifest
  }catch(error){await unlink(file).catch(()=>{});throw error}
}
