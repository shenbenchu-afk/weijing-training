import {el, icon} from '../ui.js';

// Move the original controls. The comparison report, account state, native
// focus dialog and history form keep their original owners and listeners.
export function mountRadar(ctx,root) {
  if(!root || root.classList.contains('pj-radar'))return;
  const node=s=>root.querySelector(s);
  const card=node('.dt-folio'),title=node('.dt-ability .dt-section-title');
  const toolbar=node('.dt-toolbar'),message=node('.dt-no-matches');
  const zoom=node('.dt-focus-trigger');
  root.classList.add('pj-radar');
  card.classList.add('pj-instrument');
  function action(cls,label,symbol,target) {
    const b=el('button',cls,symbol);
    b.type='button';b.title=label;
    b.setAttribute('aria-label',label);
    if(target){
      b.setAttribute('aria-controls',target.id);
      b.setAttribute('aria-haspopup','dialog');
    }
    return b;
  }
  const pop=el('div','pj-filter-panel');
  pop.id='pj-filter-panel';pop.popover='auto';
  pop.setAttribute('role','dialog');
  pop.setAttribute('aria-label','能力筛选');
  const stats=el('dialog','pj-stats');
  stats.id='pj-stats';stats.setAttribute('aria-label','排位概况、逐场趋势与能力对比明细');
  const filters=action('pj-filter-trigger','能力筛选',icon('settings',18),pop);
  const graph=icon('expand',19);
  graph.querySelector('path').setAttribute('d','M3 3v18h18 M7 17v-4m5 4V9m5 8v-6 M6 9l6-5 5 2 4-4');
  const trigger=action('pj-stats-trigger','排位概况、逐场趋势与能力对比明细',graph,stats);
  const close=action('pj-stats-close','关闭统计详情',icon('close',19));
  close.autofocus=true;
  title.append(el('div','pj-radar-tools',filters,trigger,zoom));
  const grid=el('div','pj-stats-grid',node('.dt-track'),node('.dt-details'));
  const content=el('div','pj-stats-content',node('.dt-cover'),grid,node('.dt-method'),node('.dt-account'));
  stats.append(el('div','pj-stats-bar',close),content);
  const ability=node('.dt-ability'),focus=node('.dt-focus'),count=node('.dt-count');
  pop.append(toolbar);root.append(pop,stats);
  // Keep the live report message, including its original retry callback, on
  // the surface that is actually visible while an async request completes.
  function hostMessage(){
    const host=stats.open || pop.matches(':popover-open') ? toolbar :
      focus.open ? focus.querySelector('.dt-focus-legend') : ability;
    if(message.parentNode!==host)host.append(message);
  }
  hostMessage();
  const events=new AbortController(),options={signal:events.signal};
  function place(){
    if(!pop.matches(':popover-open'))return;
    const r=filters.getBoundingClientRect();
    const x=Math.max(10,Math.min(r.right-pop.offsetWidth/2,innerWidth-pop.offsetWidth-12));
    pop.style.left=x+'px';
    pop.style.top=Math.max(10,Math.min(r.bottom+8,innerHeight-pop.offsetHeight-12))+'px';
  }
  function describe(){
    const fields=Array.from(toolbar.querySelectorAll('select'));
    const names=fields.map(s=>s.selectedOptions[0]?.textContent);
    filters.title=['能力筛选',...names,count.textContent].join(' · ');
    filters.setAttribute('aria-label',filters.title);
    filters.classList.toggle('is-active',fields.some(s=>s.selectedIndex!==0));
    place();
  }
  describe();
  const updates=new MutationObserver(()=>{
    hostMessage();
    describe();
  });
  updates.observe(count,{childList:true});
  updates.observe(message,{childList:true,attributes:true,attributeFilter:['hidden']});
  for(const dialog of [focus,stats])updates.observe(dialog,{attributes:true,attributeFilter:['open']});
  toolbar.addEventListener('change',describe,options);
  filters.popoverTargetElement=pop;
  pop.addEventListener('toggle',()=>{
    const open=pop.matches(':popover-open');
    filters.setAttribute('aria-expanded',String(open));hostMessage();place();
    if(open)pop.querySelector('select')?.focus({preventScroll:true});
  },options);
  window.addEventListener('resize',place,options);
  window.addEventListener('scroll',place,{...options,capture:true,passive:true});
  trigger.onclick=()=>{
    if(pop.matches(':popover-open'))pop.hidePopover();
    content.insertBefore(toolbar,grid);
    stats.showModal();stats.scrollTop=0;
  };
  close.onclick=()=>stats.close();
  stats.onclose=()=>{
    if(!stats.open){pop.append(toolbar);describe();}
  };
  stats.addEventListener('click',e=>{
    if(e.target!==stats)return;
    const r=stats.getBoundingClientRect();
    if(e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom)stats.close();
  },options);
  ctx.onCleanup(()=>{
    events.abort();updates.disconnect();stats.onclose=null;
    if(stats.open)stats.close();
    if(pop.matches(':popover-open'))pop.hidePopover();
  });
}
