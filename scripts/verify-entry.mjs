import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)('playwright');
const executablePath=[process.env.CHROME_PATH,process.env.CHROME_BIN,'C:/Program Files/Google/Chrome/Application/chrome.exe','C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p));
const base=(process.env.PREVIEW_URL || 'http://127.0.0.1:4180').replace(/\/$/,'');
const browser=await chromium.launch({executablePath});
const names={arena:'未境',star:'逐星',dream:'绮梦','minimal-light':'浅色','minimal-dark':'深色'};
const paths=['training','matches','reviews','heroes'];
const errors=[];
try {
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
