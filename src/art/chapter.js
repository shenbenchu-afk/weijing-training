import { phone } from '../mobile/viewport.js';
import { el, btn, sections } from '../ui.js';

// The home menu supplies the one-shot entry gesture. Manual collapse and
// expand stay local to this mount, so history or reload never replay an intro.
export async function mountChapter(ctx, workspace, body, mountBusiness, prepareOpening) {
  workspace.classList.add('chapter-view');
  workspace.dataset.chapter=ctx.route;
  const mast=workspace.querySelector('.section-mast');
  mast.classList.add('chapter-mast');
  const name=sections[ctx.route][0];
  const toggle=btn('chapter-toggle','',()=>setPhase(workspace.dataset.phase!=='expanded',true));
  const caption=el('span','chapter-control-label');
  const arrows=el('span','chapter-arrows');
  arrows.setAttribute('aria-hidden','true');
  arrows.append(el('i'),el('i'));
  toggle.append(arrows,caption);
  mast.append(toggle);
  body.id='chapter-content';
  body.setAttribute('role','region');
  body.setAttribute('aria-label',name);
  toggle.setAttribute('aria-controls',body.id);
  let mounted=false, pending=null, active=true;
  let coverEvents;
  ctx.onCleanup(()=>{active=false;coverEvents?.abort();});

  async function ensureContent() {
    if (mounted || !active) return;
    if (pending) return pending;
    body.setAttribute('aria-busy','true');
    const status=el('div','chapter-load-status','读取中…');
    status.setAttribute('role','status');
    body.replaceChildren(status);
    pending=Promise.resolve().then(mountBusiness).then(()=>{
      mounted=true;
      status.remove();
    }).catch(error=>{
      if (!active) return;
      console.error('读取栏目内容失败',error);
      if(window.wjBoot?.active)throw error;
      const retry=btn('quiet-action','重新读取',ensureContent);
      body.replaceChildren(el('div','chapter-load-status','栏目内容读取失败。',retry));
    }).finally(()=>{body.removeAttribute('aria-busy'); pending=null;});
    return pending;
  }
  function setPhase(open, interaction=false) {
    if (!open) prepareOpening?.();
    workspace.dataset.phase=open ? 'expanded' : 'intro';
    body.inert=!open;
    body.setAttribute('aria-hidden',String(!open));
    toggle.setAttribute('aria-expanded',String(open));
    toggle.setAttribute('aria-label',open ? '收起'+name+'，返回开场' : '展开'+name+'内容');
    caption.textContent=open ? '收起内容' : phone.matches?'上滑展开':'';
    if (interaction && !open) window.scrollTo({top:0,behavior:'instant'});
    return open ? ensureContent() : undefined;
  }
  if (phone.matches) {
    // Listen on the cover only. Ignore horizontal gestures and allow native pinch zoom.
    coverEvents=new AbortController();
    const {signal}=coverEvents;
    let start;
    const reset=()=>{
      start=null;
      toggle.style.removeProperty('translate');
    };
    mast.addEventListener('touchstart',event=>{
      start=event.touches.length===1 && workspace.dataset.phase==='intro' ? event.touches[0] : null;
    },{passive:true,signal});
    // Consume a single-finger drag on the cover. Native inertial scrolling
    // can otherwise swallow the first tap on the newly opened page.
    mast.addEventListener('touchmove',event=>{
      if (!start || event.touches.length!==1) return reset();
      const dy=start.clientY-event.touches[0].clientY;
      if (event.cancelable) event.preventDefault();
      if (document.documentElement.dataset.motion==='full') {
        toggle.style.translate='0 '+Math.max(-25,Math.min(0,-dy*.3))+'px';
      }
    },{passive:false,signal});
    mast.addEventListener('touchcancel',reset,{passive:true,signal});
    mast.addEventListener('touchend',event=>{
      const first=start, end=event.changedTouches[0];
      reset();
      if (!first || !end || end.identifier!==first.identifier || workspace.dataset.phase!=='intro') return;
      const dy=first.clientY-end.clientY;
      if (dy>=42 && dy>Math.abs(end.clientX-first.clientX)*1.15) setPhase(true,true);
    },{passive:true,signal});
  }
  await setPhase(!ctx.showOpening);
}
