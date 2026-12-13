import {positions} from './service.js';
import {HERO_IDS,HERO_NAMES} from '../shared/definitions.mjs';
import {catalogIcon} from '../library/catalog.js';
import {btn,icon} from '../ui.js';
import {el,choice,group,imageIcon} from './elements.js';

const ranges=[['10','最近 10 场'],['20','最近 20 场'],['100','最近 100 场'],['season','当前赛季'],['all','全部历史']];
// Only the selected guest champion joins the short list. The shared pool
// also defines the scope of the server's "pool" statistics.
function heroField(controls,options,current,apply) {
  const hero=choice('英雄范围',[['all','全部英雄'],['pool','个人英雄池']],current,choose);
  const select=hero.querySelector('select'),pool=el('optgroup');
  pool.label='我的英雄';
  pool.append(el('legend','',pool.label));
  for(const id of HERO_IDS){
    const option=new Option(HERO_NAMES[id],id);
    option.style.setProperty('--portrait','url("'+catalogIcon('champion',id)+'")');
    pool.append(option);
  }
  select.append(pool);
  let extra;
  function show(id){
    extra?.remove();
    if(!['all','pool'].includes(id)&&!HERO_IDS.includes(id)){
      extra=new Option(options.find(row=>row.id===id)?.name||id,id);
      select.append(extra);
    }
    select.value=id;
  }
  function choose(id){
    show(id);
    apply(id);
  }
  show(current);
  const add=btn('dt-add-hero','添加',()=>searchHeroes(controls,options,choose),'plus');
  add.setAttribute('aria-label','添加其他英雄');
  add.setAttribute('aria-haspopup','dialog');
  return group('dt-hero-field',hero,add);
}

function searchHeroes(controls,options,choose){
  const dialog=el('dialog','dt-hero-search');
  const title=el('h3','','添加其他英雄');
  title.id='dt-hero-title';
  dialog.setAttribute('aria-labelledby',title.id);
  const close=btn('dt-focus-close','',()=>dialog.close(),'close');
  close.setAttribute('aria-label','关闭');
  const input=el('input');
  input.type='search';input.autofocus=true;input.autocomplete='off';
  input.placeholder='搜索中文名或英文名';
  input.setAttribute('aria-label','搜索其他英雄');
  const list=el('div','dt-hero-results');
  const status=el('p','dt-hero-status');
  status.setAttribute('role','status');
  const others=options.filter(row=>!HERO_IDS.includes(row.id)).sort((a,b)=>a.name.localeCompare(b.name,'zh-CN'));
  function search(){
    const query=input.value.trim().toLowerCase();
    const rows=others.filter(row=>row.name.includes(query)||row.id.toLowerCase().includes(query));
    list.replaceChildren(...rows.map(({id,name})=>{
      const button=el('button','',name);button.type='button';
      const portrait=imageIcon(catalogIcon('champion',id),name,30);
      portrait.setAttribute('aria-hidden','true');
      button.prepend(portrait);
      button.onclick=()=>dialog.close(id);
      return button;
    }));
    list.scrollTop=0;
    status.textContent=rows.length?'选择后按该英雄筛选，个人英雄池保持不变。':
      HERO_IDS.some(id=>HERO_NAMES[id].includes(query)||id.toLowerCase().includes(query))?
      '该英雄已在「我的英雄」中，可直接选择。':'未找到相关英雄，请换个名字试试。';
  }
  input.oninput=search;
  input.onkeydown=event=>{
    if(event.isComposing)return;
    if(event.key==='Enter'&&list.childElementCount===1){
      // Closing the dialog restores focus to Add during this keystroke.
      event.preventDefault();
      list.firstElementChild.click();
    }
    if(event.key==='ArrowDown'){event.preventDefault();list.firstElementChild?.focus();}
  };
  dialog.append(group('dt-hero-heading',title,close),group('dt-hero-input',icon('search'),input),status,list);
  dialog.onclose=()=>{
    dialog.remove();
    if(dialog.returnValue&&controls.isConnected)choose(dialog.returnValue);
  };
  controls.append(dialog);
  search();
  dialog.showModal();
}

export function filterFields(state,options,onInput) {
  const controls=el('div','pf-filters');
  const mutate=(key,value)=>{state[key]=value;onInput();};
  controls.append(choice('统计范围',ranges,state.range,v=>mutate('range',v)),
    heroField(controls,options,state.hero,id=>mutate('hero',id)),
    choice('游戏位置',[['all','全部位置'],...positions.map(x=>[x,x])],state.position,v=>mutate('position',v)));
  return controls;
}
