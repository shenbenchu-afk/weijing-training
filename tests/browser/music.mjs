// Real media elements and a local site. No credentials or live writes.
import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {chromium} from 'playwright';

const base = process.env.PREVIEW_URL || '';
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const executablePath=[process.env.CHROME_PATH,process.env.CHROME_BIN,'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find(p=>p && existsSync(p));
const browser=await chromium.launch({executablePath});
const bank={
  arena:['arena','arenaAltVorbis',.6383], dream:['dream','dreamAlt',.7079],
  star:['star','starAlt',1], project:['projectVorbis','projectAlt',.8414],
  'minimal-light':['minimal','minimalLightAlt',.6237], 'minimal-dark':['minimal','minimalDarkAlt',.507]
};
const storage='unfinished.v4.music';
const read=p=>p.evaluate(k=>JSON.parse(localStorage.getItem(k)),storage);
const ready=(p,t)=>p.waitForFunction(theme=>!window.wjBoot?.active && document.documentElement.dataset.theme===theme &&
  document.querySelector('#main')?.dataset.path==='/settings' && !document.querySelector('main[aria-busy]') &&
  document.querySelector('.music-controls'),t);
const button=(p,line)=>p.locator('.music-choice[data-line='+line+']');
const cycle=p=>p.locator('#header .music-switch');
const toggle=p=>p.locator('#header .music-toggle');
const pick=async(p,theme)=>{
  await p.locator('#settings-theme-'+theme).click();
  await ready(p,theme);
};
async function playing(p,theme,line,volume=37,fallback=false) {
  const [a,b,gain]=bank[theme];
  const name=(line==='A'?a:b).replace(fallback?/Vorbis$/:/^$/,'');
  await p.waitForFunction(name=>{
    const [player]=window.testPlayers;
    return player.currentSrc && new URL(player.currentSrc).pathname.startsWith('/bundle/music/'+name+'-') &&
      !player.loop && !player.paused && !player.muted && player.duration>100 && player.currentTime>0 && !player.error;
  },name);
  assert.equal(await cycle(p).getAttribute('data-line'),line);
  assert.equal(await button(p,line).getAttribute('aria-pressed'),'true');
  const player=await p.evaluate(()=>({count:testPlayers.length,v:testPlayers[0].volume,own:new URL(testPlayers[0].currentSrc).origin===location.origin}));
  assert.equal(player.count,1);
  assert.ok(player.own && Math.abs(player.v-volume/100*(line==='A'?1:gain))<.00001);
}
async function end(p){
  const count=await p.evaluate(()=>{
    const a=testPlayers[0];
    a.currentTime=a.duration-.17;
    return window.testEndCount;
  });
  await p.waitForFunction(n=>window.testEndCount>n,count);
}
async function run(label,options,test){
  const p=await browser.newPage({locale:'zh-CN',viewport:{width:1090,height:830},reducedMotion:'reduce',serviceWorkers:'block',...options});
  const errors=[],tracks=[];
  p.setDefaultTimeout(13000);
  p.on('pageerror',e=>errors.push(e.message));
  p.on('request',r=>{if(new URL(r.url()).pathname.startsWith('/bundle/music/'))tracks.push(new URL(r.url()).pathname);});
  await p.addInitScript(()=>{
    const NativeAudio=window.Audio;
    window.testPlayers=[];window.testEndCount=0;
    window.Audio=function(...args){
      const player=new NativeAudio(...args);
      player.addEventListener('ended',()=>window.testEndCount++);
      window.testPlayers.push(player);
      return player;
    };
    window.Audio.prototype=NativeAudio.prototype;
  });
  try{
    await p.goto(base+'/#/settings');
    await ready(p,'arena');
    await test(p,tracks);
    assert.deepEqual(errors,[]);
    console.log('音乐通过 · '+label);
  }catch(error){
    console.error(label,p.url(),await p.locator('.music-status').textContent({timeout:800}).catch(()=>''),tracks.slice(-3),errors);
    throw error;
  }finally{await p.close();}
}

try{
  await run('默认关闭、六主题双线、音量、长按暂停、刷新及重置',{},async(p,tracks)=>{
    await p.locator('#settings-volume').fill('37');
    for(const theme of Object.keys(bank))await pick(p,theme);
    await pick(p,'arena');
    assert.deepEqual(tracks,[]);
    assert.equal(await p.evaluate(()=>testPlayers[0].src),'');
    await toggle(p).click();
    for(const theme of Object.keys(bank)){
      await pick(p,theme);
      await playing(p,theme,'A');
      await cycle(p).click();
      await playing(p,theme,'B');
      assert.equal((await read(p)).lines[theme],'B');
    }
    await pick(p,'project');
    await playing(p,'project','B');
    await cycle(p).click({delay:650});
    assert.equal((await read(p)).enabled,false);
    assert.equal(await cycle(p).getAttribute('data-line'),'B');
    assert.equal(await p.evaluate(()=>testPlayers[0].paused),true);
    const before=tracks.length;
    await p.reload();await ready(p,'project');
    await p.locator('.music-track h2').click();
    assert.equal(await cycle(p).getAttribute('data-line'),'B');
    assert.equal(await p.locator('#settings-volume').inputValue(),'37');
    assert.equal(await p.evaluate(()=>testPlayers[0].src),'');
    assert.equal(tracks.length,before);
    await p.locator('.music-controls .music-toggle').click();
    await playing(p,'project','B');
    await button(p,'B').click();
    assert.equal(await p.evaluate(()=>testPlayers[0].paused),true);
    await button(p,'B').click();
    await playing(p,'project','B');
    await p.locator('.music-reset').click();
    await playing(p,'project','A');
    assert.deepEqual(await read(p),{enabled:true,volume:37,lines:{}});
    assert.doesNotMatch(await p.locator('.music-controls').evaluate(n=>n.outerHTML),/Awaken|爱的魔法|ENEMY|宿敌|Sacrifice|Crown|Stay at Your House|PROJECT Yi/i);
  });
  await run('自然播完双向轮换，跳转不中断，手动选线优先',{},async p=>{
    await p.locator('#settings-volume').fill('37');
    await button(p,'B').click();
    await playing(p,'arena','B');
    await end(p);await playing(p,'arena','A');
    assert.equal((await read(p)).lines.arena,'B');
    await end(p);await playing(p,'arena','B');
    await end(p);await playing(p,'arena','A');
    await p.locator('.brand').click();
    await p.locator('.home-entry').first().waitFor();
    await p.locator('.settings-link').click();await ready(p,'arena');
    await playing(p,'arena','A');
    assert.equal((await read(p)).lines.arena,'B');
    await p.reload();await ready(p,'arena');
    assert.equal(await cycle(p).getAttribute('data-line'),'B');
    // A new page can require a fresh gesture. The music panel handles its
    // own buttons, so exercise gesture recovery outside those controls.
    await p.locator('.appearance-content .pref-title h2').click();
    await playing(p,'arena','B');
    await pick(p,'minimal-dark');await playing(p,'minimal-dark','A');
    await button(p,'B').click();await playing(p,'minimal-dark','B');
    await pick(p,'minimal-light');await playing(p,'minimal-light','A');
    await pick(p,'minimal-dark');await playing(p,'minimal-dark','B');
    await button(p,'A').click();await playing(p,'minimal-dark','A');
    await end(p);await playing(p,'minimal-dark','B');
    assert.deepEqual((await read(p)).lines,{arena:'B'});
    await p.locator('.music-reset').click();await playing(p,'minimal-dark','A');
  });
  await run('OGG 失败回退、单曲失败后重试和快速切换',{},async p=>{
    await p.locator('#settings-volume').fill('37');
    await p.route('**/bundle/music/arenaAltVorbis-*.ogg',r=>r.abort());
    await cycle(p).click();
    await playing(p,'arena','B',37,true);
    await pick(p,'dream');await playing(p,'dream','A');
    let failed=0;
    const broken='**/bundle/music/dreamAlt-*.mp3';
    await p.route(broken,r=>{failed++;return r.abort();});
    await cycle(p).click();
    await p.getByText('B 线 · 点击重试',{exact:true}).waitFor();
    assert.equal(failed,1);
    assert.equal(await p.locator('.missing-state').count(),0);
    await p.unroute(broken);
    await toggle(p).click();await playing(p,'dream','B');
    await cycle(p).evaluate(b=>{for(let i=0;i<9;i++)b.click();});
    await playing(p,'dream','A');
    await p.locator('#settings-volume').fill('0');
    await p.reload();await ready(p,'dream');
    assert.equal(await p.locator('#settings-volume').inputValue(),'0');
  });
  await run('触屏切线与暂停，桌面主题不外露',{viewport:{width:375,height:812},isMobile:true,hasTouch:true},async(p,tracks)=>{
    assert.equal(await p.locator('.skin-choice').count(),5);
    await cycle(p).tap();await playing(p,'arena','B',50);
    await toggle(p).tap();
    await p.locator('#settings-theme-star').tap();await ready(p,'star');
    assert.equal(await cycle(p).getAttribute('data-line'),'A');
    await cycle(p).tap();await playing(p,'star','B',50);
    await toggle(p).tap();
    await p.locator('.music-reset').tap();
    assert.deepEqual(await read(p),{enabled:false,volume:50,lines:{}});
    assert.equal(await p.evaluate(()=>testPlayers[0].paused),true);
    assert.ok(!tracks.some(path=>path.includes('project')));
  });
}finally{await browser.close();}
