// The build prepends WJ with a digest for each published file. No URL supplied
// by a visitor or API can add an entry to the allowlist.
const storeName='weijing-public-v1'
const origin=self.location.origin
const manifestKey=origin+'/__wj_manifest'
const storageKey=(path,hashes=WJ.hashes)=>origin+path+'?__wj='+hashes[path]
const waiting=new Map()
const tabs=new Map()
let previous=null
function allowed(url,manifest=WJ.hashes){
  if(url.origin!==origin||url.username||url.password||!Object.hasOwn(manifest,url.pathname))return false
  if(url.pathname==='/')return !url.search||url.search==='?theme=project'||/^\?homeEntry=(training|matches|reviews|heroes)$/.test(url.search)
  return !url.search||/^\?v=[\w.-]{1,64}$/.test(url.search)
}
async function valid(response,hash){
  if(!response.ok||response.status!==200||response.redirected||response.type==='opaque'||/\b(no-store|private)\b/i.test(response.headers.get('cache-control')||''))return false
  const data=await response.clone().arrayBuffer()
  const bytes=await crypto.subtle.digest('SHA-256',data)
  return [...new Uint8Array(bytes,0,16)].map(n=>n.toString(16).padStart(2,'0')).join('')===hash
}
async function network(cache,url,key,hash,warming){
  const fetchStatic=mode=>fetch(url,{cache:mode,credentials:'omit',redirect:'error',mode:'same-origin'})
  // Read already-downloaded responses from the HTTP cache during first installation.
  let response=await fetchStatic(warming?'force-cache':'default')
  if(!await valid(response,hash)){
    if(!response.ok)return response
    response=await fetchStatic('reload')
    if(!await valid(response,hash))return response
  }
  if(cache){
    try{await cache.put(key,response.clone())}catch{/* Quota or private mode must not block reading. */}
  }
  return response
}
async function resource(url,manifest=WJ.hashes,warming=false){
  const key=storageKey(url.pathname,manifest)
  const cache=await caches.open(storeName).catch(()=>null)
  const hit=await cache?.match(key)
  if(hit)return hit
  if(!waiting.has(key)){
    const fetchURL=url.pathname==='/'?origin+'/':url.href
    const pending=network(cache,fetchURL,key,manifest[url.pathname],warming).finally(()=>waiting.delete(key))
    waiting.set(key,pending)
  }
  return (await waiting.get(key)).clone()
}
async function prepare(paths,required=false){
  const cache=await caches.open(storeName)
  const keys=[]
  const urls=[...new Set(paths)].slice(0,120).map(s=>new URL(s,origin)).filter(url=>allowed(url)&&!url.pathname.startsWith('/bundle/music/'))
  for(let i=0;i<urls.length;i+=6){
    await Promise.all(urls.slice(i,i+6).map(async url=>{
      const key=storageKey(url.pathname)
      try{
        await resource(url,WJ.hashes,true)
        if((await cache.keys(key)).length){keys.push(key.slice(origin.length));return}
      }catch{}
      if(required)throw Error('启动文件暂不可用')
    }))
  }
  return {keys,complete:keys.length===urls.length,version:WJ.version}
}
self.addEventListener('install',event=>event.waitUntil((async()=>{
  // An interrupted update leaves the last usable installation in charge.
  await prepare(WJ.core,true)
  await self.skipWaiting()
})()))
async function activate(){
  const cache=await caches.open(storeName)
  const last=await cache.match(manifestKey)
  const prior=last?await last.json():null
  previous=prior?{version:prior.version,hashes:prior.hashes}:null
  // Keep one previous generation for tabs still reading the old document.
  const keep=new Set([manifestKey])
  for(const hashes of [WJ.hashes,previous?.hashes||{}])for(const p of Object.keys(hashes))keep.add(storageKey(p,hashes))
  for(const key of await cache.keys())if(!keep.has(key.url))await cache.delete(key)
  await cache.put(manifestKey,new Response(JSON.stringify({version:WJ.version,hashes:WJ.hashes,previous})))
  await self.clients.claim()
  for(const client of await self.clients.matchAll({type:'window'})){
    client.postMessage({type:'wj:version',version:WJ.version})
  }
}
self.addEventListener('activate',event=>event.waitUntil(activate()))
// Never speculate on music. Only an actual play can fetch the whole track.
// Chrome starts with bytes=0-, Safari can first probe with a small closed range.
function partial(response,range,size,live){
  const first=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]))
  const last=range[1]&&range[2]?Math.min(size-1,Number(range[2])):size-1
  if(first>last||first>=size){
    return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+size}})
  }
  const headers=new Headers(response.headers)
  headers.delete('content-encoding')
  headers.set('Accept-Ranges','bytes')
  headers.set('Content-Range','bytes '+first+'-'+last+'/'+size)
  headers.set('Content-Length',String(last-first+1))
  const send=body=>new Response(body,{status:206,headers})
  // A Blob-backed cache hit releases the active worker immediately, even while a looping player is open.
  if(live&&first===0&&last===size-1)return send(response.body)
  return response.blob().then(blob=>send(blob.slice(first,last+1,blob.type)))
}
const musicWrites=new Map()
async function music(request,url,manifest){
  const rangeHeader=request.headers.get('range')
  const range=rangeHeader&&/^bytes=(\d*)-(\d*)$/.exec(rangeHeader)
  if(rangeHeader&&(!range||(!range[1]&&!range[2])))return {result:fetch(request)}
  const key=storageKey(url.pathname,manifest)
  const cache=await caches.open(storeName)
  // Vorbis readers seek to the last page while the first open-ended request
  // is still filling the cache. Serve that seek from the very same file.
  if(musicWrites.has(key))await musicWrites.get(key)
  let response=await cache.match(key)
  let saved
  if(!response && range && rangeHeader!=='bytes=0-'){
    // Some static hosts ignore Range. Construct a real 206 for probes too.
    response=await resource(url,manifest,true)
    if(response.status!==200)return {result:response}
  }else if(!response){
    response=await fetch(url.href,{cache:'force-cache',credentials:'omit',redirect:'error',mode:'same-origin'})
    if(response.status!==200)return {result:response}
    const copy=response.clone()
    // The player consumes the stream immediately. Incomplete downloads never enter the media cache.
    saved=valid(copy,manifest[url.pathname]).then(ok=>ok&&cache.put(key,copy)).catch(()=>{})
    musicWrites.set(key,saved)
    saved.finally(()=>{if(musicWrites.get(key)===saved)musicWrites.delete(key)})
  }
  const size=Number(response.headers.get('Content-Length'))
  return {result:range&&size>0?partial(response,range,size,!!saved):response,saved}
}
self.addEventListener('fetch',event=>{
  const req=event.request
  if(req.method!=='GET'||req.headers.has('authorization'))return
  const url=new URL(req.url)
  // Never handle REST, attachments, OAuth, MCP or exports.
  if(url.origin!==origin||
     (url.pathname!=='/'&&!/^\/(?:src\/|public\/assets\/|bundle\/|manifest\.webmanifest$)/.test(url.pathname)))return
  const manifest=req.mode!=='navigate'&&tabs.get(event.clientId)===previous?.version&&previous ?previous.hashes:WJ.hashes
  if(!allowed(url,manifest))return
  if(url.pathname.startsWith('/bundle/music/')){
    const streamed=music(req,url,manifest)
    event.waitUntil(streamed.then(row=>row.saved).catch(()=>{}))
    event.respondWith(streamed.then(row=>row.result).catch(()=>fetch(req)))
    return
  }
  if(req.headers.has('range'))return
  event.respondWith(resource(url,manifest).catch(()=>fetch(req)))
})
self.addEventListener('message',event=>{
  const data=event.data
  if(!data||!event.source?.id||event.origin!==origin)return
  if(data.type==='wj:hello'){
    if(typeof data.version==='string'){
      if(tabs.size>=128)tabs.clear()
      tabs.set(event.source.id,data.version)
    }
    event.waitUntil((async()=>{
      if(!previous&&data.version!==WJ.version){
        const cached=await (await caches.open(storeName)).match(manifestKey)
        previous=cached?(await cached.json()).previous:null
      }
      event.source.postMessage({type:'wj:version',version:WJ.version})
    })())
  }
  if(data.type==='wj:hint'&&Array.isArray(data.urls)&&data.version===WJ.version){
    event.waitUntil(prepare(data.urls.slice(0,18)).catch(()=>{}))
  }
  if(data.type==='wj:warm'&&Array.isArray(data.urls)&&data.version===WJ.version){
    event.waitUntil(prepare([...WJ.core,...data.urls]).then(
      status=>event.ports[0]?.postMessage(status),
      ()=>event.ports[0]?.postMessage({complete:false})
    ))
  }
})
