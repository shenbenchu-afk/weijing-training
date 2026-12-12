import { createServer } from 'node:http'
import { spawnSync, spawn } from 'node:child_process'
import { createReadStream, existsSync } from 'node:fs'
import { promisify } from 'node:util'
import { brotliCompress, gzip, constants as zconstants } from 'node:zlib'
import { readFile, mkdir } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { networkInterfaces, homedir } from 'node:os'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import { pathToFileURL } from 'node:url'
import { root, buildSite, contentType } from './build-site.mjs'

const windows=process.platform==='win32'
const backend=join(root,'backend')
const cache=resolve(process.env.WJ_HOME || join(process.env.LOCALAPPDATA||homedir(),'.weijing-training'))
const release=resolve(process.env.WJ_RELEASE_DIR || join(backend,'.local/release'))
const wrangler=join(backend,'node_modules/wrangler/bin/wrangler.js')
function run(cmd,args,opts={}){
  const result=spawnSync(cmd,args,{cwd:backend,stdio:'inherit',windowsHide:true,...opts})
  if(result.status!==0)throw Error('构建失败，请检查上方提示及 Node.js 24、pnpm 11 的安装。')
}
function buildRuntime(){
  if(Number(process.versions.node.split('.')[0])<24) throw Error('请使用 Node.js 24 或更新版本。')
  if(!existsSync(wrangler)||!existsSync(join(backend,'node_modules/esbuild/package.json'))){
    console.log('首次启动，正在按锁定版本安装后端依赖…')
    if(windows)run('cmd.exe',['/d','/c','pnpm install --frozen-lockfile'])
    else run('pnpm',['install','--frozen-lockfile'])
  }
  run(process.execPath,[wrangler,'deploy','--dry-run','--outdir','.local/dist'],{env:{...process.env,WRANGLER_SEND_METRICS:'false'}})
  if(windows&&!existsSync(join(root,'helper/dist/WJSync.exe'))){
    const env={...process.env}
    for(const key of Object.keys(env))if(key.toLowerCase()==='psmodulepath')delete env[key]
    run('powershell.exe',['-NoProfile','-NonInteractive','-ExecutionPolicy','Bypass','-File',join(root,'helper/Build.ps1')],{env})
  }
}
const encoders={
  br:bytes=>promisify(brotliCompress)(bytes,{params:{[zconstants.BROTLI_PARAM_QUALITY]:5}}),
  gzip:promisify(gzip)
}
function encoding(req,allowed){
  if(!allowed)return ''
  const choices=(req.headers['accept-encoding']||'').split(',').map(item=>item.trim()).filter(item=>!/^.+;\s*q=0(?:\.0*)?$/.test(item))
  return ['br','gzip'].find(type=>choices.some(c=>c.split(';')[0]===type))||''
}
export async function serveStatic(req,res,url,site){
  const path=decodeURIComponent(url.pathname)
  const asset=site.files.get(path==='/'?'/index.html':path)
  if(!asset)return res.writeHead(404,{'Cache-Control':'no-store'}).end()
  const {file,size}=asset
  const mime=contentType(path==='/'?'/index.html':path)
  const compress=size>860&&!req.headers.range&&/^(text\/|application\/(?:manifest\+)?json|image\/svg)/.test(mime)
  const type=encoding(req,compress)
  const etag='"'+asset.hash+(type?'-'+type:'')+'"'
  const policy=path.startsWith('/bundle/')?'public, max-age=31536000, immutable':'no-cache'
  const meta={...site.headers,'Content-Type':mime,'Cache-Control':policy,ETag:etag,'Accept-Ranges':'bytes'}
  if(compress)meta.Vary='Accept-Encoding'
  if(type)meta['Content-Encoding']=type
  if(req.headers['if-none-match']===etag&&!req.headers.range)return res.writeHead(304,meta).end()
  if(type){
    asset.compressed??={}
    asset.compressed[type]??=Promise.resolve(asset.data||readFile(file)).then(bytes=>encoders[type](bytes))
    const body=await asset.compressed[type]
    res.writeHead(200,{...meta,'Content-Length':body.length})
    return res.end(req.method==='HEAD'?undefined:body)
  }
  let start=0,end=size-1,status=200
  if(req.headers.range){
    const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range)
    if(range){
      start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]))
      end=range[1]&&range[2]?Math.min(end,Number(range[2])):end
    }
    if(!range||(!range[1]&&!range[2])||start>end||start>=size)return res.writeHead(416,{'Content-Range':'bytes */'+size}).end()
    status=206
    meta['Content-Range']='bytes '+start+'-'+end+'/'+size
  }
  res.writeHead(status,{...meta,'Content-Length':end-start+1})
  if(req.method==='HEAD'||!size)return res.end()
  if(asset.data)return res.end(asset.data.subarray(start,end+1))
  await pipeline(createReadStream(file,{start,end}),res)
}
async function dispatch(req,res,url,local,runtime){
  const headers={...req.headers}
  for(const key of ['cf-connecting-ip','x-bootstrap-token','host','connection','content-length','transfer-encoding','accept-encoding','x-forwarded-for'])delete headers[key]
  const init={method:req.method,headers,redirect:'manual'}
  if(!local){
    if(req.method!=='GET'||!url.pathname.startsWith('/api/')||url.pathname.startsWith('/api/admin/'))
      return res.writeHead(403,{'content-type':'application/json'}).end(JSON.stringify({message:'局域网预览仅支持访客阅读，管理请使用本机或 HTTPS 网站。'}))
    delete headers.cookie
    delete headers.authorization
    delete headers.origin
    url=new URL(url.pathname+url.search,'http://127.0.0.1:'+url.port)
  }
  if(!['GET','HEAD'].includes(init.method)){
    const chunks=[]
    let bytes=0
    for await(const data of req) {
      bytes+=data.length
      if(bytes>7*1024*1024)return res.writeHead(413).end()
      chunks.push(data)
    }
    if(bytes)init.body=Buffer.concat(chunks)
  }
  const response=await runtime.request(url.href,init,local)
  const fields=Object.fromEntries(response.headers)
  delete fields['transfer-encoding']
  const publicData=req.method==='GET'&&/^\/api\/(?:rank|stats|matches|articles|heroes|builds|catalog|training-cycle)(?:\/|$)/.test(url.pathname)
  const type=encoding(req,publicData&&response.status===200&&fields['content-type']?.includes('application/json')&&!fields['content-encoding'])
  if(type){
    const raw=Buffer.from(await response.arrayBuffer())
    const packed=raw.length>860?await encoders[type](raw):raw
    if(packed!==raw)fields['content-encoding']=type
    fields['content-length']=packed.length
    fields.vary='Accept-Encoding'
    return res.writeHead(200,fields).end(packed)
  }
  res.writeHead(response.status,fields)
  if(!response.body||init.method==='HEAD')return res.end()
  await pipeline(Readable.fromWeb(response.body),res)
}
export async function start({port=4180,lan=false,build=true}={}){
  await mkdir(cache,{recursive:true,mode:0o700})
  if(build)buildRuntime()
  const {startWorker}=await import('../backend/local.mjs')
  const site=await buildSite({write:false})
  const addresses=lan?Object.values(networkInterfaces()).flat().filter(v=>v.family==='IPv4'&&!v.internal&&/^(?:10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.)/.test(v.address)).map(v=>v.address):[]
  const runtime=await startWorker(cache,release)
  const server=createServer(async(req,res)=>{
    try{
      const host=req.headers.host, actual=server.address().port
      const local=['127.0.0.1','localhost'].some(h=>host===h+':'+actual)&&req.socket.remoteAddress==='127.0.0.1'
      if(!local&&!addresses.some(address=>host===address+':'+actual))return res.writeHead(403).end()
      const origin='http://'+host,url=new URL(req.url,origin)
      if(url.origin!==origin)return res.writeHead(400).end()
      if(/^\/(?:api\/|mcp(?:$|\/)|oauth\/|\.well-known\/)/.test(url.pathname))return await dispatch(req,res,url,local,runtime)
      if(!['GET','HEAD'].includes(req.method))return res.writeHead(405).end()
      await serveStatic(req,res,url,site)
    }catch(error){
      if(res.destroyed||error.code==='ERR_STREAM_PREMATURE_CLOSE')return
      if(res.headersSent)return res.destroy()
      if(error instanceof URIError)return res.writeHead(400).end()
      console.error('本机请求失败',error.name,error.code??'')
      res.writeHead(500,{'Content-Type':'application/json','cache-control':'no-store'}).end(JSON.stringify({message:'本机服务读取失败，请检查配置。'}))
    }
  })
  await new Promise((done,fail)=>server.once('error',fail).listen(port,lan?'0.0.0.0':'127.0.0.1',done)).catch(async error=>{await runtime.close();throw error})
  const origin='http://127.0.0.1:'+server.address().port
  for(const address of addresses)console.log('局域网访客预览  http://'+address+':'+server.address().port+'/')
  return {origin,async close(){server.closeAllConnections();server.close();await runtime.close()}}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
  const port=Number(process.env.PORT||4180)
  const lan=process.argv.includes('--lan')
  const open=process.argv.includes('--open')
  const url='http://127.0.0.1:'+port
  function browse(){if(windows)spawn('rundll32.exe',['url.dll,FileProtocolHandler',url],{windowsHide:true,detached:true,stdio:'ignore'}).unref()}
  const active=open&&await fetch(url+'/api/health',{signal:AbortSignal.timeout(1200),redirect:'error'}).then(r=>r.json()).then(v=>v.ok&&v.release).catch(()=>false)
  if(active)browse()
  else {
    const site=await start({port,lan})
    console.log('未境之事  '+site.origin+'/  ·  Ctrl+C 停止服务')
    if(open)browse()
    for(const signal of ['SIGINT','SIGTERM'])process.once(signal,async()=>{await site.close();process.exit()})
  }
}
