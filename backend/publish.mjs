import {readFileSync,createReadStream,statSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

export function plan({size,release},config){
  if(!Number.isSafeInteger(size)||size<22||size>=0xffffffff)throw Error('源码 ZIP 需小于 4 GiB。')
  if(!/^[a-f0-9]{40}$/.test(release)||release!==config.vars.RELEASE)throw Error('配置与源码版本不同。')
  const bucket=config.r2_buckets?.find(b=>b.binding==='BUCKET')?.bucket_name
  if(!bucket&&config.kv_namespaces?.some(n=>n.binding==='FILES'&&/^[a-f0-9]{32}$/.test(n.id))){
    if(size>256*1024*1024)throw Error('KV 发布包上限为 256 MiB，超过时请启用 R2。')
    return {privateKV:true}
  }
  if(!bucket||!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket))throw Error('请先配置 R2。')
  return {prefix:bucket+'/releases/'+release+'/',multipart:size>=300_000_000}
}
export async function verifyRelease(file,manifest) {
  const sha=createHash('sha256')
  let crc=0
  for await(const chunk of createReadStream(file)) {
    sha.update(chunk)
    crc=crc32(chunk,crc)
  }
  if(crc!==manifest.crc32||sha.digest('hex')!==manifest.sha256||statSync(file).size!==manifest.size)
    throw Error('文件长度、CRC32 或 SHA-256 不符，停止发布。')
}
async function publish(){
  process.chdir(fileURLToPath(new URL('./',import.meta.url)))
  const manifest=JSON.parse(readFileSync('.local/release/source.json','utf8'))
  const config='wrangler.generated.json'
  const {prefix,multipart,privateKV}=plan(manifest,JSON.parse(readFileSync(config,'utf8')))
  const file='.local/release/source.zip'
  await verifyRelease(file,manifest)
  await verifyRelease('.local/release/weijing-mcp.zip',manifest.mcp)
  if(!manifest.helper)throw Error('请从同一次 Windows 构建取得 WJSync.exe，重新生成发布文件。')
  await verifyRelease('.local/release/WJSync.exe',manifest.helper)
  if(process.argv.includes('--check')){
    console.log('release',manifest.release,'bytes',manifest.size,privateKV?'Private KV':multipart?'R2 S3 multipart':'Wrangler')
    return
  }
  if(privateKV)throw Error('请使用已验证的 GitHub 发布工作流。')
  const {R2_ACCESS_KEY_ID,R2_SECRET_ACCESS_KEY,...env}=process.env
  const put=name=>execFileSync(process.execPath,[resolve('node_modules/wrangler/bin/wrangler.js'),'r2','object','put',
    prefix+name,'--file=.local/release/'+name,'--remote','--config',config],{stdio:'inherit',windowsHide:true,env})
  if(multipart){
    if(!R2_ACCESS_KEY_ID||!R2_SECRET_ACCESS_KEY||!/^[0-9a-f]{32}$/i.test(env.CLOUDFLARE_ACCOUNT_ID))
      throw Error('大包需为私有 R2 桶配置 S3 凭据及 Cloudflare 账号 ID。')
    const endpoint='https://'+env.CLOUDFLARE_ACCOUNT_ID+'.r2.cloudflarestorage.com'
    execFileSync('aws',['s3','cp',file,'s3://'+prefix+'source.zip','--endpoint-url',endpoint,'--region','auto','--only-show-errors'],
      {stdio:'inherit',windowsHide:true,env:{...env,AWS_ACCESS_KEY_ID:R2_ACCESS_KEY_ID,AWS_SECRET_ACCESS_KEY:R2_SECRET_ACCESS_KEY,
        AWS_REQUEST_CHECKSUM_CALCULATION:'when_required',AWS_RESPONSE_CHECKSUM_VALIDATION:'when_required',AWS_RETRY_MODE:'standard',AWS_MAX_ATTEMPTS:'5'}})
  }else put('source.zip')
  // Publish the descriptor last. Never switch versions after a failed upload.
  put('WJSync.exe')
  put('source.json')
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)await publish()
