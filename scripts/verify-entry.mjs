import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';

const {chromium}=createRequire(import.meta.url)('playwright');
const executablePath=[process.env.CHROME_PATH,process.env.CHROME_BIN,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p));
const base=(process.env.PREVIEW_URL || 'http://127.0.0.1:4180').replace(/\/$/,'');
const browser=await chromium.launch({executablePath});
const names={arena:'未境',star:'逐星',dream:'绮梦','minimal-light':'浅色','minimal-dark':'深色'};
const paths=['training','matches','reviews','heroes'];
const errors=[];

async function verifyNavigation(page,skin,path) {
  const current=page.locator('.section-nav a[aria-current="page"]');
  assert.equal(await current.getAttribute('href'),'#/'+path);
  const clearance=await current.evaluate(async link=>{
    await document.fonts.ready;
    const label=document.createRange();
    label.selectNodeContents(link);
    const marker=getComputedStyle(link,'::after');
    const border=link.getBoundingClientRect().bottom-parseFloat(getComputedStyle(link).borderBottomWidth);
    const top=marker.content==='none'?border:border-parseFloat(marker.bottom)-parseFloat(marker.height);
    return Math.min(top,border)-label.getBoundingClientRect().bottom;
  });
  const id=`${skin}-${path}-${page.viewportSize().width}`;
  if(process.env.VERIFY_OUTPUT_DIR) {
    const {x,y,width,height}=await page.locator('.section-nav').boundingBox();
    await page.screenshot({path:join(process.env.VERIFY_OUTPUT_DIR,`nav-${id}.png`),clip:{x:x-32,y,width:width+64,height:height+6},animations:'disabled'});
  }
  assert.ok(clearance>=4,`${id} 导航文字与选中标记的间距只有 ${clearance}px`);
}

async function verifyStarHomeMotion(viewport) {
  const mobile=viewport.width<900;
  const page=await browser.newPage({viewport,isMobile:mobile,hasTouch:mobile,reducedMotion:'no-preference'});
  try {
    await page.addInitScript(()=>{
      if (!localStorage.getItem('unfinished.v3.preferences')) localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme:'star'}));
    });
    await page.goto(base+'/#/');
    const waitForSky=()=>page.waitForFunction(()=>document.querySelector('.home-star .sky-motion') && !window.wjBoot?.active);
    await waitForSky();
    const sampleSky=()=>page.locator('.sky-motion').evaluate(async sky=>{
      const tails=[...sky.querySelectorAll('.sky-tail')];
      const streak=sky.querySelector('.sky-streak');
      const moving=streak?.getAnimations().some(animation=>animation.playState==='running');
      const bounds=sky.getBoundingClientRect();
      const mode=document.documentElement.dataset.motion;
      const animations=sky.getAnimations({subtree:true}).filter(animation=>animation.playState==='running');
      for(const animation of animations) animation.pause();
      await Promise.all(animations.map(animation=>animation.ready));
      // Sample the full cycle without making the test wait for each flight.
      const frames=(mode==='full'?[0,.16,.32,.75,.99]:[0]).map(phase=>{
        for(const animation of animations) {
          const {delay,duration}=animation.effect.getTiming();
          animation.currentTime=delay+duration*phase;
        }
        return {
          stars:tails.map(tail=>{
            const head=tail.getBoundingClientRect();
            const trail=tail.querySelector('.comet-train');
            const visible=trail?.checkVisibility({opacityProperty:true,visibilityProperty:true}) &&
              head.left>=bounds.left && head.right<=bounds.right && head.top>=bounds.top && head.bottom<=bounds.bottom;
            const wake=trail.getBoundingClientRect();
            const highlight=trail.querySelector('.comet-filament-light');
            const matrix=trail.getScreenCTM();
            const {width,height}=trail.viewBox.baseVal;
            const tip=new DOMPoint(width,height/2).matrixTransform(matrix);
            const tailEnd=new DOMPoint(0,height/2).matrixTransform(matrix);
            return {
              bounds:[head.x,head.y,head.width,head.height,wake.x,wake.y,wake.width,wake.height],
              tipX:tip.x,
              towardsPlanet:tip.x>bounds.left+bounds.width/2 && tip.x<tailEnd.x && tip.y>tailEnd.y,
              clear:wake.right<=bounds.right && wake.top>=bounds.top &&
                wake.bottom<=document.querySelector('.home-star .home-links').getBoundingClientRect().top,
              visible,
              highlight:getComputedStyle(highlight).strokeDashoffset,
              halo:getComputedStyle(tail,'::before').opacity,
              wake:getComputedStyle(trail).opacity
            };
          }),
          streakX:streak?.getBoundingClientRect().left
        };
      });
      for(const animation of animations) animation.play();
      return {frames,moving,width:bounds.width,mode,running:animations.length};
    });
    const result=await sampleSky();
    assert.equal(result.mode,'full');
    const stars=result.frames[0].stars;
    assert.equal(stars.length,4);
    if(mobile){
      assert.ok(stars.every(s=>s.towardsPlanet&&s.clear),'手机彩色流星应在右侧天空，亮头朝向左下方的星球，避开入口');
      assert.ok(stars.every((s,i)=>!i||s.tipX>stars[i-1].tipX),'逐道反转方向应保留原有颜色次序');
    }
    for(const frame of result.frames) {
      assert.deepEqual(frame.stars.map(star=>star.bounds),stars.map(star=>star.bounds),'四道常驻流星的星头和尾迹应固定在画面里');
      assert.ok(frame.stars.every(star=>star.visible && Number(star.halo)>0 && Number(star.wake)>0),'星头和尾迹应持续可见');
    }
    for(const index of stars.keys()) {
      for(const field of ['highlight','halo','wake']) {
        const values=result.frames.map(frame=>frame.stars[index][field]);
        assert.ok(new Set(values).size>1,`第 ${index+1} 道流星应保留 ${field} 光效`);
      }
    }
    const positions=result.frames.map(frame=>frame.streakX);
    assert.ok(result.moving && Math.max(...positions)-Math.min(...positions)>result.width,'过境流星应划过画面');
    const verifyReduced=async()=>{
      await page.waitForFunction(()=>document.documentElement.dataset.motion==='reduced');
      const reduced=await sampleSky();
      assert.equal(reduced.running,0,'减少动态效果时天空应静止');
      assert.deepEqual(reduced.frames[0].stars.map(star=>star.bounds),stars.map(star=>star.bounds));
      assert.ok(reduced.frames[0].stars.every(star=>star.visible && Number(star.halo)>0 && Number(star.wake)>0));
      assert.equal(await page.locator('.sky-streak').first().isVisible(),false);
    };
    await page.emulateMedia({reducedMotion:'reduce'});
    await verifyReduced();
    await page.emulateMedia({reducedMotion:'no-preference'});
    await page.evaluate(()=>localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme:'star',reduceMotion:true})));
    await page.reload();
    await waitForSky();
    await verifyReduced();
  } finally {await page.close();}
}

try {
  for(const viewport of [{width:1366,height:768},{width:390,height:844},{width:844,height:390}]) await verifyStarHomeMotion(viewport);
  for(const skin of Object.keys(names)) {
    const page=await browser.newPage({locale:'zh-CN',viewport:{width:1366,height:768},reducedMotion:'reduce'});
    await page.addInitScript(s=>{if(!localStorage.getItem('unfinished.v3.preferences'))localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme:s}));},skin);
    page.on('pageerror',e=>errors.push(e.message));
    const ready=path=>page.waitForFunction(p=>document.querySelector('main')?.dataset.path==='/'+p && !window.wjBoot?.active && !document.querySelector('main').hasAttribute('aria-busy'),path);
    async function direct(path){await page.goto(base+'/#/'+path);await ready(path);}
    const gate=page.locator('.chapter-view'),toggle=page.locator('.chapter-toggle');
    const interactive=['arena','star'].includes(skin);
    async function phase(path,mode) {
      await ready(path);
      assert.equal(await toggle.count(),interactive?1:0,skin+' '+path);
      if(interactive) {
        assert.equal(await gate.getAttribute('data-phase'),mode,skin+' '+path);
        assert.equal(await toggle.getAttribute('aria-expanded'),String(mode==='expanded'));
        assert.equal(await page.locator('#chapter-content').evaluate(n=>n.inert),mode==='intro');
      }
      assert.equal(await page.locator('.sky-motion').count(),0);
    }
    for(const path of paths){
      await direct(''); const entry=page.locator('.home-entry[href="#/'+path+'"]');
      await entry.focus();await page.keyboard.press('Enter');
      await phase(path,'intro');
      await verifyNavigation(page,skin,path);
      if(interactive){
        const [x,y]=[[12,80],[1345,85],[18,700],[1110,570]][paths.indexOf(path)];
        await page.mouse.click(x,y);await phase(path,'expanded');
        await toggle.click();await phase(path,'intro');
        // A reload while deliberately collapsed is still a fresh content visit.
        await page.reload();await phase(path,'expanded');
        assert.equal(await page.locator('.ao-figure').count(),0,'直达正文不应预载隐藏的开场人物');
        await toggle.click();await phase(path,'intro');
        await page.locator('.section-nav a[href="#/'+path+'"]').click();await phase(path,'expanded');
      }
      const next=paths[(paths.indexOf(path)+1)%paths.length];
      await page.locator('.section-nav a[href="#/'+next+'"]').click();await phase(next,'expanded');
      // At narrower desktop widths the header switches from grid to flex.
      await page.setViewportSize({width:1090,height:768});
      await verifyNavigation(page,skin,next);
      await page.setViewportSize({width:1366,height:768});
      await page.goBack();await phase(path,'expanded');
    }
    await direct('heroes');await phase('heroes','expanded');
    await page.locator('a[href="#/hero/Sylas"]').first().click();await ready('hero/Sylas');
    assert.equal(await toggle.count(),0);
    await page.goBack();await phase('heroes','expanded');
    if(interactive){
      await direct('');
      const [child]=await Promise.all([page.context().waitForEvent('page'),page.locator('.entry-training').click({modifiers:['Control']})]);
      await child.locator('.workspace-training[data-phase=intro]').waitFor();
      assert.equal(new URL(child.url()).searchParams.has('homeEntry'),false);
      await child.reload();await child.locator('.workspace-training[data-phase=expanded]').waitFor();await child.close();
      await direct('');await page.locator('.entry-matches').click();await phase('matches','intro');
      const next=skin==='arena'?'star':'arena';
      await page.locator('.theme-trigger').click();await page.locator('.theme-option').filter({hasText:names[next]}).click();
      await page.locator('.workspace-matches[data-skin="'+next+'"][data-phase="expanded"]').waitFor();
      await page.locator('.settings-link').click();await ready('settings');
      await page.locator('.settings-mast .crumb-back').click();await phase('matches','expanded');
    }
    await page.close();
  }
  assert.deepEqual(errors,[]);console.log('五种皮肤、四个首页入口、顶部导航、直接访问、刷新、详情返回、换肤与手动收展通过。');
} finally {await browser.close();}
