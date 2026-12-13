// Serve two independent versions in memory on one origin. No deployed worker,
// profile or personal data is used for corruption, failure and update tests.
import {mkdtemp,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createRequire} from 'node:module'
import {createServer} from 'node:http'
import {createHash} from 'node:crypto'
import assert from 'node:assert/strict'
import {buildSite} from '../../scripts/build-site.mjs'
import {serveStatic} from '../../scripts/start.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const site=await buildSite({write:false})
const events=[]
const failPaths=new Set()
const changedPath='/src/art/arena-home.css'
const keyPhoto='/public/assets/scenery/arena-stage-finals-1664.avif'
let delay=0,requests=0
const server=createServer(async(req,res)=>{
  const url=new URL(req.url,base)
  const path=url.pathname
  events.push(path)
  if(!req.url.startsWith('/'))return res.writeHead(400).end()
  if(/^\/(?:api|mcp|oauth|\.well-known)(\/|$)/.test(path)){
    return res.writeHead(200,{'Content-Type':'application/json','Cache-Control':'private, no-store'}).end(JSON.stringify({serial:++requests}))
  }
  if(delay&&path===keyPhoto)await new Promise(done=>setTimeout(done,delay))
  if(failPaths.has(path))return res.writeHead(503,{'Cache-Control':'no-store'}).end()
  try{await serveStatic(req,res,url,site)}
  catch(e){if(!res.destroyed)res.destroy(e)}
})
await new Promise(done=>server.listen(0,'127.0.0.1',done))
const base='http://127.0.0.1:'+server.address().port
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
const profile=await mkdtemp(join(tmpdir(),'weijing-pwa-'))
let persistent
const cases=[]
async function pageFor(width,theme='arena',regular=false){
  const phone=width<900
  const options={viewport:{width,height:phone?844:900},isMobile:phone,hasTouch:phone,
    deviceScaleFactor:phone?2:1,reducedMotion:'reduce',locale:'zh-CN'}
  if(regular)persistent=await chromium.launchPersistentContext(profile,{...options,executablePath:process.env.CHROME_PATH||undefined,headless:true})
  const page=regular?persistent.pages()[0]||await persistent.newPage():await browser.newPage(options)
  page.setDefaultTimeout(18000)
  page.on('pageerror',e=>cases.push(e.message))
  await page.addInitScript(theme=>{
    localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme}))
    window.launchLog=[]
    new MutationObserver(()=>{
      const screen=document.getElementById('wj-start')
      if(!screen?.dataset.mode)return
      const value=Number(screen.querySelector('[role=progressbar]')?.getAttribute('aria-valuenow'))
      const mode=screen.dataset.mode
      if(launchLog.at(-1)?.mode!==mode||launchLog.at(-1)?.value!==value)
        launchLog.push({mode,value,text:screen.querySelector('.wj-status').innerText})
    }).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['data-mode','aria-valuenow']})
  },theme)
  return page
}
async function ready(page,mode){
  await page.waitForFunction(()=>window.wjBoot&&!wjBoot.active)
  const data=await page.evaluate(async()=>({
    modes:window.launchLog,marked:performance.getEntriesByName('wj-first-screen').length,
    ready:await Promise.all([...document.images].filter(i=>i.getClientRects().length).map(i=>i.decode().then(()=>i.naturalWidth>0,()=>false))),
    inert:document.querySelector('main').inert,
    current:document.querySelector('main').dataset.path
  }))
  assert.equal(data.current,'/')
  assert.equal(data.inert,false)
  assert.equal(data.marked,1)
  assert.ok(data.ready.length>0&&data.ready.every(Boolean))
  assert.equal(data.modes[0]?.mode,mode,JSON.stringify(data.modes))
  assert.ok(data.modes.every((s,i)=>i===0||s.value>=data.modes[i-1].value))
  assert.match(data.modes[0].text,mode==='warm'?/加载中，请稍候。/:/首次加载中[\s\S]*首次加载可能耗时较长，请耐心等待。/)
}
function changeVersion(){
  const digest=bytes=>createHash('sha256').update(bytes).digest('hex').slice(0,32)
  const read=path=>site.files.get(path).data.toString('utf8')
  const put=(path,value)=>{
    const data=Buffer.from(value)
    const hash=digest(data)
    site.files.set(path,{hash,data,size:data.length})
    return hash
  }
  const sw=read('/sw.js'),cut=sw.indexOf(';\n')
  const manifest=JSON.parse(sw.slice('const WJ='.length,cut))
  const next=digest(site.version+'-second')
  manifest.hashes[changedPath]=put(changedPath,read(changedPath)+'\n:root{--wj-test-version:2}\n')
  manifest.hashes['/']=put('/index.html',read('/index.html').replace(site.version,next))
  site.version=manifest.version=next
  put('/sw.js','const WJ='+JSON.stringify(manifest)+sw.slice(cut))
}
try{
  const slow=await pageFor(1366)
  delay=7100
  await slow.goto(base,{waitUntil:'domcontentloaded'})
  await slow.locator('#wj-start[data-mode=slow]').waitFor()
  assert.equal(await slow.locator('#wj-state').textContent(),'当前加载时间较长，请耐心等待。')
  assert.ok(await slow.locator('main').evaluate(n=>n.inert))
  assert.ok(!events.some(path=>path.startsWith('/bundle/music/')),'music was requested during startup')
  await ready(slow,'cold')
  delay=0
  await slow.close()
  console.log('Delayed artwork holds the launch screen, with a readable long-wait message.')
  for(const path of [keyPhoto, '/src/art/arena-home.css', [...site.files.keys()].find(s=>s.startsWith('/bundle/app-'))]){
    const page=await pageFor(1366)
    failPaths.add(path)
    await page.goto(base,{waitUntil:'domcontentloaded'})
    await page.locator('#wj-start[data-mode=error]').waitFor()
    assert.equal(await page.locator('#wj-state').innerText(),'未能完成加载')
    assert.equal(await page.locator('main').evaluate(el=>el.inert),true)
    failPaths.delete(path)
    await Promise.all([page.waitForEvent('domcontentloaded'),page.locator('#wj-again').click()])
    await ready(page,'cold')
    await page.close()
  }
  console.log('Picture, stylesheet and entry-script failures recover on retry.')
  const limited=await pageFor(1366)
  await limited.addInitScript(()=>Object.defineProperty(navigator,'serviceWorker',{value:undefined}))
  await limited.goto(base)
  await ready(limited,'cold')
  assert.equal(await limited.evaluate(()=>wjPWA.ready),false)
  await limited.reload()
  await ready(limited,'warm')
  await limited.close()
  console.log('No worker. Warm visit detected via HTTP-cache-only requests.')
  const phone=await pageFor(390,'star')
  await phone.goto(base)
  await ready(phone,'cold')
  assert.ok(await phone.evaluate(()=>wjPWA.ready))
  assert.match(await phone.locator('.star-wallpaper').evaluate(n=>n.currentSrc),/\/mobile\/star-home-/)
  await phone.reload()
  await ready(phone,'warm')
  await phone.close()
  const p=await pageFor(1366,'arena',true)
  await p.addInitScript(()=>{
    window.Audio=new Proxy(window.Audio,{
      construct(Audio,args){return window.testPlayer=new Audio(...args)}
    })
  })
  const client=await p.context().newCDPSession(p)
  await client.send('Page.enable')
  await p.goto(base)
  await ready(p,'cold')
  assert.ok(await p.evaluate(()=>wjPWA.ready))
  const manifest=await client.send('Page.getAppManifest')
  assert.deepEqual(manifest.errors,[])
  const {display,icons}=JSON.parse(manifest.data)
  assert.equal(display,'standalone')
  assert.ok(icons.some(i=>i.sizes==='512x512'&&i.purpose==='maskable'))
  const {installabilityErrors}=await client.send('Page.getInstallabilityErrors')
  console.log('Installability',JSON.stringify(installabilityErrors))
  assert.deepEqual(installabilityErrors,[])
  await p.reload()
  await ready(p,'warm')
  const outside=await p.evaluate(async()=>{
    for(const path of ['/api/session','/api/admin/exports','/api/media/1','/mcp','/oauth/token','/.well-known/oauth-authorization-server']){
      const a=await (await fetch(path)).json(),b=await (await fetch(path)).json()
      if(b.serial===a.serial)return false
    }
    const store=await caches.open('weijing-public-v1')
    return (await store.keys()).every(r=>!/^\/(api|mcp|oauth|\.well-known)(\/|$)/.test(new URL(r.url).pathname))
  })
  assert.ok(outside)
  const track=[...site.files.keys()].find(key=>key.startsWith('/bundle/music/arena-'))
  const trackSize=site.files.get(track).size
  // Warm an immutable track just as a real Chromium player would request it.
  const firstTrack=await p.evaluate(async path=>{
    const r=await fetch(path,{headers:{Range:'bytes=0-'}})
    const bytes=new Uint8Array(await r.arrayBuffer())
    return [r.status,bytes.length,...bytes.slice(18,23)]
  },track)
  assert.deepEqual(firstTrack.slice(0,2),[206,trackSize])
  await p.waitForFunction(async path=>(await (await caches.open('weijing-public-v1')).keys()).some(r=>new URL(r.url).pathname===path),track)
  const alt=[...site.files.keys()].find(key=>key.startsWith('/bundle/music/arenaAltVorbis-'))
  async function switchTo(path){
    await p.locator('#header .music-switch').click()
    await p.waitForFunction(path=>{
      const a=window.testPlayer
      return a?.currentSrc&&new URL(a.currentSrc).pathname===path&&!a.error&&!a.paused&&a.currentTime>0
    },path)
  }
  // A real Vorbis reader probes the end of the file during the initial stream.
  await switchTo(alt)
  await p.waitForFunction(async path=>(await (await caches.open('weijing-public-v1')).keys()).some(r=>new URL(r.url).pathname===path),alt)
  await p.context().setOffline(true)
  await switchTo(track)
  await switchTo(alt)
  await p.locator('#header .music-toggle').click()
  assert.ok(await p.evaluate(()=>window.testPlayer.paused))
  console.log('First Vorbis play and offline A/B switching passed.')
  const ranges=await p.evaluate(async path=>{
    const result=[]
    for(const range of ['bytes=18-22','bytes=-3','bytes=99999999-']){
      const r=await fetch(path,{headers:{Range:range}})
      result.push([r.status,r.headers.get('content-range'),...new Uint8Array(await r.arrayBuffer())])
    }
    return result
  },track)
  assert.deepEqual(ranges[0],[206,'bytes 18-22/'+trackSize,...firstTrack.slice(2)])
  assert.deepEqual(ranges[1].slice(0,2),[206,'bytes '+(trackSize-3)+'-'+(trackSize-1)+'/'+trackSize])
  assert.equal(ranges[1].length,5)
  assert.deepEqual(ranges[2],[416,'bytes */'+trackSize])
  console.log('Music cached on first play. Closed, suffix and unsatisfiable ranges passed offline.')
  await p.reload()
  await ready(p,'warm')
  await p.context().setOffline(false)
  assert.ok(await p.evaluate(async()=>{
    const cache=await caches.open('weijing-public-v1')
    const {keys}=JSON.parse(localStorage.getItem(wjBoot.entryKey))
    const path=document.querySelector('.arena-environment').currentSrc
    const target=keys.find(s=>s.split('?')[0]===new URL(path).pathname)
    return target&&await cache.delete(target)&&!(await cache.match(target))
  }))
  await p.reload()
  await ready(p,'cold')
  assert.ok(await p.evaluate(()=>wjPWA.ready))
  await p.reload()
  await ready(p,'warm')
  console.log('Warm refresh, offline home, excluded data and missing-cache recovery passed.')
  await p.evaluate(()=>wjPWA.ready)
  const oldVersion=site.version
  events.length=0
  changeVersion()
  await p.evaluate(async()=>{const r=await navigator.serviceWorker.ready;await r.update()})
  await p.locator('.wj-updated').waitFor().catch(error=>{console.log('Upgrade requests',events);throw error})
  assert.equal(await p.evaluate(()=>wjBoot.version),oldVersion)
  await Promise.all([p.waitForEvent('domcontentloaded'),p.locator('.wj-refresh').click()])
  await ready(p,'cold')
  assert.equal(await p.evaluate(()=>wjBoot.version),site.version)
  assert.equal(await p.evaluate(()=>getComputedStyle(document.documentElement).getPropertyValue('--wj-test-version')),'2')
  assert.ok(await p.evaluate(()=>wjPWA.ready))
  assert.ok(!events.includes(keyPhoto),'unchanged wallpaper was fetched again')
  assert.ok(events.includes(changedPath),'updated CSS missing')
  console.log('In-place version switch', [...new Set(events)].join(' '))
  await p.reload()
  await ready(p,'warm')
  await p.close()
  assert.deepEqual(cases,[])
}finally{
  await persistent?.close()
  await rm(profile,{recursive:true,force:true,maxRetries:5,retryDelay:200})
  await browser.close()
  server.closeAllConnections()
  server.close()
}
