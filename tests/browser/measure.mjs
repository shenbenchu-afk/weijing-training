import {createRequire} from 'node:module'
import {writeFile} from 'node:fs/promises'
const {chromium}=createRequire(import.meta.url)('playwright')
const base=process.env.PREVIEW_URL??'http://127.0.0.1:4180'
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base))throw Error('仅限本机基准测试')
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
const results=[]
const rounds=Number(process.env.WJ_RUNS||3)
async function measure(theme,width,height,deviceScaleFactor,route){
  const page=await browser.newPage({viewport:{width,height},deviceScaleFactor,isMobile:width<900,hasTouch:width<900,reducedMotion:'reduce',locale:'zh-CN'})
  const cdp=await page.context().newCDPSession(page)
  await cdp.send('Network.enable')
  await cdp.send('Network.emulateNetworkConditions',{offline:false,latency:40,downloadThroughput:1_500_000,uploadThroughput:500_000})
  await page.addInitScript(t=>{
    localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme:t,reduceMotion:true}))
    performance.setResourceTimingBufferSize(2000)
    new MutationObserver(()=>{
      const overlay=document.querySelector('#wj-start')
      if(!window.firstMode&&overlay?.dataset.mode)window.firstMode=overlay.dataset.mode
    }).observe(document.documentElement||document,{childList:true,subtree:true,attributes:true,attributeFilter:['data-mode']})
  },theme)
  for(const visit of ['first','reload']){
    if(visit==='first')await page.goto(base+'/#/'+route,{waitUntil:'domcontentloaded'})
    else await page.reload({waitUntil:'domcontentloaded'})
    await page.waitForFunction(()=>performance.getEntriesByName('wj-first-screen').length||document.querySelector('#wj-start[data-mode=error]'))
    const row=await page.evaluate(()=>{
      const at=performance.getEntriesByName('wj-first-screen')[0]?.startTime
      if(!at)throw Error(document.body.innerText.slice(0,140))
      const resources=performance.getEntriesByType('resource').concat(performance.getEntriesByType('navigation')).filter(r=>r.startTime<=at)
      return {ms:Math.round(at),bytes:resources.reduce((n,r)=>n+r.transferSize,0),requests:resources.length,
        network:resources.filter(r=>r.transferSize>0).length,api:resources.filter(r=>r.name.includes('/api/')).length,
        mode:window.firstMode,ready:document.querySelectorAll('.paint:not(.paint-ready)').length,
        resources:resources.map(r=>[r.name.slice(location.origin.length),r.transferSize,Math.round(r.duration)])}
    })
    results.push({theme,width,route,visit,...row})
    console.log(theme,width,route||'home',visit,row.ms,row.bytes,row.network,row.mode)
    if(visit==='first'){
      if(await page.evaluate(()=>Boolean(window.wjPWA)))await page.evaluate(()=>window.wjPWA.ready)
      await page.waitForTimeout(500)
    }
  }
  await page.close()
}
try{
  for(let i=0;i<rounds;i++)for(const opts of [
    ['arena',1440,920,1,''],['dream',390,844,2,''],['star',390,844,2,''],['arena',1440,920,1,'training']
  ])await measure(...opts)
}finally{
  if(process.argv[2])await writeFile(process.argv[2],JSON.stringify(results,null,2))
  await browser.close()
}
