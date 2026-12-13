import {el} from '../ui.js';

// Read landmarks from the rendered, sanitized article. Never replace a
// section or assign a fragment URL (the router owns the hash).
export function mountContents(ctx,body) {
  const layout=body.querySelector('.lib-read-layout');
  const article=layout?.querySelector('.lib-reading');
  if(!article)return;
  const sections=Array.from(article.querySelectorAll('.lib-prose :is(h2,h3)'))
    .filter(node=>node.textContent.trim());
  const related=article.querySelector('.lib-related > summary');
  if(related)sections.push(related);
  if(sections.length<2)return;

  const title=el('button','pj-index-title','文章目录');
  title.type='button';title.title='回到文章开头';title.setAttribute('aria-label','回到文章开头');
  const nav=el('nav','pj-contents',title);
  nav.setAttribute('aria-label','文章目录');
  const list=el('div','pj-index-links');
  function go(node){
    if(node===related)node.parentElement.open=true;
    else node.tabIndex=-1;
    node.focus({preventScroll:true});
    const reduced=document.documentElement.dataset.motion!=='full';
    node.scrollIntoView({block:'start',behavior:reduced?'instant':'smooth'});
  }
  title.onclick=()=>go(article.querySelector('.lib-read-title'));
  const buttons=sections.map((node,i)=>{
    const number=el('span','',String(i+1).padStart(2,'0'));
    number.setAttribute('aria-hidden','true');
    const label=node.textContent.trim();
    const button=el('button','pj-index-entry',number,el('span','',label));
    button.type='button';button.title=label;
    button.onclick=()=>go(node);
    list.append(button);
    return button;
  });
  nav.append(list);
  layout.append(nav);

  let raf=0,active=-1,offsets=[];
  function highlight(){
    raf=0;
    if(!nav.clientWidth || !offsets.length)return;
    const line=Math.max(innerHeight*.29,110)-article.getBoundingClientRect().top;
    const bottom=window.scrollY>0 && window.scrollY+innerHeight>=document.documentElement.scrollHeight-2;
    const next=bottom?offsets.length-1:Math.max(0,offsets.findLastIndex(y=>y<=line));
    if(next===active)return;
    buttons[active]?.removeAttribute('aria-current');
    active=next;
    buttons[active].setAttribute('aria-current','location');
    // If a long index overflows, track the current entry inside the rail.
    if(!list.matches(':focus-within') && list.scrollHeight>list.clientHeight){
      const button=buttons[active];
      if(button.offsetTop<list.scrollTop || button.offsetTop+button.offsetHeight>list.scrollTop+list.clientHeight)
        list.scrollTop=button.offsetTop-list.clientHeight/3;
    }
  }
  const queue=()=>{if(!raf)raf=requestAnimationFrame(highlight);};
  const observer=new ResizeObserver(()=>{
    const y=article.getBoundingClientRect().top;
    offsets=sections.map(s=>s.getBoundingClientRect().top-y);
    queue();
  });
  observer.observe(article);observer.observe(nav);
  window.addEventListener('scroll',queue,{passive:true});
  ctx.onCleanup(()=>{
    observer.disconnect();cancelAnimationFrame(raf);
    window.removeEventListener('scroll',queue);
  });
}
