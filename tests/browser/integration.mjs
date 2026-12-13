// End-to-end browser checks use a new database and bucket, never a developer or deployed site.
import assert from 'node:assert/strict'
import {randomBytes} from 'node:crypto'
import {createRequire} from 'node:module'
import {existsSync} from 'node:fs'
import {mkdtemp,rm,readFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {seed} from './seed.mjs'
import {verifyArchive} from '../../backend/restore.mjs'
const {chromium}=createRequire(import.meta.url)('playwright')
const work=await mkdtemp(join(tmpdir(),'weijing-accept-'))
process.env.WJ_HOME=work
const {start}=await import('../../scripts/start.mjs')
const password=randomBytes(20).toString('hex')
let site,browser
const errors=[]
async function newPage(theme,width=1366,height=900){
  const mobile=width<900
  const p=await browser.newPage({viewport:{width,height},isMobile:mobile,hasTouch:mobile,reducedMotion:'reduce',locale:'zh-CN'})
  p.setDefaultTimeout(15000)
  p.on('pageerror',error=>errors.push([theme,p.url(),error.message]))
  p.on('response',r=>{if(r.status()>=400)errors.push([r.url(),r.status()])})
  await p.addInitScript(theme=>{if(location.protocol==='about:')return;if(!localStorage.getItem('unfinished.v3.preferences'))localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme}))},theme)
  return p
}
async function ready(p,route){
  await p.waitForFunction(route=>document.querySelector('#main')?.dataset.path==='/'+route&&!window.wjBoot?.active&&!document.querySelector('main[aria-busy],.workspace-body[aria-busy]'),route)
  assert.equal(await p.locator('.missing-state,.chapter-load-status').count(),0,route+' failed')
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,route+' overflow')
}
async function go(p,route=''){
  await p.goto(site.origin+'/#/'+route,{waitUntil:'domcontentloaded'})
  await ready(p,route)
}
async function login(p){
  await go(p,'settings')
  await p.locator('.session-controls .quiet-action').click()
  assert.equal(await p.locator('[name=confirm]').count(),0)
  await p.locator('input[name=password]').fill(password)
  await p.locator('.manage-dialog .solid-action').click()
  await p.waitForSelector('.session-label.active',{state:'attached'})
}
const round=async(p,n)=>p.locator('.pf-cycle-round',{hasText:'第 '+n+' 轮'}).waitFor()
try{
  site=await start({port:0,build:false})
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||undefined})
  const guest=await newPage('star',390,844)
  for(const path of ['','training','matches','reviews','heroes','hero/Sylas','hero/Sylas/build','settings/profile']){
    await go(guest,path)
    assert.doesNotMatch(await guest.locator('body').innerText(),/听风入峡谷|模拟档案|模拟训练|示例|演示赛后/)
  }
  await go(guest,'settings/backup')
  assert.equal(await guest.locator('[data-archive]').count(),0)
  const downloads=await guest.locator('.archive-choice a').evaluateAll(nodes=>nodes.map(n=>n.href))
  assert.deepEqual(downloads,['source.zip','weijing-mcp.zip','WJSync.exe'].map(s=>'https://github.com/shenbenchu-afk/weijing-training/releases/latest/download/'+s))
  await go(guest,'settings')
  await guest.locator('.session-controls button').click()
  assert.equal(await guest.locator('input[name=confirm]').count(),1)
  await guest.keyboard.press('Escape')
  assert.equal((await fetch(site.origin+'/api/admin/helper')).status,401)
  for(const path of ['/backend/worker.mjs','/helper/dist/WJSync.exe','/reference/','/.env','/backend/.local/release/source.zip'])
    assert.equal((await fetch(site.origin+path)).status,404)
  const {review,ids,rich}=await seed(site.origin,password,105,true)
  await site.close()
  site=await start({port:0,build:false})
  for(const path of ['api/accounts','api/session','api/matches?account=blue','api/articles/'+review]){
    const resp=await fetch(site.origin+'/'+path)
    assert.ok(resp.ok)
    assert.match(resp.headers.get('cache-control'),/no-store/)
  }
  const desk=await newPage('arena')
  await login(desk)
  await go(guest,'matches')
  await round(guest,12)
  assert.equal(await guest.locator('.cycle-tools').count(),0)
  assert.equal(await guest.locator('.pf-history-row').count(),8)
  await guest.locator('.pf-pagination button').last().click()
  await guest.locator('.pf-pagination button[aria-current]',{hasText:'2'}).waitFor()
  await guest.locator('.pf-tabs button',{hasText:'已复盘'}).click()
  await guest.locator('.pf-history-row').nth(2).waitFor({state:'detached'})
  assert.equal(await guest.locator('.pf-history-row').count(),2)
  await go(desk,'matches')
  await desk.locator('.cycle-edit').click()
  await desk.locator('[name=round]').fill('15')
  await desk.locator('.plan-option:not(:disabled)').first().click()
  await desk.locator('[aria-label="第 1 场 后移"]').click()
  await desk.locator('.plan-editor .solid-action').click()
  await round(desk,15)
  await guest.reload()
  await round(guest,15)
  await desk.locator('.cycle-next').click()
  await desk.locator('.manage-dialog .solid-action').click()
  await round(desk,16)
  await guest.reload()
  await round(guest,16)
  assert.equal(await guest.locator('.pf-cycle-vacant').count(),3)
  await go(guest,'match/'+ids[0])
  assert.equal(await guest.locator('.pf-player').count(),10)
  await go(guest,'reviews')
  assert.equal(await guest.locator('.lib-article-link').count(),12)
  await guest.locator('.lib-pages button:last-of-type').tap()
  await guest.locator('.lib-page-number',{hasText:'2 / 2'}).waitFor()
  assert.equal(await guest.locator('.lib-article-link').count(),3)
  await guest.locator('.lib-article-link').first().tap()
  await guest.locator('.lib-read-title').waitFor()
  await guest.goBack()
  await guest.locator('.lib-page-number',{hasText:'2 / 2'}).waitFor()
  await guest.goto('about:blank')
  await go(guest,'review/'+rich)
  assert.equal(await guest.locator('.lib-generated-flow').count(),1,'首屏图示未就绪 '+(await guest.locator('.lib-prose').innerText()).slice(0,70))
  assert.equal(await guest.evaluate(()=>performance.getEntriesByType('resource').filter(r=>r.name.includes('graph-worker')).length),0)
  await guest.locator('.lib-diagram-placeholder').scrollIntoViewIfNeeded()
  await guest.locator('.lib-generated-flow').nth(1).waitFor()
  assert.equal(await guest.locator('.lib-diagram-error').count(),0)
  assert.equal(await guest.locator('.lib-zoom').count(),5)
  await guest.locator('.lib-generated-flow').nth(1).tap()
  await guest.locator('dialog.lib-dialog button',{hasText:'放大'}).tap()
  await guest.locator('.lib-figure-view.magnified').waitFor()
  await guest.keyboard.press('Escape')
  console.log('目录按需翻页和返回、首屏流程图、滚动后加载的 DOT、折线与地图、静态 SVG 和触屏放大通过。')
  await go(guest,'review/'+review)
  assert.equal(await guest.locator('details.lib-related').evaluate(n=>n.open),false)
  await guest.locator('details.lib-related summary').tap()
  assert.equal(await guest.locator('details.lib-related[open] .lib-related-match').count(),1)
  await go(guest,'hero/Sylas/lane/Orianna')
  assert.equal(await guest.locator('.lib-lane-note .lib-tab').count(),2)
  await guest.locator('.lib-lane-note .lib-tab:not([aria-current])').tap()
  await guest.locator('.lib-lane-note .lib-read-title',{hasText:'球的位置'}).waitFor()
  await go(guest,'hero/Sylas/build')
  assert.equal(await guest.locator('.lib-build-configs a').count(),2)
  await guest.locator('.lib-build-configs a',{hasText:'电刑'}).tap()
  await guest.locator('.lib-priority-step').first().filter({hasText:'Q'}).waitFor()
  await guest.locator('.lib-build-roles a',{hasText:'上路'}).tap()
  await guest.locator('.lib-build-roles a[aria-current]',{hasText:'上路'}).waitFor()
  assert.equal(await guest.locator('.lib-build-configs a').count(),1)
  assert.equal(await guest.locator('.lib-build-equipment button').count(),6)
  await guest.locator('.lib-build-equipment button').first().tap()
  await guest.locator('.lib-dialog[open]').waitFor()
  await guest.keyboard.press('Escape')
  await go(desk,'training')
  await desk.locator('.dt-count',{hasText:'10 场'}).waitFor()
  await desk.locator('.dt-focus-trigger').click()
  await desk.locator('dialog.dt-focus .dt-key input[value=history]').check()
  await desk.locator('.dt-history-fields input').first().fill('50')
  await desk.locator('.dt-history-fields input').last().fill('80')
  await desk.locator('.dt-apply').click()
  await desk.locator('.dt-history-taken',{hasText:'共 31 场'}).waitFor()
  await desk.keyboard.press('Escape')
  await desk.locator('.dt-toolbar select').first().selectOption('all')
  await desk.locator('.dt-count',{hasText:'105 场'}).waitFor()
  await desk.locator('select[aria-label="英雄范围"]').selectOption('Sylas')
  await desk.locator('.dt-count',{hasText:'14 场'}).waitFor()
  assert.match(await desk.locator('.dt-account-stats').innerText(),/105/)
  await desk.locator('.dt-method summary').click()
  await desk.locator('.dt-method .quiet-action').click()
  await desk.locator('#notice',{hasText:'已保存这个档案'}).waitFor()
  await go(guest,'training')
  assert.equal(await guest.locator('select[aria-label="英雄范围"]').inputValue(),'Sylas')
  await guest.locator('.dt-focus-trigger').tap()
  assert.equal(await guest.locator('dialog.dt-focus').evaluate(d=>d.scrollWidth>d.clientWidth+1),false)
  await guest.keyboard.press('Escape')
  await go(desk,'settings/connection')
  for(const scope of ['read','read_write','sync']){
    await desk.getByRole('button',{name:'创建密钥',exact:true}).click()
    await desk.locator('input[name=keyName]').fill('临时-'+scope)
    await desk.locator('input[name=scope][value='+scope+']').check()
    await desk.locator('.manage-dialog .solid-action').click()
    const justCreated=desk.locator('input[aria-label="新生成的授权密钥"]')
    const secret=await justCreated.inputValue()
    await desk.locator('.manage-dialog .solid-action').click()
    assert.ok(await desk.evaluate(s=>!JSON.stringify(localStorage).includes(s)&&!document.body.textContent.includes(s),secret))
    const status=async()=> (await fetch(site.origin+(scope==='sync'?'/api/sync/status':'/api/accounts'),{headers:{authorization:'Bearer '+secret}})).status
    assert.equal(await status(),200)
    await desk.locator('.mcp-key',{has:desk.getByText('临时-'+scope,{exact:true})}).locator('button').click()
    await desk.locator('dialog .manage-danger').click()
    await desk.locator('dialog.manage-dialog').waitFor({state:'detached'})
    assert.equal(await status(),401)
  }
  await go(desk,'settings/backup')
  assert.equal(await desk.locator('[data-archive]').count(),4)
  const releaseDir=process.env.WJ_RELEASE_DIR||join(process.cwd(),'backend','.local','release')
  const published=existsSync(join(releaseDir,'source.json'))
  const bundled=published||existsSync(join(process.cwd(),'RELEASE.json'))
  // Use Chrome's private file system for the picker. No OS dialog or user files.
  await desk.evaluate(()=>{window.showSaveFilePicker=async({suggestedName})=>{
    if(!suggestedName.endsWith('.zip'))throw Error('文件名缺少扩展名')
    return (await navigator.storage.getDirectory()).getFileHandle('业务备份.zip',{create:true})
  }})
  await desk.locator('[data-archive=data]').click()
  const status=desk.locator('.admin-notice')
  await desk.locator('[data-archive=data]:enabled').waitFor({timeout:60000})
  assert.match(await status.textContent(),/已保存 业务备份.zip/)
  const saved=await desk.evaluate(async()=>{
    const dir=await navigator.storage.getDirectory()
    const file=await (await dir.getFileHandle('业务备份.zip')).getFile()
    const result=[await file.slice(0,2).text(),await file.slice(-22,-20).text(),file.size]
    await dir.removeEntry('业务备份.zip')
    window.showSaveFilePicker=undefined
    return result
  })
  assert.deepEqual(saved.slice(0,2),['PK','PK'])
  assert.ok(saved[2]>1024)
  for(const kind of ['data',...(process.platform==='win32'?['helper']:[]),...(bundled?['source','full']:[])]){
    console.log('检查下载',kind)
    const [file]=await Promise.all([desk.waitForEvent('download',{timeout:120000}),desk.locator('[data-archive='+kind+']').click()])
    const location=await file.path()
    if(kind==='helper'){
      const exe=await readFile(location)
      assert.equal(exe.subarray(0,2).toString(),'MZ')
      if(published&&existsSync(join(releaseDir,'WJSync.exe')))assert.ok(exe.equals(await readFile(join(releaseDir,'WJSync.exe'))))
    }else {
      const content=verifyArchive(location)
      if(kind!=='source')assert.equal(content.tables.matches,105)
      if(kind!=='data')assert.ok(content.source.size>0)
    }
    await file.delete()
  }
  await desk.locator('.session-controls button').click()
  await desk.waitForSelector('.session-label:not(.active)',{state:'attached'})
  assert.equal(await desk.locator('[data-archive]').count(),0)
  console.log("权限、下载、统计、文章、出装检查通过")
  await login(guest)
  for(const theme of ['arena','dream','star','minimal-light','minimal-dark']){
    for(const width of [320,390,430]){
      await guest.setViewportSize({width,height:width===320?568:844})
      await go(guest,'settings')
      await guest.locator('#settings-theme-'+theme).click()
      for(const route of ['settings/connection','settings/backup','matches']){
        await go(guest,route)
        if(route==='matches'){
          await guest.locator('.cycle-edit').tap()
          await guest.locator('.plan-option').first().waitFor()
          const over=await guest.evaluate(()=>[...document.querySelectorAll('.manage-dialog,.plan-tools,.plan-option,.plan-slot,.plan-list,.manage-actions')].filter(n=>n.scrollWidth>n.clientWidth+1).map(n=>n.className))
          assert.deepEqual(over,[],[theme,width,over].join(' '))
          await guest.keyboard.press('Escape')
        }
      }
    }
  }
  assert.deepEqual(errors,[])
  console.log('Integrated UI passed: empty database, persisted restart, 105 matches, history, training, stats, articles, builds, key scopes, downloads, logout, 5 mobile skins.')
}finally{
  if(errors.length)console.error(errors.slice(0,10))
  await browser?.close()
  await site?.close()
  await rm(work,{recursive:true,force:true,maxRetries:4})
}
