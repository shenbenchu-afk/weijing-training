// Exercise each functional composition, cataloguing *all* candidates of each picture and srcset.
// The check opens only an isolated local server with data made by seed.mjs.
import {createRequire} from 'node:module'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import assert from 'node:assert/strict'
import {figureAssignments} from '../../src/art/figure-assignments.js'
import {artwork} from '../../src/art/asset-map.js'
import {candidates} from '../../src/art/delivery.js'
const {chromium}=createRequire(import.meta.url)('playwright')
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH})
const base=process.env.PREVIEW_URL
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/)
const {ids,review}=JSON.parse(await readFile(join(process.env.WJ_HOME,'data.json'),'utf8'))
const files={},seen={},painted={},issues=[]
function count(d,url,where){
  const name=new URL(url,base).pathname
  if(!/\.(avif|webp|svg|png|woff2|jpg|ico|m4a|mp3|ogg)$/.test(name))return
  const key=decodeURIComponent(name).slice(1)
  d[key]??=[]
  if(!d[key].includes(where))d[key].push(where)
}
async function check(theme,width,height,dpr){
  let route='home'
  const context=await browser.newContext({isMobile:width<900,hasTouch:width<900,deviceScaleFactor:dpr,
    viewport:{width,height},locale:'zh-CN',reducedMotion:'reduce'})
  const page=await context.newPage()
  const label=()=>theme+' '+width+' '+route
  page.setDefaultTimeout(15000)
  page.on('pageerror',e=>issues.push([label(),e.message]))
  page.on('request',req=>{count(files,req.url(),label()); count(seen,req.url(),label())})
  page.on('response',r=>{if(r.status()>=400)issues.push([label(),r.status(),r.url()])})
  await page.addInitScript(theme=>localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme,reduceMotion:true})),theme)
  async function inspect(){
    const result=await page.evaluate(async()=>{
      await document.fonts.ready
      const img=[...document.images]
      const list=img.flatMap(n=>[n.src,n.currentSrc])
      for(const node of document.querySelectorAll('[srcset]'))for(const c of node.srcset.split(','))list.push(c.trim().split(' ')[0])
      const broken=[]
      await Promise.all(img.filter(i=>i.getClientRects().length).map(async i=>{
        i.loading='eager'
        try{await i.decode()}catch{if(!i.naturalWidth&&i.src)broken.push(i.src)}
      }))
      const scene=document.querySelector('.dream-garden-backdrop');
      if(scene?.getClientRects().length && !scene.classList.contains('garden-ready'))broken.push('hidden backdrop')
      for(const el of document.querySelectorAll('[style]')){
        for(const [,u] of el.style.cssText.matchAll(/url\("([^"]+)"\)/g))list.push(u)
      }
      if(document.documentElement.scrollWidth>innerWidth+1)broken.push('overflow')
      if([...document.querySelectorAll('picture > source')].some(n=>n.getClientRects().length))
        broken.push('picture source changed the layout')
      const title=document.querySelector('.home-dream .home-title')?.getBoundingClientRect()
      const menu=document.querySelector('.home-dream .home-links')?.getBoundingClientRect()
      if(title && menu && innerHeight>540 && title.bottom>menu.top)broken.push('home title moved out of its row')
      if(document.querySelector('main .missing-state,main .chapter-load-status,main .lib-diagram-error'))broken.push('page content')
      const displayed=img.filter(i=>{
        if(!i.complete||!i.naturalWidth)return false
        const r=i.getBoundingClientRect()
        if(!r.width||!r.height||r.left>=innerWidth||r.right<=0||r.bottom<=0||r.top>=document.documentElement.scrollHeight)return false
        for(let n=i;n;n=n.parentElement){
          if(n.inert)return false
          const style=getComputedStyle(n)
          if(style.visibility==='hidden'||style.display==='none'||style.opacity==='0')return false
        }
        return true
      }).map(i=>i.currentSrc)
      return {list,broken,displayed}
    })
    for(const file of result.displayed)if(file)count(painted,file,label())
    for(const file of result.list)if(file)count(files,file,label())
    if(result.broken.length)issues.push([label(),result.broken])
  }
  async function ready(path){
    await page.waitForFunction(path=>!window.wjBoot?.active&&document.querySelector('main')?.dataset.path==='/'+path&&!document.querySelector('main[aria-busy],.workspace-body[aria-busy]'),path)
    await inspect()
    if(theme.startsWith('minimal-')&&!path.startsWith('settings'))await checkHorizon()
  }
  async function checkHorizon(){
    const view=await page.locator('.horizon-far,.horizon-near').evaluateAll(arcs=>arcs.map(arc=>{
      const img=arc.querySelector('img')
      const style=getComputedStyle(arc)
      const box=arc.getBoundingClientRect()
      return {src:img.currentSrc,opacity:Number(style.opacity),position:style.transform,
        visible:arc.checkVisibility({visibilityProperty:true,opacityProperty:true}),mask:style.maskImage,
        bounds:[box.left,box.top,box.right,box.bottom],
        filter:style.filter+' '+getComputedStyle(img).filter,rim:getComputedStyle(arc,'::after').backgroundImage,
        surface:getComputedStyle(arc.querySelector('.horizon-surface'),'::after').backgroundImage}
    }))
    assert.equal(view.length,2,label())
    assert.equal(view[0].src,view[1].src,label()+' should share the same image')
    assert.ok(view[0].src.includes('/'+artwork[theme].stem+'-'),label())
    assert.equal(view[1].visible,true,label()+' right horizon')
    assert.equal(view[0].visible,width>=900,label()+' left horizon')
    if(width>=900){
      assert.ok(view[0].opacity>0&&view[0].opacity<view[1].opacity,label()+' subdued left horizon')
      assert.notEqual(view[0].position,view[1].position,label()+' separate arcs')
      const [l,t,r,b]=view[0].bounds, [x,y,z,w]=view[1].bounds
      const center=await page.locator('.minimal-horizon .home-words,.section-motto').evaluate(el=>{
        const box=el.getBoundingClientRect()
        return (box.left+box.right)/2
      })
      assert.ok([l+z-2*center,r+x-2*center,t-y,b-w].every(d=>Math.abs(d)<1),label()+' mirrored horizons')
      assert.equal(view[0].mask,view[1].mask,label()+' matching horizon crops')
    }
    if(theme==='minimal-light'){
      for(const arc of view)assert.doesNotMatch(arc.filter,/invert\(/,label()+' natural daylight colours')
      assert.equal(view[0].rim,'none',label()+' quiet left horizon')
      assert.match(view[1].rim,/radial-gradient/,label()+' local eclipse')
      assert.notEqual(view[0].surface,view[1].surface,label()+' shadow on the near clouds only')
    }
  }
  await page.goto(base+'/#/')
  await ready('')
  for(const path of ['training','matches','reviews','heroes']){
    route=path+'-intro'
    await page.locator('.entry-'+path).click()
    await ready(path)
    if(['arena','star'].includes(theme)){
      route=path
      await page.locator('.chapter-toggle').click()
      await page.waitForSelector('#chapter-content:not([aria-busy]):not([inert])')
      await ready(path)
    }
    route='home'
    await page.evaluate(()=>location.hash='#/')
    await ready('')
  }
  for(const path of ['match/'+ids.at(-1),'reviews/insights','review/'+review,'hero/Sylas','hero/Sylas/lane','hero/Sylas/lane/Orianna','hero/Sylas/lane/top/Orianna',
    'hero/Sylas/build','hero/Sylas/build/top/burst/standard','settings','settings/profile','settings/connection']){
    route=path.split('/').slice(0,path.startsWith('review/')||path.startsWith('match/')?1:4).join('/')
    await page.evaluate(p=>location.hash='#/'+p,path)
    await ready(path)
  }
  await context.close()
  console.log(theme,width,'done',Object.keys(files).length,issues.length)
}
try{
  for(const [width,height,dpr] of [[1440,920,1],[390,844,2],[2160,980,1],[820,390,1],[320,568,1]]){
    const themes=['arena','dream','star']
    if([1440,390].includes(width))themes.push('minimal-light','minimal-dark')
    for(const theme of themes)await check(theme,width,height,dpr)
  }
}finally{
  await browser.close()
  await writeFile(process.argv[2],JSON.stringify({files,seen,painted,issues},null,1))
}
assert.deepEqual(issues,[])

const verified=new Set()
for(const row of figureAssignments){
  const variants=[true,false].flatMap(avif=>candidates(artwork[row.key],{avif}))
  const coverage=variants.flatMap(item=>painted[new URL(item.url,base).pathname.slice(1)]||[])
  for(const width of [1440,390]){
    assert.ok(coverage.some(place=>place.startsWith(row.theme+' '+width+' ')),row.key+' at '+width)
  }
  const identity=row.theme+'/'+row.id
  assert.ok(!verified.has(identity),'Repeated figure '+identity)
  verified.add(identity)
}
console.log('Visible on desktop and mobile:',verified.size,'individual figure assignments.')
