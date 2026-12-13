const guidePriority = note => note.title?.includes('完整攻略') ? 0 : note.title?.includes('八维参考') ? 1 : 2;
import { CATALOG_VERSION, catalogIcon, loadCatalog } from './catalog.js';
import {HERO_IDS, HERO_NAMES, ROLE_NAMES} from '../shared/definitions.mjs';
import { readBody } from './reader.js';
import { bindAssetPreviews, describeAsset, showAssetDetails } from './previews.js';
import { keystoneName, resolveBuilds } from './builds.js';
import { champions } from '../performance/service.js';

function el(tag,className,text) {
  const result=document.createElement(tag);
  if(className) result.className=className;
  if(text!==undefined) result.textContent=text;
  return result;
}
function append(node,...children) {
  node.append(...children.filter(child=>child!=null));
  return node;
}
function link(path,label,cls) {
  const a=el('a',cls,label);
  a.href='#'+path;return a;
}
function activeLink(path,label,selected) {
  const a=link(path,label,'lib-tab');
  if(selected) a.setAttribute('aria-current','page');
  return a;
}
function image(kind,key,alt,cls='') {
  const img=el('img',cls);
  img.src=catalogIcon(kind,key);
  img.alt=alt;img.decoding='async';
  if(kind==='champion')img.loading='lazy';
  return img;
}
function empty(title,sub='',back=null) {
  return append(el('div','lib-empty'),el('h3','',title),sub?el('p','',sub):null,back);
}
function missing(path,label) {return empty('未找到这条记录','请检查地址，或返回列表查看当前档案中的内容。',link(path,label,'lib-text-link'));}
function heading(title,meta) {
  return append(el('div','lib-section-head'),el('h2','',title),meta?el('span','lib-count',meta):null);
}
function metadata(...parts) {
  return el('p','lib-metadata',parts.filter(Boolean).join('  ·  '));
}
const arrow=()=>{const n=el('span','lib-arrow','→');n.setAttribute('aria-hidden','true');return n;};

function articleLink(record,path) {
  const a=link(path,'','lib-article-link review');
  const stamp=record.date?.slice(0,10) || '—';
  const date=el('time','lib-date');
  if(/^\d{4}-\d{2}-\d{2}$/.test(stamp)) {
    date.append(el('span','lib-date-year',stamp.slice(0,4)),el('span','lib-date-divider','-'),el('span','lib-date-day',stamp.slice(5)));
    date.setAttribute('aria-label',stamp);
  } else date.textContent=stamp;
  date.dateTime=record.date || '';
  const copy=append(el('span','lib-row-copy'),el('strong','',record.title),record.summary?el('span','',record.summary):null);
  a.append(date,copy);
  const count=record.matchCount??record.matchIds?.length??record.matches?.length;
  if(count) a.append(el('span','lib-relation-count',count+' 场关联对局'));
  a.append(arrow());
  return a;
}
// Remember the reader's position when returning from a note. The rows themselves
// are fetched anew, in a bounded page independent of total archive size.
const directoryPages=new Map()
async function reviews(ctx) {
  const section=ctx.params[0] || 'reviews';
  if(!['reviews','insights'].includes(section)||ctx.params.length>1) return missing('/reviews','返回复盘中心');
  const scope=ctx.account+'/'+section;
  const fetchPage=page=>ctx.library.directory(ctx.account,section,page);
  const wrapper=el('div','lib-index lib-review-index');
  const tabs=append(el('nav','lib-tabs'),activeLink('/reviews','对局复盘',section==='reviews'),activeLink('/reviews/insights','游戏理解',section==='insights'));
  tabs.setAttribute('aria-label','复盘中心栏目');
  const list=el('div','lib-article-list');
  const count=el('span','lib-count');
  const head=append(el('div','lib-index-bar'),tabs);
  const label=append(el('div','lib-list-label'),el('span','',section==='insights'?'游戏理解文章':'对局复盘文章'),count);
  if(ctx.theme==='dream') head.append(label);
  const nav=el('nav','lib-pages');
  nav.setAttribute('aria-label','文章翻页');
  const prev=el('button','quiet-action','上一页'),next=el('button','quiet-action','下一页');
  const index=el('span','lib-page-number');
  const notice=el('span','lib-page-notice');
  notice.setAttribute('role','status');
  nav.append(prev,index,next,notice);
  let page=1,totalPages=1;
  function limits(){
    prev.disabled=page<=1;
    next.disabled=page>=totalPages;
  }
  function display(result){
    page=result.page;
    totalPages=Math.ceil(result.total/result.pageSize);
    if(page>1)directoryPages.set(scope,page);else directoryPages.delete(scope);
    count.textContent=result.total+' 篇';
    list.replaceChildren(...result.articles.map(a=>articleLink(a,'/review/'+encodeURIComponent(a.id))));
    if(!result.articles.length)list.append(empty(section==='insights'?'暂无游戏理解文章':'暂无对局复盘'));
    index.textContent=page+' / '+totalPages;
    nav.hidden=totalPages<2;
    limits();
  }
  async function turn(n){
    if(ctx.signal.aborted||nav.hasAttribute('aria-busy'))return;
    nav.setAttribute('aria-busy','true');
    prev.disabled=next.disabled=true;
    notice.textContent='读取中…';
    try{
      const result=await fetchPage(page+n);
      if(ctx.signal.aborted)return;
      display(result);
      notice.textContent='第 '+page+' 页';
      const first=list.querySelector('a');
      first?.focus({preventScroll:true});
      wrapper.scrollIntoView({block:'start'});
    }catch{
      if(!ctx.signal.aborted)notice.textContent='读取失败，请重试';
    }finally{
      nav.removeAttribute('aria-busy');
      limits();
    }
  }
  prev.onclick=()=>turn(-1);
  next.onclick=()=>turn(1);
  display(await fetchPage(directoryPages.get(scope)||1));
  return append(wrapper,head,append(el('section','lib-panel lib-archive'),ctx.theme==='dream'?null:label,list,nav));
}
async function review(ctx) {
  const record=ctx.params.length===1&&await ctx.library.findArticle(ctx.account,ctx.params[0]);
  if(!record || (record.section&&!['reviews','insights'].includes(record.section))) return missing('/reviews','返回复盘中心');
  const wrapper=el('div','lib-read-layout');
  const insight=record.section==='insights' || (!record.section && !record.matches);
  const back=link(insight?'/reviews/insights':'/reviews',insight?'← 游戏理解':'← 对局复盘','lib-back');
  const article=append(el('article','lib-panel lib-reading'),back,el('h1','lib-read-title',record.title),metadata(record.date,record.source),
    await readBody(record.body,record.format,record.title,ctx.readingSurface,ctx.signal),relatedMatches(record.matches));
  return append(wrapper,article);
}

function relatedMatches(matches) {
  if(!matches?.length) return null;
  const details=append(el('details','lib-related'),el('summary','','关联对局 · '+matches.length+' 场'));
  for(const m of matches) {
    const name=champions[m.champion]||m.champion;
    const a=link('/match/'+m.id,'','lib-related-match');
    const time=new Date(Date.parse(m.time)+8*3600000).toISOString().slice(0,16).replace('T',' ');
    a.append(image('champion',m.champion,''),append(el('span'),el('strong','',name),el('small','',time)),el('span','lib-result',m.win==null?'未知':m.win?'胜利':'失败'),arrow());
    details.append(a);
  }
  return details;
}

async function heroes(ctx) {
  if(ctx.params.length) return missing('/heroes','返回英雄池');
  const registry=await loadCatalog('heroes');
  const wrapper=el('section','lib-panel lib-hero-pool');
  const header=heading('个人英雄池',HERO_IDS.length+' 名英雄');
  const list=el('div','lib-roster');
  for(const id of HERO_IDS) {
    const slot=registry[id];
    const a=link('/hero/'+id,'','lib-hero-link');
    const title=append(el('span','lib-hero-label'),el('strong','',HERO_NAMES[id]),el('small','',slot.title));
    const portrait=ctx.theme==='arena'?'champion-banner':'portrait';
    a.append(image(portrait,id,'','lib-portrait'),title,arrow());list.append(a);
  }
  return append(wrapper,header,list);
}
function heroPath(id,suffix='') {return '/hero/'+id+(suffix?'/'+suffix:'');}
function heroTabs(id,section) {
  const tabs=el('nav','lib-tabs lib-hero-tabs');tabs.setAttribute('aria-label','英雄研究栏目');
  return append(tabs,activeLink(heroPath(id),'英雄理解',section==='article'),activeLink(heroPath(id,'lane'),'对线博弈',section==='lane'),
    activeLink(heroPath(id,'build'),'出装与天赋',section==='build'));
}
function heroHeader(study,section) {
  const mast=el('header','lib-hero-head');
  const h=append(el('div'),el('p','lib-overline',study.title),el('h1','',study.name));
  return append(mast,link('/heroes','← 英雄池','lib-back'),append(el('div','lib-hero-identity'),image('portrait',study.id,''),h),heroTabs(study.id,section));
}
function detailButton(row,kind,extra='',scope='') {
  const button=el('button','lib-asset-button');button.type='button';
  const label=(scope?scope+' · ':'')+row.name;
  button.setAttribute('aria-label',label);button.title=label;
  button.setAttribute('aria-haspopup','dialog');
  const category={skill:'英雄技能',spell:'召唤师技能',item:'装备',rune:'符文'}[kind];
  describeAsset(button,row,category);
  button.append(image(kind,row.id,''));
  if(extra) button.append(el('span','',extra));
  button.addEventListener('click',()=>showAssetDetails(button));
  return button;
}
// Hero understanding is one reading surface. A saved article address simply
// selects a different note on that surface, including links from older builds.
async function heroNotes(ctx,study,parts) {
  const notes=[...(study.articles || [])].sort((a,b)=>guidePriority(a)-guidePriority(b)||(b.date || '').localeCompare(a.date || ''));
  if(!notes.length)return empty('暂无英雄理解文章');
  const index=parts.length ? notes.findIndex(note=>note.id===parts[0]) : 0;
  if(parts.length>1 || index<0)return missing(heroPath(study.id),'查看现有攻略笔记');
  const note=await ctx.library.findArticle(ctx.account,notes[index].id);
  if(!note || note.section!=='heroes'||note.champion!==study.id)return missing(heroPath(study.id),'查看现有攻略笔记');
  const bar=append(el('div','lib-note-bar'),el('span','lib-note-label','攻略笔记'));
  if(notes.length>1) {
    const nav=el('nav','lib-note-switch');
    nav.setAttribute('aria-label','切换攻略笔记');
    for(const step of [-1,1]) {
      const target=notes[index+step];
      if(!target)continue;
      const direction=step<0?'上一篇':'下一篇';
      const text=notes.length===2 ? target.title : direction;
      const a=link(heroPath(study.id,'article/'+target.id),step<0?'← '+text:text+' →','lib-note-link');
      a.rel=step<0?'prev':'next';
      a.title=target.title;
      a.setAttribute('aria-label',direction+'，'+target.title);
      nav.append(a);
    }
    bar.append(el('span','lib-note-position',(index+1)+' / '+notes.length),nav);
  }
  const title=el('h2','lib-read-title',note.title);
  title.tabIndex=-1;
  return append(el('article','lib-panel lib-reading lib-single-reading'),bar,title,
    metadata(note.date,note.version && '版本 '+note.version,note.source),
    await readBody(note.body || note.summary || '',note.format,note.title,ctx.readingSurface,ctx.signal),relatedMatches(note.matches));
}
async function laneContent(ctx,study,opponent,articleId) {
  if(!study.opponents?.length) return empty('暂无对位记录');
  const wrapper=el('div','lib-lane-layout');
  const list=el('div','lib-lane-list');
  const sidebar=el('nav','lib-panel lib-lane-index');
  sidebar.setAttribute('aria-label','选择对位英雄');
  for(const row of study.opponents)row.name=champions[row.key]||row.key;
  opponent ||= study.opponents[0].key;
  const current=opponent&&study.opponents.find(x=>x.key===opponent);
  if(opponent&&!current) return missing(heroPath(study.id,'lane'),'返回对线博弈');
  for (const o of study.opponents) {
      const a=link(heroPath(study.id,'lane/'+o.key),'','lib-opponent');
      if(o.key===opponent)a.setAttribute('aria-current','page');
      list.append(append(a,image('champion',o.key,''),el('span','',o.name),arrow()));
  }
  sidebar.append(heading('对位英雄',study.opponents.length+' 名'),list);
  const id=articleId||current.articles[0]?.id;
  if(!current.articles.some(a=>a.id===id))return missing(heroPath(study.id,'lane'),'查看已有对位');
  const record=await ctx.library.findArticle(ctx.account,id);
  if(!record || record.section!=='matchups' || record.champion!==study.id || record.opponent!==opponent)
    return missing(heroPath(study.id,'lane'),'查看已有对位');
  const note=el('article','lib-panel lib-lane-note lib-reading');
  const head=heading(study.name+' 对 '+current.name,current.articles.length+' 篇');
  if(current.articles.length>1){
    const menu=el('nav','lib-choices lib-build-configs');
    menu.setAttribute('aria-label','切换对位笔记');
    for(const row of current.articles)menu.append(activeLink(heroPath(study.id,'lane/'+current.key+'/'+row.id),row.title,row.id===id));
    head.append(menu);
  }
  note.append(head,el('h3','lib-read-title',record.title),metadata(record.date,record.version&&'版本 '+record.version,record.source),
    await readBody(record.body,record.format,record.title,ctx.readingSurface,ctx.signal));
  for(const plan of study.builds){
    // Only link a saved plan that explicitly names the selected opponent.
    const tags=plan.vs?.split(/[、,，;；\s/]+/u)||[];
    if(tags.includes(current.key)||tags.includes(current.name))note.append(link(buildPath(study.id,plan),'关联出装 · '+plan.name+' ↗','lib-text-link'));
  }
  return append(wrapper,sidebar,append(note,relatedMatches(record.matches)));
}

function buildPath(id,build) {
  return heroPath(id,'build/'+[build.role,build.system,build.variant].map(encodeURIComponent).join('/'));
}
function buildSelector(className,label,links) {
  const nav=append(el('nav',className),...links);
  nav.setAttribute('aria-label',label);
  return nav;
}
function noBuildData(label) {
  return el('span','lib-build-missing','暂无'+label+'记录');
}

function orderArrow() {
  const arrow=el('span','lib-path-arrow','→');
  arrow.setAttribute('aria-hidden','true');
  return arrow;
}
function switchLabel(row) {
  if(row.variant==='resist') return '换成抗控出装';
  if(row.variant==='standard') return '恢复常规出装';
  return row.label || row.name || '查看另一套出装';
}

async function buildContent(study,parts) {
  const builds=study.builds;
  if(!builds?.length) return empty('暂无出装与天赋配置');
  const {active:build,roles,choices,variants,otherSpells}=resolveBuilds(builds,parts);
  const path=row=>buildPath(study.id,row);
  const lanes=buildSelector('lib-choices lib-build-roles','出装分路',roles.map(row=>
    activeLink(path(row),ROLE_NAMES[row.role] || row.role,row.role===build?.role)));
  const selector=append(el('div','lib-build-choices'),el('h3','lib-choice-label','分路'),lanes);
  const wrapper=append(el('div','lib-panel lib-build'),selector);
  if(!build) return append(wrapper,empty('未找到此出装配置','请选择有记录的分路。'));

  const catalogs=await Promise.all(['rune','spell','item'].map(async k=>[k,new Map((await loadCatalog(k)).map(r=>[String(r.id),r]))]));
  const db=Object.fromEntries(catalogs);
  const configNav=buildSelector('lib-choices lib-build-configs','天赋配置',choices.map(row=>
    activeLink(path(row),keystoneName(row,db.rune),row===build)));

  function iconRow(title,kind,ids,ordered=false) {
    const icons=el('div','lib-icon-row');
    for(const [i,id] of (ids || []).entries()) {
      const record=db[kind].get(String(id));
      if(ordered && i) icons.append(orderArrow());
      const scope=ordered ? '第'+(i+1)+'件装备' : title;
      const node=record?detailButton(record,kind,'',scope):el('span','lib-unknown','暂无资料');
      if(ordered) node.dataset.slot=String(i+1);
      icons.append(node);
    }
    if(!icons.childElementCount) icons.append(noBuildData(title));
    return icons;
  }
  function iconGroup(title,kind,ids) {
    return append(el('div','lib-icon-group'),el('h4','',title),iconRow(title,kind,ids));
  }

  const runes=append(el('section','lib-build-block lib-build-runes'),
    append(el('div','lib-rune-heading'),el('h3','','天赋'),configNav),
    append(el('div','lib-rune-groups'),iconGroup('主系符文','rune',build.primary),
      iconGroup('副系符文','rune',build.secondary),iconGroup('属性碎片','rune',build.shards)));

  const spells=iconGroup('召唤师技能','spell',build.spells);
  if(build.spellCondition) spells.lastElementChild.append(el('span','lib-spell-use',build.spellCondition));
  if(otherSpells.length) {
    const more=append(el('details','lib-spell-combos'),el('summary','','其他搭配'));
    for(const other of otherSpells) {
      const choice=link(path(other),keystoneName(other,db.rune)+' ↗','lib-build-link');
      choice.setAttribute('aria-label','查看'+keystoneName(other,db.rune)+'对应的完整配置');
      more.append(append(el('div','lib-spell-other'),iconRow('召唤师技能','spell',other.spells),
        el('span','lib-spell-use',other.spellCondition || other.vs || '未记录适用条件'),other.samePlan?null:choice));
    }
    spells.append(more);
  }
  const starter=append(el('section','lib-build-block lib-build-start'),
    append(el('div','lib-start-pair'),spells,iconGroup('出门装','item',build.starters)));

  const priority=el('div','lib-icon-row lib-priority');
  for(const [i,key] of (build.skills || []).entries()) {
    if(i) priority.append(orderArrow());
    const label=['主','副','最后'][i] || '';
    priority.append(append(el('div','lib-priority-step'),el('span','',label),
      study.skills?.[key]?detailButton(study.skills[key],'skill',key,label+' '+key):noBuildData(key)));
  }
  if(!priority.childElementCount) priority.append(noBuildData('技能加点'));
  else priority.append(el('small','lib-hint','有 R 点 R'));
  const skills=append(el('section','lib-build-block lib-build-priority'),el('h3','','技能加点'),priority);

  const equipment=append(el('section','lib-build-block lib-build-equipment'),el('h3','','六神装顺序'),
    iconRow('六神装','item',build.items,true));
  if(build.items?.length>0 && build.items.length<6) equipment.append(el('small','lib-hint','本配置已记录 '+build.items.length+' 件装备'));

  const alternatives=el('div','lib-alternatives');
  for(const [id,text] of build.alternatives || []) {
    const record=db.item.get(String(id));
    alternatives.append(append(el('div'),record?detailButton(record,'item','','备选装备'):noBuildData('装备资料'),
      el('span','lib-alternative-copy',text || '未记录适用条件')));
  }
  if(!alternatives.childElementCount) alternatives.append(noBuildData('备选装备'));
  const options=append(el('section','lib-build-block lib-build-alternatives'),el('h3','','备选装备'),alternatives);

  const note=append(el('section','lib-build-block lib-build-context'),el('h3','','配置说明'));
  const dl=el('dl','lib-lane-dl');
  const style=build.systemName || build.name || build.label;
  for(const [label,value] of [['打法',[style,build.note].filter(Boolean).join(' · ')],['适用对位',build.vs],['适用阵容',build.comp]]) {
    if(value) dl.append(el('dt','',label),el('dd','',value));
  }
  if(!dl.childElementCount) dl.append(el('dt','','适用条件'),el('dd','','暂无记录'));
  // Changes to an item order have their own address. Keep these links near
  // the actual items, never mixed in with the lane or keystone tabs.
  if(variants.length>1) {
    const orders=buildSelector('lib-build-orders','切换出装顺序',variants.filter(row=>row!==build).map(row=>{
      const change=link(path(row),switchLabel(row),'lib-build-link');
      if(row.vs) change.title=row.vs;
      return change;
    }));
    const standard=variants.find(row=>row.variant==='standard');
    if(standard && build!==standard) {
      const differences=(build.items || []).flatMap((id,i)=>id!==standard.items?.[i]?[i+1]:[]);
      if(differences.length) {
        orders.prepend(el('span','lib-order-change','已调整第 '+differences.join('、')+' 件'));
        for(const i of differences) equipment.querySelector('[data-slot="'+i+'"]')?.classList.add('lib-order-changed');
      }
    }
    equipment.append(orders);
  }
  const source=[build.version?'配置版本 '+build.version:'配置版本未记录',build.source || '配置来源未记录','图标及属性 · Riot Data Dragon '+CATALOG_VERSION];
  note.append(append(el('div','lib-build-description'),dl,metadata(...source)));
  return append(wrapper,append(el('div','lib-build-sheet'),runes,starter,skills,equipment,options,note));
}
async function hero(ctx) {
  const [id,section='article',...parts]=ctx.params;
  if(!HERO_IDS.includes(id))return missing('/heroes','返回英雄池');
  const study=await ctx.library.getStudy(ctx.account,id,section);
  if(!study)return missing('/heroes','返回英雄池');
  if(!['article','lane','build'].includes(section))return missing(heroPath(id),'返回英雄详情');
  const body=el('div','lib-hero-detail');body.append(heroHeader(study,section));
  let content;
  if(section==='article') content=await heroNotes(ctx,study,parts);
  else if(section==='lane') content=parts.length>2?missing(heroPath(id,'lane'),'返回对线博弈'):await laneContent(ctx,study,parts[0],parts[1]);
  else content=await buildContent(study,parts);
  return append(body,content);
}
export async function renderLibrary(ctx) {
  const wrapper=el('div','library-page lib-'+ctx.theme);
  const render=({reviews,review,heroes,hero})[ctx.route];
  if(ctx.route==='review'||(ctx.route==='hero'&&ctx.params[1]!=='build')){
    for(const {id,name} of await loadCatalog('champion'))champions[id]=name;
  }
  wrapper.append(render?await render(ctx):missing('/heroes','返回英雄池'));
  if(wrapper.querySelector('.lib-asset-button')) bindAssetPreviews(wrapper,ctx.onCleanup);
  return wrapper;
}
