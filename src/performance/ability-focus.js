import {el,group} from './elements.js';
import {icon} from '../ui.js';
import {abilityDial,readDial,seriesInk} from './training-graphs.js';

// Keep a single set of checkboxes and interval inputs, including any draft
// values. The modal borrows them until the user returns to the dashboard.
export function abilityFocus({section,diagram,filters,controls,skin}) {
  const trigger=el('button','dt-focus-trigger');
  trigger.append(icon('expand',17));
  const dialog=el('dialog','dt-focus');
  const title=el('h2','','八维能力');
  title.id='dt-focus-title';
  const context=el('p','dt-focus-context');
  context.id='dt-focus-context';
  const close=el('button','dt-focus-close');
  close.type='button';
  close.setAttribute('aria-label','关闭八维能力大图');
  close.append(icon('close',19));
  close.autofocus=true;
  const header=group('dt-focus-head',group('dt-focus-info',title,context),close);
  const plot=group('dt-focus-plot');
  const reading=el('span','dt-focus-reading');
  const legend=group('dt-focus-legend',reading);
  dialog.id='dt-focus';
  dialog.setAttribute('aria-labelledby',title.id);
  dialog.setAttribute('aria-describedby',context.id);
  dialog.append(header,plot,legend);
  let selected=[],samples=0,opener,fromOutside=false;

  function draw() {
    const fields=Array.from(filters.querySelectorAll('select'));
    const labels=fields.map(s=>s.selectedOptions[0]?.textContent);
    if(Number(fields[0]?.value)!==samples)labels.push('共 '+samples+' 场');
    context.textContent=labels.filter(Boolean).join('  ·  ');
    plot.replaceChildren(abilityDial(selected,skin,true));
    highlight(legend.querySelector('.dt-key:has(:focus-visible)')||legend.querySelector('.dt-key:hover'));
  }
  function open(event) {
    if(dialog.open)return;
    fromOutside=false;
    opener=event.currentTarget;
    section.style.minHeight=section.getBoundingClientRect().height+'px';
    legend.append(...controls);
    draw();
    dialog.showModal();
    dialog.scrollTop=0;
  }
  for(const button of diagram.tagName==='BUTTON'?[trigger,diagram]:[trigger]){
    button.type='button';
    button.title='放大八维能力雷达图';
    button.setAttribute('aria-label',button.title);
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-controls',dialog.id);
    button.addEventListener('click',open);
  }
  close.onclick=()=>dialog.close();
  const outside=e=>{
    const r=dialog.getBoundingClientRect();
    return e.clientX<r.left||e.clientX>r.right||e.clientY<r.top||e.clientY>r.bottom;
  };
  dialog.onpointerdown=e=>{fromOutside=e.target===dialog && outside(e);};
  dialog.onclick=e=>{if(fromOutside && e.target===dialog && outside(e))dialog.close();};
  dialog.onclose=()=>{
    // Native close events are queued. A new open can precede this callback.
    if(dialog.open)return;
    section.append(...controls);
    section.style.removeProperty('min-height');
    plot.replaceChildren();
    opener?.focus({preventScroll:true});
  };

  // Emphasise a selected trace without changing any of the checked series.
  const highlight=key=>{
    const active=key?.querySelector('input:checked') ? key.dataset.series : null;
    const series=selected.find(s=>s.id===active) || selected[0];
    reading.hidden=!series;
    if(series) {
      reading.textContent='图上数值 · '+series.label;
      seriesInk(reading,series.id);
      seriesInk(plot,series.id);
      readDial(plot,series);
    }
    for(const trace of plot.querySelectorAll('.dt-trace')){
      trace.classList.toggle('is-muted',!!active && active!==trace.dataset.series);
      trace.classList.toggle('is-highlighted',active===trace.dataset.series);
    }
  };
  legend.onpointerover=e=>highlight(e.target.closest('.dt-key'));
  legend.onpointerleave=()=>highlight(legend.querySelector('.dt-key:has(:focus-visible)'));
  legend.addEventListener('focusin',e=>highlight(e.target.closest('.dt-key')));
  legend.addEventListener('focusout',()=>highlight(null));
  function update(series,count) {
    selected=series;
    samples=count;
    if(dialog.open)draw();
  }
  return {trigger,dialog,update};
}
