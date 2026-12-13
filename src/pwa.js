// This module never stores a session or a business response. The worker returns only public cache keys.
import {btn,el,tell} from './ui.js'
const boot=window.wjBoot
let supported=false
try{supported=!!(window.isSecureContext&&navigator.serviceWorker&&window.caches)}catch{}
const standalone=matchMedia('(display-mode: standalone)')
let installed=standalone.matches||navigator.standalone===true
let promptEvent,updateAvailable=false,registration,notice
let complete
const ready=new Promise(resolve=>{complete=resolve})
const changes=new EventTarget()
const changed=()=>changes.dispatchEvent(new Event('change'))
addEventListener('beforeinstallprompt',event=>{event.preventDefault();promptEvent=event;changed()})
addEventListener('appinstalled',()=>{installed=true;promptEvent=null;changed();tell('未境之事已安装。')})
function offerUpdate(){
  if(updateAvailable)return
  updateAvailable=true
  changed()
  const close=btn('wj-later','稍后',()=>notice.remove())
  notice=el('aside','wj-updated',el('span','','新版本已就绪'),btn('wj-refresh','刷新',()=>location.reload(),'refresh'),close)
  notice.setAttribute('aria-label','应用更新')
  document.body.append(notice)
}
const hello=()=>navigator.serviceWorker.controller?.postMessage({type:'wj:hello',version:boot.version})
function resourceURLs(){
  return [...new Set(performance.getEntriesByType('resource').flatMap(entry=>{
    const url=new URL(entry.name)
    if(url.origin!==location.origin||!/^\/(bundle|public\/assets|src)\//.test(url.pathname)||url.pathname.startsWith('/bundle/music/'))return []
    return [url.pathname+url.search]
  }))]
}
function remember(worker,urls){
  const channel=new MessageChannel()
  return new Promise(resolve=>{
    const end=result=>{clearTimeout(timer);channel.port1.close();resolve(result)}
    const timer=setTimeout(()=>end(false),18000)
    channel.port1.onmessage=({data})=>{
      if(!data?.complete||data.version!==boot.version)return end(false)
      try{
        localStorage.setItem(boot.entryKey,JSON.stringify({version:data.version,profile:boot.profile(),keys:data.keys}))
      }catch{}
      end(true)
    }
    worker.postMessage({type:'wj:warm',version:boot.version,urls},[channel.port2])
  })
}
async function online(urls){
  if(!supported)return false
  try{
    const controlled=!!navigator.serviceWorker.controller
    registration=await navigator.serviceWorker.register('/sw.js',{scope:'/',updateViaCache:'none'})
    if(controlled&&navigator.onLine){
      // Ask for a fresh manifest only if the last check was sufficiently long ago.
      try{
        const last=Number(localStorage.getItem('wj.checked')||0)
        if(Date.now()-last>=900000){
          localStorage.setItem('wj.checked',Date.now())
          registration.update().catch(()=>{try{localStorage.removeItem('wj.checked')}catch{}})
        }
      }catch{}
    }
    const active=await Promise.race([navigator.serviceWorker.ready,new Promise(resolve=>setTimeout(resolve,10000))])
    if(!active?.active)return false
    hello()
    if(updateAvailable)return false
    return (boot.cacheHit&&!boot.httpCache)||await remember(active.active,urls)
  }catch{return false}
}
if(supported){
  navigator.serviceWorker.addEventListener('controllerchange',hello)
  navigator.serviceWorker.addEventListener('message',event=>{
    if(event.data?.type==='wj:version'&&event.data.version!==boot.version)offerUpdate()
  })
  hello()
  let checked=Date.now()
  const check=()=>{
    if(document.hidden||!registration||Date.now()-checked<900000||!navigator.onLine)return
    checked=Date.now()
    registration.update().catch(()=>{})
  }
  document.addEventListener('visibilitychange',check)
  addEventListener('online',()=>{checked=0;check()})
}
const acceptable=()=>navigator.onLine&&!document.hidden&&!navigator.connection?.saveData&&
  !/(^|-)2g/.test(navigator.connection?.effectiveType)
const sent=new Set()
function prefetch(paths){
  if(!supported||!acceptable()||updateAvailable||!navigator.serviceWorker.controller)return
  const urls=paths.filter(path=>path&&!sent.has(path)).slice(0,18)
  if(!urls.length)return
  for(const path of urls)sent.add(path)
  navigator.serviceWorker.controller.postMessage({type:'wj:hint',version:boot.version,urls})
}
export function approach(ctx){
  const {theme,section,route,params=[],showOpening}=ctx
  const chapter=route===section&&!params.length
  const opening=!!showOpening&&chapter&&['arena','star'].includes(theme)
  const urls=[...boot.chunks(section,theme,chapter,opening)]
  if(theme==='project'){
    urls.push('/src/project/project.css')
    if(['training','matches','settings'].includes(section))urls.push('/src/project/settings.css')
    if(section==='home'||section==='archive')return prefetch(urls)
  }
  if(section==='settings')urls.push('/src/settings.css','/src/management/management.css')
  else if(section==='home'){
    urls.push('/src/art/home.css')
    if(theme==='arena'||theme==='dream')urls.push('/src/art/'+theme+'-home.css')
  }else if(!opening){
    const records=section==='training'||section==='matches'
    urls.push(records?'/src/performance/pages.css':'/src/library/pages.css')
    if(section==='training')urls.push('/src/performance/training.css')
    if(section==='matches')urls.push('/src/performance/record-sheets.css')
    if(['arena','dream'].includes(theme))urls.push('/src/art/'+theme+'-interior.css')
  }
  if(theme==='star')urls.push('/src/art/star.css')
  prefetch(urls)
}
function idleHints(){
  // A few small shared controls only, never the gallery, music or business records.
  if(!acceptable()||navigator.connection?.effectiveType==='3g')return
  const queue=()=>prefetch(['/src/art/home.css','/src/performance/pages.css','/src/library/pages.css',
    '/src/management/management.css',...boot.chunks('reviews','minimal-light',false)])
  if('requestIdleCallback'in window)requestIdleCallback(queue,{timeout:3500})
  else setTimeout(queue,1400)
}
window.wjPWA={ready}
addEventListener('wj-ready',()=>{
  const urls=resourceURLs()
  online(urls).then(ok=>{
    if(!ok&&!updateAvailable&&urls.length&&urls.length<=120){
      try{localStorage.setItem(boot.entryKey,JSON.stringify({version:boot.version,profile:boot.profile(),http:urls}))}catch{}
    }
    complete(ok)
    if(ok)setTimeout(idleHints,2200)
  })
},{once:true})

export function installControls(ctx){
  const content=el('div','wj-app-info')
  const name=el('strong','','桌面应用')
  const description=el('small')
  const inner=el('div','',name,description)
  const install=btn('quiet-action','安装',async()=>{
    if(updateAvailable){location.reload();return}
    if(!promptEvent){
      info.hidden=!info.hidden
      install.setAttribute('aria-expanded',String(!info.hidden))
      return
    }
    const request=promptEvent
    promptEvent=null
    try{
      await request.prompt()
      installed=(await request.userChoice).outcome==='accepted'
    }catch{tell('请从浏览器菜单安装未境之事。')}
    changed()
  })
  const info=el('p','wj-install-guide')
  info.id='wj-install-guide'
  info.hidden=true
  install.setAttribute('aria-controls',info.id)
  const apple=/iPhone|iPad|iPod/.test(navigator.userAgent)||(navigator.platform==='MacIntel'&&navigator.maxTouchPoints>1)
  function render(){
    name.textContent=updateAvailable?'应用更新':installed?'未境之事已安装':'添加到桌面'
    description.textContent=updateAvailable?'新版本已就绪，刷新前请先保存当前编辑。':
      installed?'启动时复用本机资源，联网读取最新训练档案。':'通过独立图标启动，快速打开训练档案。'
    install.hidden=installed&&!updateAvailable
    install.textContent=updateAvailable?'刷新':promptEvent?'安装应用':'安装说明'
    info.hidden=true
    install.removeAttribute('aria-expanded')
    if(!promptEvent&&!updateAvailable)install.setAttribute('aria-expanded','false')
    info.textContent=!supported?'请使用支持安装的浏览器打开正式 HTTPS 网址。本机电脑也可以通过 localhost 安装。':
      apple?'在 Safari 中打开网站，点「分享」，选择「添加到主屏幕」，再点「添加」。':
      '在 Chrome 或 Edge 中打开浏览器菜单，选择「安装未境之事」或「添加到主屏幕」。若已安装，可直接从桌面打开。'
  }
  changes.addEventListener('change',render)
  ctx.onCleanup(()=>changes.removeEventListener('change',render))
  content.append(inner,install,info)
  render()
  return content
}
