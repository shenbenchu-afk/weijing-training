// Run with a seeded, private test site.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {mkdir,readFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {resolve} from 'node:path';

const {chromium,webkit}=createRequire(import.meta.url)('playwright');
const base=(process.env.PREVIEW_URL || 'http://127.0.0.1:4180').replace(/\/$/,'');
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const {ids,review}=JSON.parse(await readFile(resolve(process.env.WJ_HOME,'data.json'),'utf8'));
const captures=process.env.VERIFY_OUTPUT_DIR;
const useWebKit=process.argv.includes('--webkit');
const executablePath=[process.env.CHROME_PATH,process.env.CHROME_BIN,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p&&existsSync(p));
const browser=useWebKit ? await webkit.launch() : await chromium.launch({executablePath});
const themes=['arena','dream','star','minimal-light','minimal-dark'];
const sections=['training','matches','reviews','heroes'];
const paths=['',...sections,'match/'+ids.at(-1),'review/'+review,'reviews/insights',
  'hero/Sylas','hero/Sylas/lane','hero/Sylas/build','settings','settings/profile',
  'settings/backup','settings/connection'];
const widths=useWebKit ? [[375,812],[844,390]] :
  [[320,568],[360,740],[390,844],[430,932],[844,390],[932,430]];
const errors=[];
let screens=0;

async function verify(theme) {
  const page=await browser.newPage({isMobile:true,hasTouch:true,locale:'zh-CN',reducedMotion:'reduce',
    viewport:{width:390,height:844}});
  const gate=['arena','star'].includes(theme);
  const client=useWebKit ? null : await page.context().newCDPSession(page);
  page.on('pageerror',err=>errors.push([theme,page.url(),err.message]));
  page.on('response',r=>{if(r.status()>=400)errors.push([theme,r.url(),r.status()]);});
  page.setDefaultTimeout(useWebKit?45000:15000);
  await page.addInitScript(theme=>localStorage.setItem('unfinished.v3.preferences',JSON.stringify({theme})),theme);
  const loc=s=>page.locator(s);
  async function ready(path,opening=false) {
    await page.waitForFunction(path=>{
      const main=document.querySelector('main');
      return main.dataset.path==='/'+path && !main.hasAttribute('aria-busy') && !window.wjBoot?.active;
    },path).catch(e=>{console.error(theme,path,page.url(),errors);throw e;});
    assert.equal(await loc('.missing-state').count(),0,theme+' '+path);
    assert.equal(await loc('.chapter-view[data-phase=intro]').count(),Number(opening),theme+' '+path);
    if(!opening)assert.equal(await loc('.workspace-body[inert]').count(),0);
    await page.evaluate(()=>document.fonts.ready);
  }
  async function go(path) {
    await page.evaluate(path=>{location.hash='#/'+path;},path);
    await ready(path);
  }
  async function tap(selector) {
    const target=loc(selector).first();
    await target.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
    await target.tap();
  }
  async function swipe(dx,dy) {
    // Real browser touch sequences, including the native gesture recognizer.
    const send=(type,x,y)=>client.send('Input.dispatchTouchEvent',{type,touchPoints:type==='touchEnd'?[]:[{x,y}]});
    await send('touchStart',160,482);
    for(let i=1;i<=8;i++) {
      await page.waitForTimeout(18);
      await send('touchMove',160+dx*i/8,482+dy*i/8);
    }
    await send('touchEnd');
  }
  async function capture(id) {
    if (!captures) return;
    await page.evaluate(async()=>{
      await Promise.allSettled([...document.images].filter(i=>i.loading!=='lazy').map(i=>i.decode()));
      await new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done)));
    });
    await page.screenshot({path:resolve(captures,theme+'-'+id+'.jpg'),quality:93});
  }
  await page.goto(base+'/#/',{waitUntil:'domcontentloaded'});
  await ready('');
  for (const [width,height] of widths) {
    await page.setViewportSize({width,height});
    for(const path of paths) {
      await go(path);
      if(!path && theme.startsWith('minimal-')) {
        assert.equal(await loc('.horizon-far').isVisible(),false,theme+' '+width+' 手机首页隐藏左弧');
        assert.equal(await loc('.horizon-near').isVisible(),true,theme+' '+width+' 手机首页保留右弧');
      }
      if(path==='hero/Sylas/lane') {
        const inset=await loc('.lib-lane-note .lib-prose').evaluate(body=>{
          const card=body.closest('.lib-lane-note').getBoundingClientRect();
          const text=body.getBoundingClientRect();
          return Math.min(text.left-card.left,card.right-text.right);
        });
        assert.ok(inset>=14,theme+' '+width+' 对线正文贴边 '+inset+'px');
      }
      const issues=await page.evaluate(()=>{
        const bad=[],root=document.documentElement;
        if(root.scrollWidth>root.clientWidth+1)
          bad.push('document width '+root.scrollWidth);
        if(getComputedStyle(root).minWidth==='900px')bad.push('desktop layout');
        for(const n of document.querySelectorAll('.home-entry,.nav-link,.shell-tools>button,.theme-trigger,.section-motto,.workspace-body')) {
          const box=n.getBoundingClientRect();
          if(box.left< -1||box.right>innerWidth+1)bad.push(n.className);
        }
        for(const n of document.querySelectorAll('.nav-link,.home-entry')) {
          const r=n.getBoundingClientRect();
          if (r.width<44||r.height<42)bad.push('undersized '+n.className);
          if (n.matches('.nav-link') && !n.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)))
            bad.push('covered '+n.textContent);
        }
        return bad;
      });
      assert.deepEqual(issues,[],[theme,width,path,issues].join(' '));
      if (width===390) await capture(path.replaceAll('/','-')||'home');
      screens++;
    }
  }
  await page.setViewportSize({width:390,height:844});
  for(const [i,path] of sections.entries()) {
    await go('');
    await tap('.entry-'+path);
    await ready(path,gate);
    if(gate) {
      assert.equal(await loc('#chapter-content').evaluate(n=>n.inert),true);
      await capture('opening-'+path);
      if (client) {
        await swipe(100,-8);await swipe(0,-18);await swipe(0,95);
        await ready(path,true);
        await swipe(8,-180);
      } else await tap('.chapter-toggle');
      await loc('#chapter-content:not([inert]):not([aria-busy])').waitFor();
      await ready(path);
      if(client) await page.waitForTimeout(100);
    }
    const next=sections[(i+1)%4];
    await tap('.section-nav [href="#/'+next+'"]');
    await ready(next);
    await page.goBack();await ready(path);
    await page.reload();await ready(path);
  }
  if(gate) {
    await go('');await tap('.entry-training');await ready('training',true);
    await page.reload();await ready('training');
    await go('');await tap('.entry-heroes');await ready('heroes',true);
    await tap('.chapter-toggle');await loc('#chapter-content .lib-hero-link').first().waitFor();
    await ready('heroes');
    await tap('.chapter-toggle');await ready('heroes',true);
    if(client)await swipe(8,-180);else await tap('.chapter-toggle');
    await ready('heroes');
  }
  await tap('.lib-hero-link[href="#/hero/Sylas"]');await ready('hero/Sylas');
  await page.goBack();await ready('heroes');
  await tap('.nav-home');await ready('');
  if(theme==='star') {
    const wall=loc('.star-wallpaper');
    await wall.evaluate(im=>im.decode());
    assert.match(await wall.evaluate(im=>im.currentSrc),/mobile\/star-home-/);
  }
  await go('training');
  const label=loc('.dt-dial-label').first();
  await label.evaluate(el=>el.scrollIntoView({block:'center'}));
  const r=await label.evaluate(n=>n.getBoundingClientRect().toJSON());
  await page.touchscreen.tap(r.x+r.width/2,r.y+r.height/2);
  await loc('.dt-axis-report:not([hidden])').waitFor();
  await tap('.dt-axis-jump');await tap('.dt-track .dt-step');
  await go('matches');
  const last=loc('.pf-history-row').last();
  await last.evaluate(a=>a.scrollIntoView({block:'center'}));
  const y=await page.evaluate(()=>scrollY);
  const match=(await last.getAttribute('href')).slice(2);
  await last.tap();await ready(match);
  await tap('.pf-gear [data-asset-preview]');
  await loc('.lib-dialog[open]').waitFor();
  await tap('.lib-dialog-bar button');
  await tap('.pf-back');await ready('matches');
  assert.ok(Math.abs(await page.evaluate(()=>scrollY)-y)<5,theme+' list position');
  await go('hero/Sylas/build');
  for (const section of ['.lib-rune-groups','.lib-priority','.lib-build-equipment']) {
    await tap(section+' .lib-asset-button');
    await loc('.lib-dialog[open] .lib-asset-description').waitFor();
    await tap('.lib-dialog-bar button');
  }
  await go('review/'+review);await tap('.lib-zoom');
  await tap('.lib-dialog-bar button');await loc('.lib-figure-view.magnified').waitFor();
  await tap('.lib-dialog-bar button:last-child');
  await go('settings/profile');
  const field=loc('.profile-pick.selected b');
  const name=await field.innerText();
  await tap('.theme-trigger');await tap('.theme-option:not([aria-pressed=true])');
  assert.equal(await field.innerText(),name);
  await page.close();
  console.log(theme,'通过');
}
try {
  if (captures) await mkdir(captures,{recursive:true});
  for (const theme of themes) await verify(theme);
  assert.deepEqual(errors,[]);
  console.log(screens+' 个页面组合及入口、历史、触屏交互检查通过');
} finally { await browser.close(); }
