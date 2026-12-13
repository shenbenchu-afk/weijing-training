import {HERO_NAMES,ROLE_NAMES} from '../shared/definitions.mjs';
import {catalogIcon} from './catalog.js';
import {svg} from '../performance/elements.js';
import {champions} from '../performance/service.js';
import {btn,el,icon,link} from '../ui.js';

const paths={
  top:'M4 20V4h16l-4 4H8v8z M12 12h8v8h-8z',
  jungle:'M12 21C5 17 8 12 2 6c4 1 6 3 8 6L8 2c4 3 6 9 6 13 2-4 4-6 8-8-4 5-3 11-10 14Z',
  mid:'M3 15V3h12l-4 4H7v4z M9 21l4-4h4v-4l4-4v12z M3 18 18 3h3v3L6 21H3z',
  bot:'M20 4v16H4l4-4h8V8z M4 4h8v8H4z',
  support:'M2 6h7l3 4 3-4h7l-4 5h-3l-3 10-3-10H6z M9 3h6l-3 4z'
};

export function roleTabs(champion,{groups,role:active}){
  const nav=el('nav','lib-lane-roles');
  nav.setAttribute('aria-label','选择分路');
  for(const [role,name] of Object.entries(ROLE_NAMES)){
    const count=groups.get(role)?.size;
    if(!count)continue;
    const mark=svg('svg',{viewBox:'0 0 24 24','aria-hidden':'true'});
    mark.append(svg('path',{d:paths[role]}));
    const target=link('lib-lane-role','#/hero/'+champion+'/lane/'+role,mark,name,el('small','',String(count)));
    target.setAttribute('aria-label',name+'，'+count+' 名对位英雄');
    if(role===active)target.setAttribute('aria-current','page');
    nav.append(target);
  }
  return nav;
}

// Legacy links omit the role. A specific note ID takes priority when the
// same champion pair is covered in several lanes.
const priority=['mid',...Object.keys(ROLE_NAMES).filter(role=>role!=='mid')];
export function laneSelection(study,parts){
  const groups=new Map();
  for(const row of study.matchups){
    if(!Object.hasOwn(ROLE_NAMES,row.role)||!row.opponent||!row.id)continue;
    if(!groups.has(row.role))groups.set(row.role,new Map());
    const opponents=groups.get(row.role);
    if(!opponents.has(row.opponent))opponents.set(row.opponent,[]);
    opponents.get(row.opponent).push(row);
  }
  const [requested,...rest]=parts;
  const scoped=Object.hasOwn(ROLE_NAMES,requested);
  const [opponent,articleId,extra]=scoped?rest:parts;
  if(extra)return null;
  const root='/hero/'+study.id+'/lane';
  if(!groups.size)return {groups,replacement:scoped?root:null};
  const matches=role=>opponent
    ? groups.get(role)?.get(opponent)?.some(row=>!articleId||row.id===articleId)
    : groups.has(role);
  const role=scoped&&matches(requested)?requested:priority.find(matches);
  if(!role)return null;
  const opponents=groups.get(role);
  const key=opponent||opponents.keys().next().value;
  const articles=opponents.get(key);
  const id=articleId||articles[0].id;
  const base=root+'/'+role+'/';
  // Keep valid legacy addresses. Repair explicit stale roles without losing a note ID.
  const replacement=scoped&&requested!==role?root+'/'+[role,...rest].map(encodeURIComponent).join('/'):null;
  return {groups,replacement,role,key,articles,id,opponents,base,name:champions[key]||HERO_NAMES[key]||key};
}

export function opponentIndex({opponents,key,base}){
  const panel=el('nav','lib-panel lib-lane-index');
  panel.setAttribute('aria-label','选择对位英雄');
  const count=el('span','lib-count');
  const list=el('div','lib-lane-list');
  const rows=[...opponents.keys()].map(id=>({id,name:champions[id]||id}));
  const size=8;
  let page=Math.floor(rows.findIndex(row=>row.id===key)/size);
  const search=el('input','lib-lane-search');
  search.type='search';search.placeholder='查找对手';search.autocomplete='off';
  search.setAttribute('aria-label','搜索对位英雄');
  const previous=btn('','',()=>turn(-1),'chevron'),next=btn('','',()=>turn(1),'chevron');
  previous.setAttribute('aria-label','上一页对位英雄');
  next.setAttribute('aria-label','下一页对位英雄');
  const number=el('span','');
  number.setAttribute('role','status');
  const pager=el('div','lib-lane-pages',previous,number,next);
  function turn(step){
    page+=step;
    render();
    list.querySelector('a')?.focus({preventScroll:true});
  }
  function render(){
    const query=search.value.trim().toLowerCase();
    const filtered=query?rows.filter(r=>r.name.includes(query)||r.id.toLowerCase().includes(query)):rows;
    const total=Math.ceil(filtered.length/size);
    count.textContent=filtered.length+' 名';
    pager.hidden=total<2;
    previous.disabled=page<=0;next.disabled=page+1>=total;
    number.textContent=total?page+1+' / '+total:'';
    list.replaceChildren(...filtered.slice(page*size,(page+1)*size).map(({id,name})=>{
      const image=el('img','');
      image.alt='';image.decoding='async';image.src=catalogIcon('champion',id);
      const a=link('lib-opponent','#'+base+id,image,el('span','',name));
      if(id===key)a.setAttribute('aria-current','page');
      return a;
    }));
    if(!filtered.length)list.append(el('p','lib-lane-none','没有匹配的对手'));
  }
  panel.append(el('div','lib-section-head',el('h2','','对位英雄'),count));
  if(rows.length>size) {
    search.oninput=()=>{page=0;render();};
    search.onkeydown=e=>{if(!e.isComposing&&e.key==='Enter'&&list.childElementCount===1)list.querySelector('a')?.click();};
    panel.append(el('label','lib-lane-find',icon('search',15),search));
  }
  panel.append(list,pager);
  render();
  return panel;
}
