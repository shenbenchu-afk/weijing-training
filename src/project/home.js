import {el, icon, link} from '../ui.js';
import {arrow, mouse} from './marks.js';
import {attachAtmosphere} from './light.js';
import {prepareScene,transmit} from './signal.js';

const names = {training:'训练首页', archive:'战斗档案', matches:'排位记录', reviews:'复盘中心'};
const art = '/public/assets/project/';

function entrance(id) {
  const tip = el('span','pj-tip');
  tip.innerHTML = arrow;
  const label = el('span','pj-label',names[id]);
  const plate = el('span','pj-plate',label,tip);
  const entry = link('pj-zone pj-' + id,'#/'+id,el('span','pj-link',plate));
  entry.setAttribute('aria-label',names[id]);
  return entry;
}

// The screen can crop the painting on either axis. Project the blade edges
// from artwork coordinates into the two complementary hit polygons.
function fitSplit(stage,scene,signal) {
  function update() {
    const frame=stage.getBoundingClientRect();
    const rect=scene.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const sx=rect.width/1672, sy=rect.height/941;
    const x=rect.left-frame.left + 868*sx;
    const y=rect.top-frame.top + 444*sy;
    const left=y + (x/sx)*(497/868)*sy;
    const right=y - ((frame.width-x)/sx)*(444/804)*sy;
    stage.style.setProperty('--split',`0 ${left}px,${x}px ${y}px,100% ${right}px`);
  }
  const observer=new ResizeObserver(update);
  observer.observe(stage);
  observer.observe(scene);
  signal.addEventListener('abort',()=>observer.disconnect(),{once:true});
  return update;
}

function cover(stage, state, signal) {
  const title = el('img','pj-logotype');
  title.alt = '源计划 · A-01';
  title.src = '/src/project/logotype.svg';
  title.draggable = false;
  const message = el('span','pj-message','意识已上传，战斗开始');
  const click = el('span','pj-click');
  click.innerHTML = mouse;
  const welcome = el('button','pj-welcome',el('span','pj-lockup',title,el('span','pj-prompt',click,message)));
  welcome.type = 'button';
  welcome.setAttribute('aria-label','意识已上传，战斗开始。展开功能入口');
  const menu = el('nav','pj-choices',entrance('training'),entrance('archive'));
  menu.setAttribute('aria-label','源计划 · A-01');
  stage.append(welcome,menu);
  const scene=stage.querySelector('.pj-scene');
  const cover=scene.querySelector('.pj-overdrive'),duel=scene.querySelector('.pj-clash');
  const fit=fitSplit(stage,scene,signal);
  let request=0;

  function reveal(open) {
    ++request;
    welcome.removeAttribute('aria-busy');
    state.revealed = open;
    stage.dataset.open = String(open);
    stage.classList.toggle('pj-cutting',open && stage.isConnected);
    if (stage.isConnected) {
      if (open) fit();
      transmit(scene,open?duel:cover,open?cover:duel,open?1:.75);
    }
    if (open && navigator.onLine && !navigator.connection?.saveData && !stage.dataset.hinted) {
      stage.dataset.hinted='true';
      painting('twilight',false);
    }
    welcome.inert = open;
    menu.inert = !open;
    welcome.setAttribute('aria-hidden',String(open));
    menu.setAttribute('aria-hidden',String(!open));
  }
  reveal(state.revealed);
  // Synchronize the initial transmission hiccup with the logotype.
  welcome.querySelector('.pj-lockup').addEventListener('animationstart',event=>{
    if (event.animationName!=='pj-glitch' || state.revealed) return;
    transmit(scene,cover,null,.53);
  },{signal});
  welcome.addEventListener('click',async event=>{
    if (welcome.hasAttribute('aria-busy')) return;
    const ticket=++request;
    welcome.setAttribute('aria-busy','true');
    duel.fetchPriority='high';
    await prepareScene(duel);
    if (signal.aborted || ticket!==request) return;
    reveal(true);
    if (event.detail===0) menu.querySelector('a').focus({preventScroll:true});
  },{signal});
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && (state.revealed || welcome.hasAttribute('aria-busy')) && !document.querySelector('.header-popover')) {
      reveal(false);
      welcome.focus({preventScroll:true});
    }
  },{signal});
  document.querySelector('#header .brand')?.addEventListener('click',event=>{
    if (event.button || event.ctrlKey || event.metaKey || event.altKey || event.shiftKey) return;
    event.preventDefault();
    reveal(false);
  },{signal});
}

function archive(stage, state, signal) {
  state.revealed = true;
  const back = link('pj-back','#/',icon('back',22),el('span','','战斗档案'));
  back.setAttribute('aria-label','返回源计划首页');
  const menu = el('nav','pj-choices',entrance('matches'),entrance('reviews'));
  menu.setAttribute('aria-label','战斗档案');
  stage.append(back,menu);
  document.addEventListener('keydown',event=>{
    if (event.key==='Escape' && !document.querySelector('.header-popover')) back.click();
  },{signal});
}

function painting(name,active) {
  const img=el('img','pj-paint pj-'+name);
  img.alt='';
  img.fetchPriority=active?'high':'low';
  img.draggable=false;
  img.src=art+name+'.webp';
  return img;
}

export function projectHome(ctx, state) {
  const vault = ctx.route==='archive';
  const events = new AbortController();
  ctx.onCleanup(()=>events.abort());
  const scene = el('div','pj-scene');
  if (vault) scene.append(painting('twilight',true));
  else scene.append(painting('overdrive',!state.revealed),painting('clash',state.revealed));
  const stage = el('section','pj-stage '+(vault?'pj-vault':'pj-skyline'),scene);
  stage.setAttribute('aria-label',vault?'战斗档案':'源计划 · A-01');
  if (events.signal.aborted) return stage;
  if (vault) {
    archive(stage,state,events.signal);
    const stop=transmit(scene,scene.querySelector('.pj-twilight'),null,.92);
    if(stop)ctx.onCleanup(stop);
  } else cover(stage,state,events.signal);
  if (!window.wjBoot?.active) {
    const visible=vault?'.pj-twilight':state.revealed?'.pj-clash':'.pj-overdrive, .pj-logotype';
    ctx.waitFor(prepareScene(...stage.querySelectorAll(visible)));
  }
  // Dismissing a theme picker should not also activate a full-screen link.
  let dismissOnly=false;
  stage.addEventListener('pointerdown',()=>{
    dismissOnly=!!document.querySelector('#header .header-popover');
  });
  stage.addEventListener('click',event=>{
    if (!dismissOnly || !event.detail) return;
    event.preventDefault();
    event.stopPropagation();
    dismissOnly=false;
  },{capture:true});
  const menu=stage.querySelector('nav');
  stage.addEventListener('keydown',event=>{
    if (menu.inert || event.altKey || event.ctrlKey || event.metaKey) return;
    const keys=['ArrowLeft','ArrowUp','ArrowRight','ArrowDown'];
    if (!keys.includes(event.key)) return;
    event.preventDefault();
    menu.children[keys.indexOf(event.key)<2?0:1].focus({preventScroll:true});
  });
  attachAtmosphere(stage,scene,vault,events.signal);
  return stage;
}
