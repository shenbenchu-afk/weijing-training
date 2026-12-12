import {readdir, mkdir, copyFile, readFile, writeFile, rm} from 'node:fs/promises'
import {fileURLToPath, pathToFileURL} from 'node:url'
import {createRequire} from 'node:module'
import {createHash} from 'node:crypto'
import {join, dirname, extname, resolve, relative, sep} from 'node:path'
import {artwork} from '../src/art/asset-map.js'
import {walls} from '../src/mobile/walls.js'

export const root=fileURLToPath(new URL('../',import.meta.url))
const destination=join(root,'backend','.local','site')
const require=createRequire(new URL('../backend/package.json',import.meta.url))
const types={
  '.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8',
  '.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp',
  '.png':'image/png','.woff2':'font/woff2','.mp3':'audio/mpeg',
  '.webmanifest':'application/manifest+json'
}
export const contentType=file=>types[extname(file)]
const digest=bytes=>createHash('sha256').update(bytes).digest('hex').slice(0,32)
const relativeUrl=file=>'/'+relative(root,file).split(sep).join('/')
const source=path=>readFile(join(root,path),'utf8')
const security=signature=>({
  'X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin',
  'Referrer-Policy':'same-origin','X-Frame-Options':'DENY','Permissions-Policy':'camera=(), microphone=(), geolocation=()',
  'Content-Security-Policy':"default-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'; object-src 'none'; img-src 'self' data: blob:; style-src 'self' 'unsafe-inline'; script-src 'self' 'sha256-"+signature+"' 'wasm-unsafe-eval'; worker-src 'self' blob:; connect-src 'self'; media-src 'self' blob:"
})
// CSS keeps the cascade of the original page and theme entry points, with
// their @imports inlined. Large diagram engines stay out of the entry bundle.
const styles=[
  'shell','mobile/mobile','settings','management/management','library/pages','library/previews',
  'art/home','art/arena-home','art/dream-home','art/star','art/chapter','art/star-chapter',
  'art/arena-opening','art/arena-interior','art/dream-interior',
  'performance/pages','performance/training','performance/training-arena','performance/training-star-minimal','performance/record-sheets'
].map(p=>'src/'+p+'.css')
const gateway={
  name:'public-entry-points',
  setup(build){
    build.onResolve({filter:/\/gateway\/(client|stats-client|archive-browser)\.mjs$/},args=>({
      path:join(root,'backend',args.path.split('/').at(-1))
    }))
    build.onResolve({filter:/^\/public\/assets\/openings\/arena-manifest\.js$/},args=>({path:join(root,args.path)}))
    build.onResolve({filter:/.*/},args=>{
      if(args.kind!=='url-token')return
      return {external:true,path:/^(\/|#|data:)/.test(args.path)?args.path:relativeUrl(resolve(args.resolveDir,args.path))}
    })
  }
}

async function* inputs(folder){
  for(const entry of await readdir(join(root,folder),{withFileTypes:true})){
    if(entry.name.startsWith('.')||entry.isSymbolicLink())continue
    const path=folder+'/'+entry.name
    if(entry.isDirectory()&&path!=='public/assets/audio')yield* inputs(path)
    else if(entry.isFile()&&contentType(path)&&!path.endsWith('.js'))yield path
  }
}
// Keep the original bitstreams, with immutable URLs for media range requests.
async function music(files){
  const tracks={}
  for(const name of ['arena','dream','star','minimal']){
    const file=join(root,'public/assets/audio',name+'.mp3')
    const bytes=await readFile(file)
    const hash=digest(bytes)
    const url='/bundle/music/'+name+'-'+hash+'.mp3'
    files.set(url,{file,hash,size:bytes.length})
    tracks[name]=url
  }
  return tracks
}
async function assets(files){
  // Only these directories and the four vetted reading libraries are public.
  const paths=['manifest.webmanifest','src/art/star-brass-joint.svg','src/art/star-escapement.svg',
    ...['markdown-it.min.js','mermaid.min.js','purify.min.js','viz-standalone.js'].map(f=>'src/library/vendor/'+f)]
  for(const folder of ['public/assets','src/library/media','src/library/data']){
    for await(const p of inputs(folder))paths.push(p)
  }
  for(let at=0;at<paths.length;at+=24){
    await Promise.all(paths.slice(at,at+24).map(async path=>{
      const file=join(root,path),bytes=await readFile(file)
      let data
      // Only ID and name are used by the website. The full catalog remains in the MCP and REST service.
      if(path==='src/library/data/champion.json')data=Buffer.from(JSON.stringify(JSON.parse(bytes).map(({id,name})=>({id,name}))))
      const raw=data??bytes
      files.set('/'+path,{file,data,hash:digest(raw),size:raw.length})
    }))
  }
}
export async function buildSite({write=true}={}){
  const esbuild=require('esbuild')
  const defaults={absWorkingDir:root,write:false,charset:'utf8',target:['es2022','safari16.4'],minify:true,legalComments:'none',logLevel:'warning'}
  const files=new Map()
  const tracks=await music(files)
  function put(url,raw){
    const data=Buffer.from(raw)
    files.set(url,{data,hash:digest(data),size:data.length})
  }
  const [js,css,worker,bootCSS,sw,template]=await Promise.all([
    esbuild.build({...defaults,entryPoints:['src/app.js'],define:{WJ_TRACKS:JSON.stringify(tracks)},bundle:true,plugins:[gateway],format:'esm',splitting:true,
      outdir:destination,metafile:true,entryNames:'bundle/[name]-[hash]',chunkNames:'bundle/part-[hash]'}),
    esbuild.build({...defaults,entryPoints:styles,outbase:root,bundle:true,plugins:[gateway],outdir:destination}),
    esbuild.transform(await source('src/library/graph-worker.js'),defaultsForTransform(defaults)),
    esbuild.transform(await source('src/boot.css'),{...defaultsForTransform(defaults),loader:'css'}),
    esbuild.transform(await source('sw.js'),defaultsForTransform(defaults)),
    source('index.html'),assets(files)
  ])
  for(const file of [...js.outputFiles,...css.outputFiles]){
    put('/'+relative(destination,file.path).split(sep).join('/'),file.contents)
  }
  put('/src/library/graph-worker.js',worker.code)
  const outputs=js.metafile.outputs
  const entry=Object.keys(outputs).find(key=>outputs[key].entryPoint==='src/app.js')
  const modules=new Set()
  function imports(key){
    if(modules.has(key))return
    modules.add(key)
    for(const i of outputs[key].imports)if(i.kind==='import-statement')imports(i.path)
  }
  imports(entry)
  const urlFor=key=>'/'+relative(destination,resolve(root,key)).split(sep).join('/')
  const scripts=[...modules].map(urlFor)
  const preload=scripts.map(path=>'<link rel="modulepreload" href="'+path+'">').join('\n  ')
  // Resolve only the static dependencies of each dynamic entry. The inline
  // loader can ask for the current route without guessing any bundle name.
  const lazy={}
  for(const [key,meta] of Object.entries(outputs)){
    if(!meta.entryPoint||key===entry)continue
    const additional=new Set()
    function collect(part){
      if(modules.has(part)||additional.has(part))return
      additional.add(part)
      for(const child of outputs[part].imports)if(child.kind==='import-statement')collect(child.path)
    }
    collect(key)
    lazy[meta.entryPoint.replace(/^src\//,'').replace(/\.js$/,'')]=[...additional].map(urlFor)
  }
  const bootJS=await esbuild.transform(await source('src/boot.js'),{...defaultsForTransform(defaults),define:{
    WJ_MODULES:JSON.stringify(lazy),
    WJ_HOME_ART:JSON.stringify({arena:artwork['arena-home'],dream:artwork['dream-home-restored'],star:artwork['star-home'],phone:walls['star-home']})
  }})
  const inline=bootJS.code.trim()
  if(/<\/script/i.test(inline))throw Error('启动脚本含有无效字符')
  const headers=security(createHash('sha256').update(inline).digest('base64'))
  const page=template
    .replace('<link rel="stylesheet" href="/src/boot.css">','<style>'+bootCSS.code.trim()+'</style>')
    .replace('<script src="/src/boot.js"></script>',()=>preload+'\n  <script>'+inline+'</script>')
    .replace('/src/app.js',scripts[0])
  const hashes=Object.fromEntries([...files].sort(([a],[b])=>a<b?-1:a>b?1:0).map(([path,f])=>[path,f.hash]))
  const version=digest(JSON.stringify([page,hashes,sw.code,headers]))
  put('/index.html',page.replace('WJ_BUILD_VERSION',version))
  hashes['/']=files.get('/index.html').hash
  const core=['/',...scripts,'/src/shell.css','/manifest.webmanifest']
  if(!core.every(k=>hashes[k]))throw Error('启动资源不完整')
  put('/sw.js','const WJ='+JSON.stringify({version,hashes,core})+';\n'+sw.code)
  if(write){
    if(destination!==resolve(root,'backend/.local/site'))throw Error('输出目录不正确')
    await rm(destination,{recursive:true,force:true})
    for(const folder of new Set([...files.keys()].map(s=>dirname(s.slice(1)))))await mkdir(join(destination,folder),{recursive:true})
    for(const [url,{file,data}] of files){
      const target=join(destination,url)
      if(data)await writeFile(target,data)
      else await copyFile(file,target)
    }
    const rules='/*\n'+Object.entries(headers).map(([key,value])=>'  '+key+': '+value).join('\n')+
      '\n  Cache-Control: no-cache\n/bundle/*\n  ! Cache-Control\n  Cache-Control: public, max-age=31536000, immutable\n'
    await writeFile(join(destination,'_headers'),rules)
    console.log('构建 '+version+' · '+files.size+' 个公开资源 · '+[...files.values()].reduce((n,v)=>n+v.size,0)+' 字节')
  }
  return {files,headers,version}
}
function defaultsForTransform({charset,target,minify,legalComments}){
  return {charset,target,minify,legalComments}
}
if(process.argv[1]&&pathToFileURL(process.argv[1]).href===import.meta.url)await buildSite()
