// Run via tests/browser/suite.mjs against its local, seeded workerd instance.
// Each case starts with an isolated browser profile and uses the real site.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {createRequire} from 'node:module';

const {chromium}=createRequire(import.meta.url)('playwright');
const executablePath=[process.env.CHROME_PATH,process.env.CHROME_BIN,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(path=>path && existsSync(path));
const base=(process.env.PREVIEW_URL || '').replace(/\/$/,'');
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const title='源计划 · A-01';
const preference='unfinished.v3.preferences';
const browser=await chromium.launch({executablePath});

async function run(label,{width=1366,height=768,theme='project',fallback=false,...options},test) {
  const page=await browser.newPage({locale:'zh-CN',viewport:{width,height},reducedMotion:'reduce',...options});
  const errors=[];
  page.setDefaultTimeout(12000);
  page.on('pageerror',e=>errors.push(e.message));
  page.on('response',response=>{
    if(response.status()>=400)errors.push(response.status()+' '+response.url());
  });
  await page.addInitScript(({theme,preference,fallback})=>{
    if(!localStorage.getItem(preference)) localStorage.setItem(preference,JSON.stringify({theme}));
    // Observe actual media playback, including the browser's MP3 compatibility path.
    const NativeAudio=window.Audio;
    window.projectTestAudio=[];
    window.Audio=function(...args) {
      const audio=new NativeAudio(...args);
      if(fallback) {
        const support=audio.canPlayType.bind(audio);
        audio.canPlayType=type=>type.includes('ogg')?'':support(type);
      }
      window.projectTestAudio.push(audio);
      return audio;
    };
    window.Audio.prototype=NativeAudio.prototype;
  },{theme,preference,fallback});
  try {
    await test(page);
    assert.deepEqual(errors,[],label+' 页面异常或资源错误');
    console.log('通过 · '+label);
  } catch(error) {
    console.error('失败 · '+label+' '+page.url(),errors);
    throw error;
  } finally {await page.close();}
}

async function ready(page,path,theme='project') {
  await page.waitForFunction(({path,theme})=>{
    const main=document.querySelector('#main');
    return window.wjBoot?.active===false && document.documentElement.dataset.theme===theme && !main?.hasAttribute('aria-busy') && main?.dataset.path==='/'+path;
  },{path,theme});
  assert.equal(await page.locator('main .missing-state').count(),0,path+' 无法载入');
  if(theme!=='project')return;
  await page.evaluate(()=>document.fonts.ready);
  assert.equal(await page.locator('a[href="#/heroes"],a[href^="#/hero/"],.lib-hero-pool,.lib-hero-tabs,.chapter-toggle').count(),0,path+' 存在其他栏目入口或开场');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),path+' 横向溢出');
  if(!['','archive'].includes(path)) {
    assert.deepEqual(await page.locator('.section-nav>a').allTextContents(),['训练首页','排位记录','复盘中心']);
  }
}
async function visit(page,path,theme='project',query='') {
  await page.goto(base+'/'+query+'#/'+path);
  await ready(page,path,theme);
}
const saved=page=>page.evaluate(key=>JSON.parse(localStorage.getItem(key)).theme,preference);
const selectSkin=async (page,name)=>{
  await page.locator('.theme-trigger').click();
  await page.locator('.theme-menu').getByRole('button',{name,exact:true}).click();
};
async function playing(page,filename) {
  await page.waitForFunction(file=>{
    const [audio]=window.projectTestAudio;
    if(!audio?.currentSrc)return false;
    const [name,ext]=file.split('.');
    const track=name==='project'&&ext==='ogg'?'projectVorbis':name;
    const url=new URL(audio.currentSrc);
    return url.origin===location.origin && url.pathname.startsWith('/bundle/music/'+track+'-') &&
      url.pathname.endsWith('.'+ext) && audio.currentTime>0 &&
      !audio.loop && !audio.paused && !audio.muted && !audio.error && audio.duration>1;
  },filename);
  assert.equal(await page.evaluate(()=>window.projectTestAudio.length),1,'同页应共用一个音乐实例');
}

async function offlineMusic(page) {
  await visit(page,'','project','?theme=project');
  assert.equal(await page.evaluate(()=>performance.getEntriesByName('wj-first-screen').length),1);
  assert.ok(await page.evaluate(()=>window.wjPWA.ready));
  await page.reload();
  await ready(page,'');
  assert.ok(await page.evaluate(()=>wjBoot.cacheHit));
  await page.locator('.shell-tools .music-toggle').click();
  await playing(page,'project.ogg');
  const url=await page.evaluate(()=>window.projectTestAudio[0].src);
  const path=new URL(url).pathname;
  assert.match(path,/^\/bundle\/music\/projectVorbis-[a-f0-9]{32}\.ogg$/);
  const bytes=await page.evaluate(async url=>{
    const r=await fetch(url,{headers:{Range:'bytes=0-'}});
    const data=new Uint8Array(await r.arrayBuffer());
    return [r.status,r.headers.get('content-type'),data.length,...data.subarray(0,4)];
  },url);
  assert.deepEqual(bytes.slice(0,2),[206,'audio/ogg']);
  assert.deepEqual(bytes.slice(3),[79,103,103,83]);
  await page.waitForFunction(async path=>(await (await caches.open('weijing-public-v1')).keys())
    .some(r=>new URL(r.url).pathname===path),path);
  await page.context().setOffline(true);
  try {
    const result=await page.evaluate(async url=>{
      const r=await fetch(url,{headers:{Range:'bytes=0-3'}});
      return [r.status,r.headers.get('content-range'),r.headers.get('content-type'),await r.text()];
    },url);
    assert.deepEqual(result,[206,'bytes 0-3/'+bytes[2],'audio/ogg','OggS']);
    await page.reload();
    await ready(page,'');
    await page.locator('.pj-welcome').click();
    await page.locator('.pj-skyline[data-open=true]').waitFor();
    await page.locator('.pj-clash').evaluate(img=>img.decode());
  } finally {await page.context().setOffline(false);}
}

async function unavailable(page) {
  await ready(page,'settings','arena');
  assert.equal(await saved(page),'project','临时回退不得改写已保存的桌面主题');
  await page.locator('#settings-theme-project,.pj-stage').waitFor({state:'detached'});
  assert.equal(await page.locator('.skin-choice').count(),5);
  await page.locator('.theme-trigger').press('Enter');
  assert.equal(await page.locator('.theme-option').count(),5);
  assert.equal(await page.locator('.theme-menu').getByText(title,{exact:true}).count(),0);
  await page.keyboard.press('Escape');
  assert.ok(await page.evaluate(()=>window.projectTestAudio.every(a=>!a.src.includes('/bundle/music/project'))));
}
async function mobile(page) {
  const requests=[];
  page.on('request',request=>{
    if(/^\/(?:public\/assets\/project\/|bundle\/music\/project|src\/project\/)/.test(new URL(request.url()).pathname))requests.push(request.url());
  });
  await visit(page,'settings','arena','?theme=project');
  await unavailable(page);
  await page.goto(base+'/?theme=project#/archive');
  await ready(page,'','arena');
  assert.equal(await page.locator('.pj-stage').count(),0);
  assert.ok(await page.locator('.home-entry[href="#/heroes"]').count());
  assert.deepEqual(requests,[],'移动设备不应请求桌面主题素材');
}
async function switchAndPlay(page) {
  await visit(page,'settings','project','?theme=project');
  assert.equal(await saved(page),'minimal-dark','预览链接不应覆盖原始主题');
  assert.equal(await page.locator('.skin-choice[aria-pressed=true]').textContent(),title);
  await page.locator('#settings-volume').fill('29');
  assert.equal(await page.evaluate(()=>window.projectTestAudio[0].src),'','调节音量不能擅自开启音乐');
  await page.locator('.music-controls .music-toggle').click();
  await page.locator('.theme-trigger').click();
  assert.equal(await page.locator('.theme-option').count(),6);
  assert.equal(await page.locator('.theme-option[aria-pressed=true]').textContent(),title);
  await page.keyboard.press('Escape');
  await playing(page,'project.ogg');
  await selectSkin(page,'浅色');
  await ready(page,'settings','minimal-light');
  assert.equal(new URL(page.url()).searchParams.has('theme'),false);
  await playing(page,'minimal.mp3');
  await page.locator('#settings-theme-project').click();
  await ready(page,'settings');
  assert.equal(await saved(page),'project');
  await playing(page,'project.ogg');
  const mute=page.locator('.music-controls .music-toggle');
  await mute.click();
  assert.equal(await page.locator('.music-status').textContent(),'A 线 · 已暂停');
  await page.locator('#settings-motion').check();
  await page.locator('html[data-motion=reduced]').waitFor();
  await page.locator('.nav-link[href="#/training"]').click();
  await ready(page,'training');
  assert.deepEqual(await page.evaluate(()=>window.projectTestAudio.map(a=>[a.muted,a.volume,a.paused])),[[true,.29,true]]);
  await page.locator('.shell-tools button[aria-label="播放背景音乐"]').click();
  await playing(page,'project.ogg');
  await page.locator('.settings-link').click();
  await ready(page,'settings');
  assert.equal(await page.locator('.volume-number').textContent(),'29%');
  await page.reload();await ready(page,'settings');
  assert.equal(await page.locator('#settings-volume').inputValue(),'29');
  assert.ok(await page.locator('#settings-motion').isChecked());
  await page.locator('#settings-motion').uncheck();
  await page.locator('html[data-motion=full]').waitFor();
  await page.setViewportSize({width:899,height:768});
  await unavailable(page);
  await page.setViewportSize({width:900,height:768});
  await ready(page,'settings');
  assert.equal(await page.locator('#settings-theme-project').getAttribute('aria-pressed'),'true');
  await page.getByRole('button',{name:'管理员登录'}).click();
  const field=page.locator('dialog[open] input[name=password]');
  await field.fill('draft');
  await page.setViewportSize({width:880,height:780});
  await ready(page,'settings','arena');
  await page.locator('#settings-theme-project').waitFor({state:'detached'});
  assert.equal(await field.inputValue(),'draft','窗口变窄时保留未提交表单');
  await page.setViewportSize({width:1060,height:780});
  await ready(page,'settings');
  assert.equal(await field.inputValue(),'draft');
  await page.keyboard.press('Escape');
}
async function radarOnly(page) {
  await page.locator('.pj-radar .dt-ability .dt-diagram').waitFor();
  assert.ok(await page.locator('.pj-instrument .dt-key-grid').isVisible());
  assert.equal(await page.locator('.dt-ability .dt-dial-register path').count(),8);
  assert.equal(await page.locator('dialog.pj-stats:not([open])').count(),1);
  assert.equal(await page.locator('main :is(.section-mast,.pj-mast,.dt-cover,.dt-track,.dt-details,.dt-method,.dt-account,.dt-toolbar,.pj-stats,.pj-filter-panel):visible').count(),0,
    '源计划训练页默认只展示雷达和对比选项');
}
async function trainingState(page) {
  return page.locator('.dt-work').evaluate(root=>{
    const read=(selector,key='textContent')=>Array.from(root.querySelectorAll(selector),n=>n[key]);
    return {
      filters:read('.dt-toolbar select','value'),
      selected:read('.dt-ability .dt-key input:checked','value'),
      interval:read('.dt-ability .dt-history-fields input','value'),
      history:read('.dt-history-taken'),
      dial:read('.dt-ability .dt-dial-value'),
      sample:read('.dt-count'),
      table:read('.dt-table tbody td'),
      metric:read('.dt-track select','value'),
      average:read('.dt-metric-value'),
      trend:Array.from(root.querySelectorAll('.dt-line-point'),n=>n.getAttribute('aria-label')),
      rank:read('.dt-r-tabs [aria-selected=true]')
    };
  });
}
async function wallpaper(page) {
  await visit(page,'training');
  await radarOnly(page);
  const select=page.locator('.pj-wall-select');
  const album=page.locator('.pj-wall-album');
  const choices=album.locator('.pj-wall-item');
  const toggle=page.locator('.pj-wall-toggle');
  const open=async()=>{
    await select.click();
    await album.locator('.pj-wall-item[aria-pressed=true]:focus').waitFor();
  };
  await open();
  const list=await choices.evaluateAll(nodes=>Promise.all(nodes.map(async button=>{
    const thumb=button.querySelector('img');
    await thumb.decode();
    return {name:button.getAttribute('aria-label'),path:new URL(thumb.currentSrc).pathname};
  })));
  assert.deepEqual(list.map(item=>item.name),['阿卡丽','薇恩','艾希','莫德凯撒','烬','派克','卡特琳娜','卢锡安','蕾欧娜','劫','亚索','易']);
  assert.equal(new Set(list.map(item=>item.path)).size,list.length,'缩略图不应重复');
  for(const item of list){
    assert.ok(item.name);
    assert.match(item.path,/^\/public\/assets\/project\/thumbs\/[^/]+\.webp$/);
  }
  const current=async i=>{
    const {name,path}=list[i];
    const file=path.replace('/thumbs/','/');
    await page.waitForFunction(file=>{
      const img=document.querySelector('img.pj-wall-art');
      return img?.currentSrc && new URL(img.currentSrc).pathname===file;
    },file);
    const art=page.locator('img.pj-wall-art');
    await art.evaluate(img=>img.decode());
    assert.ok(await art.isVisible(),name+' 壁纸不可见');
    assert.equal(await page.locator('.pj-wall-current').textContent(),name);
    if(await choices.count())assert.equal(await album.locator('[aria-pressed=true]').getAttribute('aria-label'),name);
  };
  const last=list.length-1;
  await current(0);
  await choices.last().click();
  await album.waitFor({state:'hidden'});
  await current(last);
  assert.ok(await select.evaluate(n=>n===document.activeElement),'选图后键盘焦点应返回壁纸按钮');
  for(let i=0;i<list.length;i++){
    await page.locator('.pj-wall-next').click();
    await current(i);
  }
  await page.locator('.pj-wall-prev').click();
  await current(last-1);
  await page.locator('.pj-wall-next').click();
  await current(last);

  // Use an exposed area of the actual wallpaper, outside the radar and popover.
  await page.locator('.pj-filter-trigger').click();
  await page.locator('.pj-filter-trigger[aria-expanded=true]').waitFor();
  await page.locator('.pj-filter-panel:popover-open').waitFor();
  const point=await page.evaluate(()=>{
    for(const y of [.5,.3,.7])for(const x of [.75,.25,.5,.9,.1]){
      const p=[Math.round(innerWidth*x),Math.round(innerHeight*y)];
      if(document.elementFromPoint(...p)?.closest('.pj-wall-hit'))return p;
    }
  });
  assert.ok(point,'筛选弹层外应留有可点击的壁纸区域');
  await page.mouse.click(...point);
  await page.locator('.pj-filter-panel').waitFor({state:'hidden'});
  assert.equal(await page.locator('.pj-clean').count(),0,'点击空白关闭筛选时不应误入纯画模式');
  await radarOnly(page);

  const mode=async clean=>{
    await page.waitForFunction(clean=>{
      const visible=selector=>document.querySelector(selector)?.checkVisibility({opacityProperty:true,visibilityProperty:true});
      return document.querySelector('.pj-wall').classList.contains('pj-clean')===clean &&
        visible('.pj-wall-art') && ['#header .brand','.pj-wall-dock','.dt-ability'].every(s=>visible(s)===!clean);
    },clean);
    assert.equal(await toggle.getAttribute('aria-pressed'),String(clean));
  };
  await page.mouse.click(...point);
  await mode(true);
  await page.keyboard.press('ArrowRight');
  await current(0);
  await page.keyboard.press('ArrowLeft');
  await current(last);
  await page.keyboard.press('Escape');
  await mode(false);
  assert.ok(await toggle.evaluate(n=>n===document.activeElement),'退出纯画后应恢复键盘焦点');
  await toggle.click();
  await mode(true);
  await page.mouse.click(...point);
  await mode(false);
  await radarOnly(page);
  await page.reload();
  await ready(page,'training');
  await radarOnly(page);
  await current(last);
  await open();
  await current(last);
  await page.keyboard.press('Escape');
  await album.waitFor({state:'hidden'});
  await current(last);
  await page.evaluate(()=>localStorage.setItem('unfinished.project.wallpaper','removed-art'));
  await page.reload();
  await ready(page,'training');
  await current(0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('unfinished.project.wallpaper')),null);
  for(const [width,height] of [[900,600],[1366,640],[1536,768]]) {
    await page.setViewportSize({width,height});
    await page.evaluate(()=>window.scrollTo(0,0));
    await page.waitForFunction(()=>{
      const card=document.querySelector('.pj-instrument').getBoundingClientRect();
      const dock=document.querySelector('.pj-wall-dock').getBoundingClientRect();
      return card.top>=document.querySelector('#header').getBoundingClientRect().bottom &&
        card.bottom<=dock.top && dock.bottom<=innerHeight;
    });
  }
}

async function business(page) {
  await visit(page,'training');
  await radarOnly(page);
  await page.locator('.pj-filter-trigger').click();
  const panel=page.locator('.pj-filter-panel');
  await panel.locator('.dt-toolbar').waitFor();
  assert.equal(await panel.locator('select').count(),3);
  const initialCount=await panel.locator('.dt-count').textContent();
  await panel.getByLabel('统计范围').selectOption('20');
  await panel.locator('.dt-count',{hasText:'20 场'}).waitFor();
  await page.locator('.pj-filter-trigger[title*="20 场对局"]').waitFor();
  assert.notEqual(await panel.locator('.dt-count').textContent(),initialCount,'筛选后应按新范围计算样本');
  await page.keyboard.press('Escape');
  await panel.waitFor({state:'hidden'});
  await page.locator('.dt-diagram').click();
  await page.locator('.dt-focus[open]').waitFor();
  await page.locator('.dt-focus [data-series=history] input').check();
  await page.locator('.dt-focus .dt-history-fields input').first().fill('2');
  await page.locator('.dt-focus .dt-history-fields input').last().fill('7');
  await page.locator('.dt-focus .dt-apply').click();
  await page.locator('.dt-focus .dt-history-taken',{hasText:'第 2～7 场'}).waitFor();
  await page.keyboard.press('Escape');
  await page.locator('.dt-ability .dt-history-control').waitFor();
  await page.locator('.pj-stats-trigger').click();
  const stats=page.locator('dialog.pj-stats');
  await stats.waitFor();
  for(const section of ['.dt-cover','.dt-track','.dt-details','.dt-method','.dt-account']){
    assert.ok(await stats.locator(section).isVisible(),section+' 统计内容不可见');
  }
  assert.equal(await stats.getByLabel('统计范围').inputValue(),'20');
  await page.locator('.dt-table tbody th button').nth(1).click();
  assert.match(await page.locator('.dt-metric-name').textContent(),/伤害/);
  await page.mouse.move(1,1);
  for(const selector of ['.dt-line-point','.dt-r-point']){
    await page.locator(selector+'[aria-pressed=true]').press('Home');
    assert.equal(await page.locator(selector).first().getAttribute('aria-pressed'),'true');
  }
  await page.locator('.dt-r-tabs button').nth(1).click();
  await page.locator('.pf-lp-bar').first().click();
  await page.keyboard.press('Escape');
  await stats.waitFor({state:'hidden'});
  await panel.locator('.dt-toolbar').waitFor({state:'attached'});
  const before=await trainingState(page);
  assert.deepEqual(before.filters,['20','all','all']);
  assert.ok(before.selected.includes('history'));
  assert.deepEqual(before.interval,['2','7']);
  assert.match(before.history[0],/第 2～7 场，共 6 场/);
  assert.equal(before.dial.length,8);
  assert.ok(before.trend.length>0 && before.trend.every(Boolean));
  await selectSkin(page,'深色');
  await ready(page,'training','minimal-dark');
  assert.equal(await stats.count(),0);
  assert.ok(await page.locator('.dt-cover').isVisible());
  assert.ok(await page.locator('.dt-track').isVisible());
  assert.deepEqual(await trainingState(page),before,'切换极简深色后应保留训练选择、区间与统计数据');
  await selectSkin(page,title);
  await ready(page,'training');
  await radarOnly(page);
  assert.deepEqual(await trainingState(page),before,'返回源计划后应保留训练选择、区间与统计数据');
  await page.locator('.pj-stats-trigger').click();
  await stats.locator('.dt-toolbar').waitFor();
  assert.deepEqual(await trainingState(page),before,'重新打开统计详情时数据应保持一致');
  await stats.locator('.pj-stats-close').click();
  await stats.waitFor({state:'hidden'});
  await page.locator('.nav-link[href="#/matches"]').click();
  await ready(page,'matches');
  assert.equal(await page.locator('.pf-cycle-slots li').count(),3);
  await page.locator('.pf-pagination').getByText('下一页').click();
  await page.locator('.pf-pagination [aria-current=page]',{hasText:'2'}).waitFor();
  await page.locator('.pf-tabs').getByText('待复盘',{exact:true}).click();
  await page.locator('.pf-tabs [aria-pressed=true]',{hasText:'待复盘'}).waitFor();
  assert.equal(await page.locator('.pf-history-row[data-reviewed=false]').count(),8);
  await page.locator('.pf-tabs').getByText('已复盘',{exact:true}).click();
  await page.locator('.pf-tabs [aria-pressed=true]',{hasText:'已复盘'}).waitFor();
  assert.equal(await page.locator('.pf-history-row[data-reviewed=true]').count(),2);
  const row=page.locator('.pf-history-row').first();
  const match=(await row.getAttribute('href')).slice(2);
  await row.click();
  await ready(page,match);
  assert.equal(await page.locator('.pf-lane-pair').count(),5);
  for(const group of ['.pf-gear','.pf-perks']){
    const asset=page.locator(group+' [data-asset-preview]').first();
    await asset.hover();
    await page.locator('.lib-asset-preview:popover-open').waitFor();
    await page.keyboard.press('Escape');
    await asset.press('ArrowRight');
    await page.locator('.lib-asset-preview:popover-open').waitFor();
    await page.keyboard.press('Escape');
  }
  await page.locator('.pf-review-toggle').click();
  const link=page.locator('.pf-review-link').first();
  const article=(await link.getAttribute('href')).slice(2);
  await link.click();
  await ready(page,article);
  await page.locator('.lib-read-title').waitFor();
  await page.locator('.lib-back').click();
  await ready(page,'reviews');
  await page.locator('.lib-tab[href="#/reviews/insights"]').click();
  await ready(page,'reviews/insights');
  const insight=page.locator('.lib-article-link').first();
  if(await insight.count()) {
    const path=(await insight.getAttribute('href')).slice(2);
    await insight.click();
    await ready(page,path);
    await page.locator('.lib-reading .lib-back').click();
    await ready(page,'reviews/insights');
  } else {
    assert.equal(await page.locator('.lib-empty h3').textContent(),'暂无游戏理解文章');
    assert.equal(await page.locator('.lib-list-label .lib-count').textContent(),'0 篇');
  }
  await page.locator('.nav-link[href="#/matches"]').click();
  await ready(page,'matches');
  assert.equal(await page.locator('.pf-tabs [aria-pressed=true]').textContent(),'已复盘');
}

async function slowArtwork(page) {
  const art=['clash','twilight','akali','thumbs/yi'];
  const gates=new Map(art.map(id=>[id,Promise.withResolvers()]));
  await page.route('**/public/assets/project/**',async route=>{
    const id=new URL(route.request().url()).pathname.split('/project/')[1].replace(/\.webp$/,'');
    const gate=gates.get(id);
    if(gate)await gate.promise;
    await route.continue();
  });
  try {
    await page.goto(base+'/#/',{waitUntil:'domcontentloaded'});
    await ready(page,'');
    const welcome=page.locator('.pj-welcome');
    await welcome.press('Enter');
    await page.locator('.pj-welcome[aria-busy]').waitFor();
    assert.ok(await page.locator('.pj-overdrive').isVisible());
    assert.equal(await page.locator('.pj-choices').isVisible(),false);
    await page.keyboard.press('Escape');
    assert.equal(await welcome.getAttribute('aria-busy'),null);
    await welcome.click();
    gates.get('clash').resolve();
    await page.locator('.pj-skyline[data-open=true]').waitFor();
    assert.ok(await page.locator('.pj-clash').evaluate(img=>img.naturalWidth>0));
    await page.locator('.pj-archive .pj-link').click();
    await page.locator('main[aria-busy] .pj-clash').waitFor();
    assert.equal(await page.locator('.pj-vault').count(),0);
    gates.get('twilight').resolve();
    await ready(page,'archive');
    assert.ok(await page.locator('.pj-twilight').evaluate(img=>img.naturalWidth>0));
    const firstWall=page.waitForRequest('**/project/akali.webp');
    await page.evaluate(()=>{location.hash='#/training';});
    await firstWall;
    assert.equal(await page.locator('.pj-instrument').count(),0);
    gates.get('akali').resolve();
    await ready(page,'training');
    assert.ok(await page.locator('.pj-wall-art').evaluate(img=>img.naturalWidth>0));
    const open=page.locator('.pj-wall-select'),sheet=page.locator('.pj-wall-album');
    await open.click();
    await page.locator('.pj-wall-album[aria-busy]:popover-open').waitFor();
    assert.equal(await sheet.locator('.pj-wall-item:visible').count(),0);
    await page.keyboard.press('Escape');
    await sheet.waitFor({state:'hidden'});
    gates.get('thumbs/yi').resolve();
    await page.locator('.pj-wall-album:not([aria-busy])').waitFor({state:'attached'});
    assert.equal(await sheet.isVisible(),false,'关闭后不得自行重新展开');
    await open.click();
    await sheet.locator('.pj-wall-item[aria-pressed=true]:focus').waitFor();
    assert.equal(await sheet.locator('.pj-wall-item:visible img').evaluateAll(images=>images.filter(i=>i.naturalWidth>0).length),12);
  } finally {
    for(const gate of gates.values())gate.resolve();
  }
}

async function portal(page) {
  const stage=page.locator('.pj-stage');
  const box=async (name)=>{
    await page.locator('img.pj-'+name).evaluate(img=>img.decode());
    assert.ok(await page.locator('img.pj-'+name).isVisible(),name+' 背景图不可见');
    assert.ok(await stage.evaluate(n=>n.clientHeight===innerHeight && n.clientWidth===innerWidth &&
      document.documentElement.scrollHeight<=innerHeight+1),'封面应覆盖整个视口');
  };
  const reveal=async open=>{
    await page.locator('.pj-skyline[data-open="'+open+'"]').waitFor();
    assert.equal(await page.locator('.pj-choices').evaluate(n=>n.inert),!open);
    assert.equal(await page.locator('.pj-welcome').evaluate(n=>n.inert),open);
    await box(open?'clash':'overdrive');
  };
  const hit=async (x,y,id)=>{
    const {width,height}=page.viewportSize();
    const point=[Math.round(x*width),Math.round(y*height)];
    assert.equal(await page.evaluate(([x,y])=>document.elementFromPoint(x,y)?.closest('a')?.hash,point),
      '#/'+id,id+' 入口没有覆盖 '+point);
    await page.mouse.click(...point);
    await ready(page,id);
  };
  await visit(page,'');
  await reveal(false);
  assert.equal(await page.locator('.pj-logotype').getAttribute('alt'),title);
  assert.equal(await page.locator('.pj-message').textContent(),'意识已上传，战斗开始');
  assert.equal(await page.locator('.pj-stage').getByRole('link').count(),0);
  await page.locator('.pj-welcome').press('Enter');
  await reveal(true);
  assert.ok(await page.locator('.pj-training:focus').count());
  await page.keyboard.press('ArrowRight');
  assert.ok(await page.locator('.pj-archive:focus').count());
  await page.locator('.theme-trigger').click();
  await page.keyboard.press('Escape');
  await reveal(true);
  await page.keyboard.press('Escape');
  await reveal(false);
  await page.locator('.pj-welcome').click();
  await reveal(true);
  assert.deepEqual(await stage.locator('.pj-label').allTextContents(),['训练首页','战斗档案']);
  await hit(.25,.25,'training');
  await radarOnly(page);
  const active=page.locator('.section-nav .nav-link[aria-current="page"]');
  const other=page.locator('.section-nav .nav-link:not([aria-current])').first();
  await other.hover();
  const elevation=await active.evaluate(link=>{
    const text=document.createRange();
    text.selectNodeContents(link);
    const line=getComputedStyle(link,'::before');
    return link.getBoundingClientRect().bottom-parseFloat(line.bottom)-parseFloat(line.height)-text.getBoundingClientRect().bottom;
  });
  assert.ok(elevation>=4,'八维页的选中标志距离文字不足 4px');
  assert.equal(await other.evaluate(link=>new DOMMatrix(getComputedStyle(link,'::before').transform).a),0,'悬停不能出现第二条选中线');
  await page.mouse.move(0,0);
  await page.locator('#header .brand').click();
  await ready(page,'');
  await reveal(true);
  await hit(.75,.75,'archive');
  await box('twilight');
  assert.deepEqual(await stage.locator('.pj-label').allTextContents(),['排位记录','复盘中心']);
  await page.keyboard.press('Escape');
  await ready(page,'');await reveal(true);
  await hit(.75,.75,'archive');
  await hit(.2,.6,'matches');
  await page.locator('.pf-history').waitFor();
  await page.locator('.pj-crumb').click();
  await ready(page,'archive');
  await hit(.8,.6,'reviews');
  await page.locator('.lib-review-index').waitFor();
  await page.goBack();
  await ready(page,'archive');
  await page.locator('.pj-back').click();
  await ready(page,'');await reveal(true);
  await page.reload();
  await ready(page,'');await reveal(false);
}

async function signalTransition(page) {
  await visit(page,'');
  await page.locator('.pj-clash').evaluate(img=>img.decode());
  await page.locator('.pj-welcome').click();
  const overlay=page.locator('.pj-signal');
  await page.waitForFunction(()=>Number(document.querySelector('.pj-signal')?.dataset.frame)>0);
  assert.deepEqual(await overlay.evaluate(n=>[
    getComputedStyle(n).pointerEvents,n.getAttribute('aria-hidden'),
    n.getContext('2d').getImageData(0,0,n.width,n.height).data.some((x,i)=>i%4===3&&x>100)
  ]),['none','true',true]);
  await overlay.waitFor({state:'detached'});
  await page.locator('.pj-training .pj-plate').click();
  await ready(page,'training');
  await page.locator('.pj-wall-art').evaluate(n=>n.decode());
  await page.locator('.pj-wall-next').click();
  await page.locator('.pj-wall[data-art=vayne] .pj-signal').waitFor();
  await page.emulateMedia({reducedMotion:'reduce'});
  await overlay.waitFor({state:'detached'});
  await page.locator('.pj-wall-prev').click();
  await page.locator('.pj-wall[data-art=akali]').waitFor();
  assert.equal(await overlay.count(),0);
}

// Count paints in a real browser, independently of a specific refresh rate.
// No frame should be submitted for an obscured or detached illustration.
async function sceneLifecycle(page) {
  await page.addInitScript(()=>{
    const proto=CanvasRenderingContext2D.prototype;
    const clear=proto.clearRect;
    window.pjPaint={wall:0,city:0,detached:0};
    proto.clearRect=function(...args){
      const {canvas}=this;
      const key=canvas.matches('.pj-optics')?'wall':canvas.matches('.pj-city')?'city':null;
      if(key){
        window.pjPaint[key]++;
        if(!canvas.isConnected)window.pjPaint.detached++;
      }
      return clear.apply(this,args);
    };
  });
  const sample=key=>page.evaluate(key=>window.pjPaint[key],key);
  async function plays(key){
    const n=await sample(key);
    await page.waitForFunction(({n,key})=>window.pjPaint[key]>n+2,{n,key});
  }
  async function paused(key){
    await page.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done()))));
    const n=await sample(key);
    await page.waitForTimeout(200);
    assert.equal(await sample(key),n,key+' 遮挡或关闭动效后仍在刷新');
  }
  await visit(page,'training');
  await plays('wall');
  const album=page.locator('.pj-wall-album');
  await page.locator('.pj-wall-select').click();
  await album.waitFor();
  await paused('wall');
  await album.locator('[title="艾希"]').click();
  await page.locator('.pj-wall[data-art=ashe]').waitFor();
  await page.mouse.move(736,375);
  await plays('wall');
  for(const [trigger,dialog] of [['.pj-stats-trigger','.pj-stats'],['.dt-ability button.dt-diagram','.dt-focus']]){
    await page.locator(trigger).click();
    await page.locator(dialog+'[open]').waitFor();
    await paused('wall');
    await page.keyboard.press('Escape');
    await plays('wall');
  }
  await page.locator('.pj-wall-select').click();
  await album.locator('[title="亚索"]').click();
  await page.locator('.pj-wall[data-art=yasuo] img.pj-wind').waitFor();
  await plays('wall');
  await page.emulateMedia({reducedMotion:'reduce'});
  await page.locator('.pj-wind').waitFor({state:'detached'});
  await paused('wall');
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.locator('.pj-wind').waitFor();
  await plays('wall');
  await page.locator('.nav-link[href="#/matches"]').click();
  await ready(page,'matches');
  await paused('wall');await plays('city');
  await page.evaluate(()=>scrollTo(0,document.documentElement.scrollHeight));
  await page.waitForFunction(()=>document.querySelector('.pj-mast').getBoundingClientRect().bottom<=0);
  await paused('city');
  await page.evaluate(()=>scrollTo(0,0));
  await plays('city');
  const orphaned=await sample('detached');
  await page.locator('.settings-link').click();
  await ready(page,'settings');await paused('city');
  assert.equal(await sample('detached'),orphaned,'离开页面后仍绘制已移除的画布');
}

async function readingIndex(page) {
  await visit(page,'reviews');
  const article=page.locator('.lib-article-link:has(.lib-relation-count)').first();
  const route=(await article.getAttribute('href')).slice(2);
  await article.click();
  await ready(page,route);
  const rail=page.getByRole('navigation',{name:'文章目录'});
  await rail.waitFor();
  const labels=await page.locator('.lib-reading :is(.lib-prose h2,.lib-prose h3,.lib-related summary)').allTextContents();
  assert.deepEqual(await rail.locator('.pj-index-entry>span:last-child').allTextContents(),labels);
  await rail.locator('.pj-index-entry').first().click();
  assert.ok(await page.locator('.lib-prose :is(h2,h3):focus').count());
  await rail.locator('.pj-index-entry').last().press('Enter');
  await page.locator('.lib-related[open] .lib-related-match').first().waitFor();
  assert.ok(await page.locator('.lib-related summary:focus').count());
  assert.equal(new URL(page.url()).hash,'#/'+route);
  await rail.locator('.pj-index-title').click();
  assert.ok(await page.locator('.lib-read-title:focus').count());
  await page.setViewportSize({width:900,height:720});
  assert.ok(await page.locator('.pj-contents').isHidden());
  assert.ok(await page.locator('.lib-related[open]').isVisible());
  await page.locator('.lib-back').click();
  await ready(page,'reviews');
  assert.equal(await page.locator('.pj-contents').count(),0);
}

async function routes(page) {
  await visit(page,'heroes','minimal-dark');
  await page.locator('.lib-hero-pool').waitFor();
  await selectSkin(page,title);
  await ready(page,'');
  await page.locator('.pj-welcome').waitFor();
  for(const path of ['heroes','hero/Sylas','hero/Sylas/build']){
    await page.goto(base+'/#/'+path);
    await page.waitForURL(base+'/#/');
    await ready(page,'');
  }
  await visit(page,'archive');
  await selectSkin(page,'深色');
  await ready(page,'','minimal-dark');
  assert.ok(await page.locator('.home-entry[href="#/heroes"]').isVisible());
}

try {
  await run('手机竖屏不启用桌面主题',{width:390,height:844,isMobile:true,hasTouch:true},mobile);
  await run('手机横屏不启用桌面主题',{width:932,height:430,isMobile:true,hasTouch:true},mobile);
  await run('大屏手机即使接入鼠标也不启用桌面主题',{width:1280,height:680,userAgent:'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/146 Mobile Safari/537.36'},mobile);
  await run('主题预览、换肤、音乐、动态效果、窗口缩放及未提交表单',
    {theme:'minimal-dark',reducedMotion:'no-preference'},switchAndPlay);
  await run('统一加载、首页离线缓存和 OGG 分段播放',{},offlineMusic);
  await run('MP3 兼容播放',{fallback:true},async page=>{
    await visit(page,'settings');
    await page.locator('.shell-tools .music-toggle').click();
    await playing(page,'project.mp3');
  });
  await run('训练壁纸缩略图、轮换、纯画、键盘、刷新记忆和筛选防误触',{},wallpaper);
  await run('雷达筛选、统计弹窗、换肤数据一致性、战绩详情、装备符文和复盘文章',{width:900},business);
  await run('故障转场显示、回收与减少动态',{reducedMotion:'no-preference'},signalTransition);
  await run('壁纸、风机、图集、弹窗与栏目横幅的开关和绘制回收',{reducedMotion:'no-preference'},sceneLifecycle);
  await run('复盘目录、键盘跳转、关联对局和窄屏阅读',{},readingIndex);
  await run('英雄研究与战斗档案按主题隔离',{theme:'minimal-dark'},routes);
  await run('慢网下封面、双入口、战斗档案、训练和壁纸选择完整呈现',{serviceWorkers:'block'},slowArtwork);
  for(const [width,height] of [[900,720],[1366,768],[1920,1080],[2560,1080]]){
    await run('首页与战斗档案的分区点击、键盘操作及返回 '+width+'×'+height,
      {width,height,reducedMotion:width===1366?'no-preference':'reduce'},portal);
  }
} finally {await browser.close();}
