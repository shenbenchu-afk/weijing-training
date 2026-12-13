// Read-only, anonymous checks against an explicitly provided deployment.
// Run with SITE_ORIGIN=https://... and optionally CHROME_PATH and WJ_CAPTURES.
import {chromium,webkit} from 'playwright'
import {mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const origin=process.env.SITE_ORIGIN
assert.match(origin,/^https:\/\/[a-z0-9.-]+$/)
const engine=process.argv.includes('--webkit')?'webkit':'chrome'
const captures=process.env.WJ_CAPTURES
const issues=[]
let total=0
const domains=new Set()
const routes=['','training','matches','reviews','reviews/insights','heroes','hero/Sylas','hero/Sylas/lane','hero/Syndra/lane','hero/Sylas/build','settings','settings/backup','settings/connection']
async function check(width,height){
  const mobile=width<900
  // Private browsing disables PWA installation. Give each device its own
  // temporary browser profile, with no access to a personal login.
  const options={
    viewport:{width,height},isMobile:mobile,hasTouch:mobile,locale:'zh-CN',
    reducedMotion:'reduce',deviceScaleFactor:mobile?2:1
  }
  if(engine==='webkit'){
    const browser=await webkit.launch()
    try{await inspect(await browser.newPage(options),width)}
    finally{await browser.close()}
    return
  }
  const context=await chromium.launchPersistentContext('',{...options,executablePath:process.env.CHROME_PATH||undefined})
  try{await inspect(context.pages()[0]||await context.newPage(),width)}
  finally{await context.close()}
}
async function inspect(p,width){
  p.setDefaultTimeout(60000)
  p.on('pageerror',e=>issues.push([width,'page',e.message.slice(0,120)]))
  p.on('response',r=>{if(r.status()>=400)issues.push([width,r.status(),new URL(r.url()).pathname])})
  p.on('request',r=>{
    if(r.url().startsWith('http'))domains.add(new URL(r.url()).origin)
    if(!['GET','HEAD'].includes(r.method()))issues.push([width,'unexpected request',r.method()])
  })
  async function ready(route){
    await p.waitForFunction(path=>window.wjBoot&&!wjBoot.active&&document.querySelector('main')?.dataset.path==='/'+path&&!document.querySelector('main[aria-busy],.workspace-body[aria-busy]'),route)
    const ui=await p.evaluate(async()=>{
      await document.fonts.ready
      const broken=[]
      for(const pic of document.images){
        const b=pic.getBoundingClientRect()
        if(!b.width||!b.height||b.top>innerHeight||b.bottom<0)continue
        try{await pic.decode()}catch{if(!pic.naturalWidth)broken.push(pic.src)}
      }
      return {overflow:document.documentElement.scrollWidth>innerWidth+1,broken,fail:Boolean(document.querySelector('.missing-state,.chapter-load-status,#wj-start[data-mode="error"]'))}
    })
    if(ui.overflow||ui.fail||ui.broken.length)issues.push([width,route,ui])
  }
  await p.goto(origin+'/#/',{waitUntil:'domcontentloaded'})
  await ready('')
  const timing=async()=>p.evaluate(()=>Math.round(performance.getEntriesByName('wj-first-screen')[0].startTime))
  const initial=await timing()
  const cached=await p.evaluate(()=>Promise.race([window.wjPWA?.ready,new Promise(resolve=>setTimeout(()=>resolve(false),35000))]))
  await p.reload({waitUntil:'domcontentloaded'})
  await ready('')
  console.log(engine,width,'first and reload ms',initial,await timing())
  if(engine==='chrome'){
    assert.ok(cached&&await p.evaluate(()=>wjBoot.cacheHit),'First screen was not cached')
    const cdp=await p.context().newCDPSession(p)
    await cdp.send('Page.enable')
    assert.deepEqual((await cdp.send('Page.getAppManifest')).errors,[])
    assert.deepEqual((await cdp.send('Page.getInstallabilityErrors')).installabilityErrors,[])
  }
  const themes=process.argv.includes('--quick')?['arena','dream']:['arena','dream','star','minimal-light','minimal-dark']
  for(const theme of themes){
    await p.evaluate(()=>location.hash='#/settings')
    await ready('settings')
    await p.locator('#settings-theme-'+theme).click()
    await p.waitForFunction(t=>document.documentElement.dataset.theme===t,theme)
    for(const path of routes){
      await p.evaluate(path=>location.hash='#/'+path,path)
      await ready(path)
      if(path.endsWith('/lane')){
        const lanes=await p.locator('.lib-lane-role').evaluateAll(tabs=>tabs.map(tab=>[
          tab.getAttribute('aria-label'),Number(tab.querySelector('small').textContent)
        ]))
        console.log(width,theme,path,lanes.map(([name])=>name))
        assert.ok(lanes.every(([,count])=>count>0),path+' 显示了空分路')
        assert.equal(await p.locator('.lib-lane-role[aria-current]').count(),lanes.length?1:0)
        assert.equal(await p.locator('.lib-lane-note').count(),lanes.length?1:0)
        if(captures)await p.locator('.lib-hero-head').screenshot({
          path:join(captures,[engine,width,theme,path.split('/')[1]].join('-')+'.png'),animations:'disabled'
        })
      }
      if(path==='settings/backup'){
        assert.equal(await p.locator('[data-archive]').count(),0)
        const links=await p.locator('.archive-choice a').evaluateAll(xs=>xs.map(x=>new URL(x.href).pathname.split('/').pop()))
        assert.deepEqual(links,['source.zip','weijing-mcp.zip','WJSync.exe'])
      }
      if(captures&&['','settings/backup','heroes'].includes(path)){
        const filename=[engine,width,theme,path.replaceAll('/','-')||'home'].join('-')+'.png'
        await p.screenshot({path:join(captures,filename),animations:'disabled'})
      }
      total++
    }
    console.log(engine,width,theme,'done, issues',issues.length)
  }
}
try{
  if(captures)await mkdir(captures,{recursive:true})
  if(engine!=='webkit')await check(1440,920)
  await check(390,844)
  assert.deepEqual([...domains],[origin])
  assert.deepEqual(issues,[])
  console.log(total,'anonymous page checks passed')
}finally{
  if(issues.length)console.error(issues.slice(0,6))
}
