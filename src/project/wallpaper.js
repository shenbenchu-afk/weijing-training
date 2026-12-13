import {el,icon,tell} from '../ui.js';
import {attachWeather} from './weather.js';
import {prepareScene,transmit} from './signal.js';

import {paintings, prefKey, artURL, savedIndex} from './gallery.js';

function button(cls,title,content) {
  const b=el('button',cls,content);
  b.type='button';
  b.title=title;
  b.setAttribute('aria-label',title);
  return b;
}
function paths(d) {
  const svg=icon('expand',18);
  svg.querySelector('path').setAttribute('d',d);
  return svg;
}

export function trainingWall(ctx,fragment,body) {
  const ctl=new AbortController(),{signal}=ctl;
  let index=savedIndex(),serial=0,clean=false,ignoreClick=false;
  if(index<0) {
    index=0;
    try {localStorage.removeItem(prefKey);}catch{}
  }
  let desired=index;
  const scene=el('div','pj-wall-scene');
  const canvas=el('canvas','pj-optics');
  scene.setAttribute('aria-hidden','true');
  const hit=button('pj-wall-hit','查看完整壁纸',scene);
  hit.removeAttribute('title');
  const prev=button('pj-wall-prev','上一张壁纸',icon('chevron',17));
  const next=button('pj-wall-next','下一张壁纸',icon('chevron',17));
  const current=el('span','pj-wall-current');
  current.setAttribute('aria-live','polite');
  const select=button('pj-wall-select','切换壁纸',paths('M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM14 14h7v7h-7z'));
  select.append(current);
  const toggle=button('pj-wall-toggle','查看完整壁纸',icon('expand',18));
  const dock=el('div','pj-wall-dock',prev,select,next,toggle);
  dock.setAttribute('role','group');
  dock.setAttribute('aria-label','训练壁纸');
  const picker=el('div','pj-wall-album');
  picker.popover='auto';
  picker.id='pj-wall-album';
  picker.setAttribute('role','group');
  picker.setAttribute('aria-label','选择训练壁纸');
  select.popoverTargetElement=picker;
  select.setAttribute('aria-controls',picker.id);
  const stack=el('div','pj-wall-stack',body,dock);
  const main=el('h1','pj-wall-heading','训练首页');
  fragment.classList.add('pj-wall');
  fragment.append(main,hit,stack,picker);

  function show(i,image) {
    const [id,name,color]=paintings[i];
    index=i;
    image.className='pj-wall-art';
    image.alt='';
    image.draggable=false;
    scene.replaceChildren(image,canvas);
    scene.dataset.art=id;
    fragment.dataset.art=id;
    fragment.style.setProperty('--hue',color);
    current.textContent=name;
    select.setAttribute('aria-label','切换壁纸，当前'+name);
    for(const [j,key] of [...picker.children].entries())key.setAttribute('aria-pressed',String(i===j));
  }
  async function update(i) {
    desired=(i+paintings.length)%paintings.length;
    const token=++serial;
    if (index===desired) return;
    const image=new Image();
    image.src=artURL(paintings[desired][0]);
    try { await image.decode(); }
    catch {
      if (signal.aborted || token!==serial) return;
      desired=index;
      tell('壁纸未能读取，请重试。');
      return;
    }
    if (signal.aborted || token!==serial) return;
    const previous=scene.querySelector('.pj-wall-art');
    show(desired,image);
    try { localStorage.setItem(prefKey,paintings[index][0]); } catch {}
    transmit(scene,image,previous);
  }
  function setClean(value) {
    clean=value;
    fragment.classList.toggle('pj-clean',clean);
    const text=clean?'返回八维能力':'查看完整壁纸';
    toggle.title=text;
    toggle.setAttribute('aria-label',text);
    toggle.setAttribute('aria-pressed',String(clean));
    hit.setAttribute('aria-label',text);
    if (clean) window.scrollTo(0,0);
    hit.focus({preventScroll:true});
  }
  const first=new Image();
  first.fetchPriority='high';
  first.src=artURL(paintings[index][0]);
  if(!window.wjBoot?.active)ctx.waitFor(prepareScene(first));
  show(index,first);
  const cancelEntry=transmit(scene,first,null,.7);
  if(cancelEntry)ctx.onCleanup(cancelEntry);
  prev.onclick=()=>update(desired-1);
  next.onclick=()=>update(desired+1);
  toggle.onclick=()=>setClean(!clean);
  hit.onpointerdown=()=>{
    ignoreClick=!!document.querySelector('#header .header-popover, :popover-open');
  };
  hit.onclick=e=>{if (!e.detail || !ignoreClick) setClean(!clean);ignoreClick=false;};
  // Load only thumbnails on intent. Keep native popover dismissal and focus
  // even when the connection is too slow to show the sheet on first click.
  async function prepareAlbum(){
    if (picker.childElementCount || signal.aborted) return;
    picker.setAttribute('aria-busy','true');
    const thumbs=paintings.map(([id,name],i)=>{
      const thumb=new Image();
      thumb.onerror=()=>{thumb.hidden=true;};
      thumb.src=artURL('thumbs/'+id);
      thumb.alt='';thumb.draggable=false;
      const choice=button('pj-wall-item',name,thumb);
      choice.append(el('span','',name));
      choice.style.setProperty('--ink-light',paintings[i][2]);
      choice.setAttribute('aria-pressed',String(i===index));
      choice.onclick=()=>{picker.hidePopover();update(i);select.focus({preventScroll:true});};
      picker.append(choice);
      return thumb;
    });
    await prepareScene(...thumbs);
    if(signal.aborted)return;
    picker.removeAttribute('aria-busy');
    if(picker.matches(':popover-open'))picker.children[index]?.focus({preventScroll:true});
  }
  if(navigator.onLine && !navigator.connection?.saveData){
    select.addEventListener('pointerenter',prepareAlbum,{once:true,signal});
    select.addEventListener('focus',prepareAlbum,{once:true,signal});
  }
  picker.addEventListener('beforetoggle',e=>{
    if(e.newState==='open')prepareAlbum();
  });
  picker.addEventListener('toggle',()=>{
    const open=picker.matches(':popover-open');
    select.setAttribute('aria-expanded',String(open));
    if (open && !picker.hasAttribute('aria-busy')) picker.children[index]?.focus({preventScroll:true});
  });
  document.addEventListener('keydown',event=>{
    if(event.defaultPrevented || event.altKey || event.metaKey || event.ctrlKey ||
       document.querySelector('dialog[open], #header .header-popover, :popover-open')) return;
    if (clean && event.key==='Escape') {event.preventDefault();setClean(false);toggle.focus({preventScroll:true});return;}
    if(event.target.closest('input,button:not(.pj-wall-hit),select,textarea,a,summary') && !dock.contains(event.target)) return;
    if(event.key!=='ArrowRight' && event.key!=='ArrowLeft') return;
    event.preventDefault();
    update(desired+(event.key==='ArrowRight'?1:-1));
  },{signal});
  ctx.onCleanup(()=>{ctl.abort();if(picker.matches(':popover-open'))picker.hidePopover();});
  attachWeather(ctx,scene,canvas);
}
