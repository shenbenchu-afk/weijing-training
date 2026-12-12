// Exercise the live chart, its form and its source table in the same document.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)('playwright');
const executablePath=[process.env.CHROME_BIN,process.env.CHROME_PATH,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(path=>path&&existsSync(path));
const url=(process.env.PREVIEW_URL||'http://127.0.0.1:4180')+'/#/training';
const skins={dream:'绮梦',arena:'未境',star:'逐星','minimal-light':'浅色','minimal-dark':'深色'};
const sizes=[[1090,901],[1366,768],[900,600],[1920,1080]];
const errors=[];
const browser=await chromium.launch({executablePath});
try {
  const p=await browser.newPage({locale:'zh-CN',viewport:{width:1090,height:901},reducedMotion:'reduce'});
  p.setDefaultTimeout(6500);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('response',r=>{if(r.status()>=400)errors.push(r.status()+' '+r.url());});
  await p.addInitScript(()=>localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme:'dream'})));
  await p.goto(url);
  await p.waitForFunction(()=>!window.wjBoot?.active);
  await p.locator('.dt-work').waitFor();
  const panel=p.locator('dialog.dt-focus[open]');
  const diagram=p.locator('button.dt-diagram'),trigger=p.locator('.dt-focus-trigger');
  const key=id=>panel.locator('label[data-series="'+id+'"]');
  const values=id=>p.locator('.dt-table tbody td[data-series="'+id+'"]').evaluateAll(cells=>cells.map(c=>c.firstChild.textContent));
  const displayed=()=>panel.locator('.dt-dial-value').allTextContents();
  const originalAccount=await p.locator('.dt-cover-info').textContent();
  const frames=()=>p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve()))));
  const scroll=()=>p.evaluate(()=>window.scrollY);
  async function open(source,keyboard=false) {
    await p.locator('.dt-folio:not([aria-busy])').waitFor();
    await source.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await frames();
    const before=await scroll();
    if(keyboard){await source.focus();await p.keyboard.press('Enter');}
    else await source.click();
    await panel.waitFor();
    await frames();
    assert.equal(await p.getByRole('dialog',{name:'八维能力'}).count(),1);
    assert.ok(await panel.locator('.dt-focus-close').evaluate(el=>el===document.activeElement));
    assert.equal(await p.locator('.dt-key input').count(),8,'弹窗与原图共用一组复选框');
    assert.equal(await panel.locator('.dt-key input').count(),8);
    assert.deepEqual(await displayed(),await values('self'));
    const after=await scroll();
    assert.ok(Math.abs(before-after)<2,'打开时保留页面滚动位置 '+before+' -> '+after);
    return before;
  }
  async function close(source,before,how){
    if(how==='esc')await p.keyboard.press('Escape');
    else if(how==='outside')await p.mouse.click(18,108);
    else await panel.locator('.dt-focus-close').click();
    await p.locator('.dt-ability .dt-key').first().waitFor();
    await frames();
    assert.equal(await panel.count(),0);
    assert.ok(await source.evaluate(el=>el===document.activeElement),'焦点回到触发按钮');
    assert.ok(Math.abs(before-await scroll())<2,'关闭后滚动位置不变');
    assert.equal(await p.locator('.dt-dial').count(),1);
    assert.equal(await p.locator('.dt-ability .dt-key').count(),8);
    assert.equal(await p.locator('.dt-cover-info').textContent(),originalAccount);
  }
  async function checkBox(tag) {
    const facts=await panel.evaluate(d=>{
      const rect=n=>n.getBoundingClientRect(),r=rect(d);
      const el=s=>d.querySelector(s);
      const plot=rect(el('.dt-focus-plot')),legend=rect(el('.dt-focus-legend'));
      const children=Array.from(d.querySelectorAll('button,.dt-key,.dt-key span,.dt-dial text,input,.dt-focus-context,.dt-history-result,.dt-focus-reading,.dt-reason')).filter(n=>n.checkVisibility());
      const bad=children.filter(n=>{
        const a=rect(n);
        return a.left<r.left+3||a.right>r.right-3||a.bottom>r.bottom-3||a.top<r.top+3||
          (n.localName==='text'&&(a.top<plot.top||a.bottom>legend.top));
      });
      const cols=new Set(Array.from(d.querySelectorAll('.dt-key'),n=>rect(n).left)).size;
      return {bad:bad.map(n=>n.outerHTML.slice(0,100)),cols,
        centered:Math.abs(r.left+r.right-innerWidth)<2 && Math.abs(r.top+r.bottom-innerHeight)<2,
        spill:[d.scrollWidth-d.clientWidth,d.scrollHeight-d.clientHeight],
        scale:rect(el('.dt-rim')).width/rect(document.querySelector('.dt-ability .dt-rim')).width,
        lock:getComputedStyle(document.documentElement).overflow};
    });
    assert.deepEqual(facts.bad,[],tag);
    assert.deepEqual(facts.spill,[0,0],tag);
    assert.ok(facts.centered && facts.scale>1.35 && facts.cols===4 && facts.lock==='hidden',tag+JSON.stringify(facts));
  }
  const matchSeries=async()=>{
    const selected=await panel.locator('input:checked').evaluateAll(es=>es.map(n=>n.value));
    for(const s of ['.dt-focus','.dt-ability']){
      assert.deepEqual(await p.locator(s+' .dt-trace').evaluateAll(es=>es.map(n=>n.dataset.series).reverse()),selected);
    }
    assert.deepEqual(await p.locator('.dt-table thead [data-series]').evaluateAll(es=>es.map(n=>n.dataset.series)),selected);
  };
  let saved;
  for(const [skin,name] of Object.entries(skins)) {
    if(skin!=='dream'){
      await p.locator('.theme-trigger').click();
      await p.getByRole('button',{name,exact:true}).click();
      await p.locator('.dt-work[data-skin="'+skin+'"]').waitFor();
      assert.deepEqual(await p.locator('.dt-filter-mount select').evaluateAll(ns=>ns.map(n=>n.value)),['20','pool','中路']);
      assert.deepEqual(await p.locator('.dt-key input:checked').evaluateAll(ns=>ns.map(n=>n.value)),['self','rank-diamond','history']);
      assert.deepEqual(await values('history'),saved);
      await p.getByLabel('统计范围').selectOption('10');
      await p.getByLabel('英雄范围').selectOption('all');
      await p.getByLabel('游戏位置').selectOption('all');
      for(const id of ['history','rank-diamond'])await p.locator('.dt-key input[value="'+id+'"]').uncheck();
      for(const id of ['rank-platinum','rank-challenger'])await p.locator('.dt-key input[value="'+id+'"]').check();
    }
    await p.evaluate(()=>document.fonts.ready);
    let before=await open(diagram);
    assert.match(await panel.locator('.dt-focus-context').innerText(),/最近 10 场.*全部英雄.*全部位置/);
    await key('rank-challenger').hover();
    assert.deepEqual(await displayed(),await values('rank-challenger'));
    assert.equal(await panel.locator('.is-muted').count(),2);
    await p.mouse.move(20,280);
    await p.mouse.wheel(0,250);
    await frames();
    assert.equal(await scroll(),before);
    assert.deepEqual(await displayed(),await values('self'));
    await close(diagram,before,'outside');
    before=await open(trigger,true);
    for(let i=0;i<2;i++)await p.keyboard.press('Tab');
    assert.deepEqual(await displayed(),await values('rank-platinum'));
    await p.keyboard.press('Space');
    await matchSeries();
    await key('rank-challenger').click();
    await key('self').click();
    await matchSeries();
    assert.ok(await panel.locator('.dt-reason').isVisible());
    assert.equal(await panel.locator('.dt-focus-reading').isVisible(),false);
    assert.deepEqual(await displayed(),[]);
    await key('self').click();
    await key('rank-diamond').click();
    await close(trigger,before,'esc');

    await p.getByLabel('统计范围').selectOption('20');
    await p.getByLabel('英雄范围').selectOption('pool');
    await p.getByLabel('游戏位置').selectOption('中路');
    before=await open(trigger);
    assert.match(await panel.locator('.dt-focus-context').innerText(),/最近 20 场.*个人英雄池.*中路/);
    assert.equal(await p.locator('.dt-count').innerText(),'20 场对局');
    await key('history').click();
    const first=panel.getByLabel('起始场次'),last=panel.getByLabel('结束场次');
    await first.fill('6');await last.fill('5');
    await panel.locator('.dt-apply').click();
    assert.ok(await last.evaluate(input=>input.validity.customError));
    await first.fill('2');await panel.locator('.dt-apply').click();
    await p.locator('.dt-folio:not([aria-busy])').waitFor();
    assert.match(await panel.locator('.dt-history-result').innerText(),/第 2～5 场，共 4 场/);
    saved=await values('history');
    await key('history').hover();
    assert.deepEqual(await displayed(),saved);
    await matchSeries();
    await close(trigger,before,'button');
    assert.deepEqual(await p.locator('.dt-history-fields input').evaluateAll(es=>es.map(n=>n.value)),['2','5']);
    for(const [width,height] of sizes){
      await p.setViewportSize({width,height});
      before=await open(diagram);
      await checkBox(name+' '+width+'×'+height);
      await close(diagram,before,'esc');
    }
    await p.setViewportSize({width:1090,height:901});
    await p.getByLabel('游戏位置').selectOption('辅助');
    before=await open(diagram);
    assert.match(await panel.locator('.dt-focus-context').innerText(),/共 0 场/);
    assert.equal(await panel.locator('.dt-trace circle').count(),0);
    assert.ok(await panel.locator('.dt-apply').isDisabled());
    await close(diagram,before,'button');
    await p.getByLabel('游戏位置').selectOption('中路');
    await p.locator('.dt-folio:not([aria-busy])').waitFor();
    assert.deepEqual(await values('history'),saved);
    console.log(name,'雷达放大、多选、悬停读数、历史区间、空态、关闭和焦点恢复通过');
  }
  // Closing and immediately reopening in the same task must not detach the form.
  await diagram.evaluate(b=>{b.click();document.querySelector('.dt-focus').close();b.click();});
  await frames();
  assert.equal(await panel.locator('.dt-key').count(),8);
  await p.keyboard.press('Escape');
  await p.locator('.dt-ability .dt-history-fields').waitFor();
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
