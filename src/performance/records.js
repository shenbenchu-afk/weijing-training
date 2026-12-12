import {phone} from '../mobile/viewport.js';
import {arrangeMatch} from '../mobile/performance.js';
import {champions,positions,matchState,completedReviews,readSettlement,signedLP} from './service.js';
import {cycleTools} from '../management/training.js';
import {btn,tell} from '../ui.js';
import {CATALOG_VERSION,catalogIcon} from '../library/catalog.js';
import {describeAsset,bindAssetPreviews} from '../library/previews.js';
import {el,group,panel,readLink,imageIcon,empty,shown,stamp,duration} from './elements.js';

const recordViews=new Map();
export function registerChampionNames(rows){
  for(const {id,name} of rows)champions[id]=name;
}
const heroName=id=>champions[id]||id||'英雄未知';
const outcome=match=>match.win===true?'胜利':match.win===false?'失败':'结果未知';
function badge(match) {
  return el('span','pf-result '+(match.win===true?'pf-win':match.win===false?'pf-loss':''),outcome(match));
}
function portrait(id,size) {return imageIcon(id?catalogIcon('champion',id):null,heroName(id),size,'pf-portrait');}
function kda(person,tag,cls) {
  const score=el(tag,cls);
  for(const [i,value] of [person.kills,person.deaths,person.assists].entries()){
    if(i)score.append(el('span','pf-score-divider',' / '));
    score.append(el('span','pf-score-number',shown(value)));
  }
  return score;
}
function cyclePanel(ctx,data,saved,reload) {
  if(!ctx.account){
    const panelNode=panel('pf-cycle','三场训练周期');
    panelNode.append(group('pf-cycle-progress',el('span','','同步战绩后，可从历史对局中选择三场训练。')));
    return panelNode;
  }
  if(!data.cycle) {
    const node=panel('pf-cycle','三场训练周期');
    node.append(group('pf-cycle-progress',el('span','','训练安排暂时无法读取。'),btn('manage-text','重新读取',reload)));
    return node;
  }
  const {slots,round,filled,reviewed,matchIds}=data.cycle;
  const node=panel('pf-cycle','三场训练周期',el('span','pf-cycle-round','第 '+round+' 轮'));
  if(ctx.can('training:write')){
    node.querySelector('.pf-heading').append(cycleTools(ctx,data,saved,reload));
    node.classList.add('is-managed');
  }
  const progress=group('pf-cycle-progress',el('span','','已选 '+filled+' / 3'),el('span','','已复盘 '+reviewed+' / 3'));
  const stages=el('ol','pf-cycle-slots');
  for(let i=0;i<3;i++){
    const li=el('li'),match=slots[i];
    if(match) {
      const a=readLink('/match/'+match.id,'','pf-cycle-link');
      const status=matchState(match);
      a.dataset.reviewed=String(status==='已复盘');a.dataset.slot=String(i+1);
      a.title='第 '+(i+1)+' 场 · '+stamp(match.time)+' · '+(match.role||'位置未知');
      a.append(portrait(match.champion,38),group('pf-cycle-caption',el('strong','',heroName(match.champion)),el('time','pf-slot-date',stamp(match.time,true)),el('small','pf-status',status)),el('span','pf-row-arrow','↗'));
      li.append(a);
    } else li.append(group('pf-cycle-vacant',el('strong','','第 '+(i+1)+' 场'),el('small','',matchIds[i]?'对局不可用':'尚未选择')));
    stages.append(li);
  }
  node.append(progress,stages);return node;
}
async function historyPanel(ctx,data,state) {
  const list=el('div','pf-history-list');
  const count=el('span','pf-count');count.setAttribute('role','status');
  const node=panel('pf-history','历史战绩',count);
  const filters=el('div','pf-tabs');filters.setAttribute('role','group');filters.setAttribute('aria-label','历史战绩筛选');
  let sequence=0;
  async function update() {
    const request=++sequence;
    node.setAttribute('aria-busy','true');
    let result;
    try{
      result=await ctx.api.history({page:state.page,status:state.filter});
    }catch(error){
      if(request!==sequence||ctx.signal?.aborted)return;
      if(!node.isConnected)throw error;
      list.replaceChildren(empty('战绩读取失败。'),btn('manage-text','重新读取',update));return;
    }finally{if(request===sequence)node.removeAttribute('aria-busy');}
    if(request!==sequence||ctx.signal?.aborted)return;
    const {rows,total,page,pages}=result;
    state.page=page;
    count.textContent=total+' 场'+(state.filter==='全部'?'正式记录':state.filter);
    filters.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(state.filter===b.textContent)));
    list.replaceChildren();
    if(!rows.length){list.append(empty('此筛选下暂无正式对局。'));return;}
    const header=el('div','pf-history-head');
    for(const t of ['英雄 / 位置','结果','对局时间','时长','击杀 / 死亡 / 助攻','复盘进度',''])header.append(el('span','',t));
    list.append(header);
    for(const m of rows){
      const link=readLink('/match/'+m.id,'','pf-history-row');
      const time=el('time','pf-start-time'),[day,hour]=stamp(m.time).split(' ');
      time.append(el('span','pf-day',day));
      if(hour)time.append(' ',el('span','pf-hour',hour));
      time.dateTime=m.time;
      const status=matchState(m);link.dataset.reviewed=String(status==='已复盘');
      link.append(group('pf-hero-cell',portrait(m.champion,42),group('pf-cell-name',el('strong','',heroName(m.champion)),el('small','',(m.role||'位置未知')+(m.autofill?' · 补位':'')))),
        badge(m),time,el('span','pf-game-duration',duration(m.duration)),kda(m,'span','pf-kda'),el('span','pf-status',status),el('span','pf-row-arrow','↗'));
      list.append(link);
    }
    const pager=el('nav','pf-pagination');pager.setAttribute('aria-label','历史战绩分页');
    const button=(label,target,disabled=false,current=false)=>{
      const b=el('button','',label);b.type='button';b.disabled=disabled;
      if(current)b.setAttribute('aria-current','page');
      if(/^\d+$/.test(label))b.setAttribute('aria-label','第 '+label+' 页');
      b.onclick=async()=>{
        if(state.page===target)return;
        state.page=target;await update();
        if(phone.matches){
          node.tabIndex=-1;node.focus({preventScroll:true});node.scrollIntoView({block:'start'});
        } else list.querySelector('[aria-current=page]')?.focus();
      };
      return b;
    };
    pager.append(button('上一页',page-1,page===1));
    const visible=pages<=7?Array.from({length:pages},(_,i)=>i+1):
      [...new Set([1,page-1,page,page+1,pages])].filter(i=>i>0&&i<=pages).sort((a,b)=>a-b);
    for(const [i,n] of visible.entries()){
      if(i&&n-visible[i-1]>1)pager.append(el('span','','…'));
      pager.append(button(String(n),n,false,n===page));
    }
    pager.append(button('下一页',page+1,page===pages));list.append(pager);
  }
  for(const kind of ['全部','待复盘','已复盘']){
    const btn=el('button','',kind);btn.type='button';btn.addEventListener('click',()=>{state.filter=kind;state.page=1;update();});filters.append(btn);
  }
  node.append(filters,list);await update();return node;
}
export async function records(ctx) {
  const state=recordViews.get(ctx.account)||{filter:'全部',page:1};recordViews.set(ctx.account,state);
  const root=el('div','pf-root pf-records');root.dataset.skin=ctx.theme;
  const data={matches:[]};
  const [history,plan]=await Promise.all([historyPanel(ctx,data,state),ctx.account?ctx.management.readCycle(ctx.account).catch(()=>null):null]);
  const update=(plan,focus=false)=>{
    data.cycle=plan;
    data.matches=data.cycle?.slots.filter(Boolean)||[];
    const next=cyclePanel(ctx,data,saved,reload),previous=root.querySelector('.pf-cycle');
    if(previous){
      const returnFocus=focus||previous.contains(document.activeElement);
      previous.replaceWith(next);
      if(returnFocus)next.querySelector('.cycle-edit')?.focus({preventScroll:true});
    }
    return next;
  };
  const saved=plan=>{update(plan,true);ctx.changed('cycle');};
  const reload=async()=>{
    try{
      const incoming=await ctx.management.readCycle(ctx.account);
      if(!data.cycle||incoming.revision>=data.cycle.revision)update(incoming);
    }
    catch(error){tell(error.message);}
  };
  // Refresh only the public summary. An open editor keeps its original
  // revision and cannot silently overwrite a concurrent edit.
  ctx.onChange('cycle',reload);
  root.append(group('pf-record-layout',update(plan),history));
  return root;
}
function metricPair(parent,label,value) {
  const pair=el('div');pair.append(el('dt','',label),el('dd','',value));parent.append(pair);return pair;
}
function loadoutIcon(catalog,kind,id,category,size,cls=''){
  const record=catalog[kind]?.get(String(id));
  const name=record?.name||String(id),label=category+' · '+name;
  const node=imageIcon(catalogIcon(kind,id),label,size,cls);
  if(record){
    node.tabIndex=-1;node.setAttribute('role','img');node.setAttribute('aria-label',label);
    describeAsset(node,record,category);
  }
  return node;
}
function itemIcons(p,catalog) {
  const node=el('div','pf-gear');
  const items=Array.isArray(p.items)?p.items.slice(0,6):[];
  for(let i=0;i<6;i++){
    const id=items[i];
    if(id)node.append(loadoutIcon(catalog,'item',id,'装备',24));
    else {const emptySlot=el('span','pf-empty-slot','·');emptySlot.title='无装备记录';node.append(emptySlot);}
  }
  if(p.trinket)node.append(loadoutIcon(catalog,'item',p.trinket,'饰品',24,'pf-trinket'));
  else {const missing=el('span','pf-empty-slot pf-trinket','—');missing.title='饰品未知';node.append(missing);}
  return node;
}
function playerCard(p,selfTeam,selfRole,catalog,opponent) {
  if(!p)return group('pf-player pf-absent',empty('此位置暂无已确认的参赛者。'));
  const card=el('div','pf-player'+(p.isSelf?' pf-player-self':''));
  card.dataset.team=p.team;
  const markers=[];
  if(p.isSelf)markers.push('本人');
  else if(selfTeam && selfRole && p.team!==selfTeam && p.role===selfRole)markers.push('对位');
  if(p.autofill)markers.push('补位');
  const head=group('pf-player-name',el('strong','',p.name||'召唤师未知'),el('small','',heroName(p.champion)));
  const title=group('pf-player-title',portrait(p.champion,40),head);
  if(markers.length) title.append(el('span','pf-marker',markers.join(' · ')));
  const kdas=kda(p,'span','pf-player-kda');
  kdas.title='击杀 / 死亡 / 助攻';title.append(kdas);
  const stats=el('dl','pf-player-stats');
  const damage=metricPair(stats,'伤害',shown(p.damage));
  if([p.damage,opponent?.damage].every(value=>Number.isFinite(value)&&value>=0)&&p.damage+opponent.damage>0){
    const share=p.damage/(p.damage+opponent.damage)*100;
    damage.className='pf-damage-share';damage.style.setProperty('--share',share+'%');
    damage.title='占双方同位置英雄总伤害的 '+shown(share,1)+'%';
    if(phone.matches)damage.append(el('small','pf-share-ratio','同位置占比 '+shown(share,1,'%')));
  }
  metricPair(stats,'经济',shown(p.gold));metricPair(stats,'补刀',shown(p.cs));
  const runes=el('div','pf-perks');
  const records=[['rune',p.keystone,'基石'],['rune',p.secondary,'副系'],...Array.from({length:2},(_,i)=>['spell',p.spells?.[i],'技能'])];
  for(const [kind,id,label] of records){
    if(id)runes.append(loadoutIcon(catalog,kind,id,label,21));
    else {const missing=el('span','pf-empty-slot','—');missing.title=label+'未知';runes.append(missing);}
  }
  const loadout=group('pf-loadout',itemIcons(p,catalog),runes);
  const assets=[...loadout.querySelectorAll('[data-asset-preview]')];
  if(assets.length){
    loadout.setAttribute('role','group');
    loadout.setAttribute('aria-label',heroName(p.champion)+'的装备、符文和技能，可用左右方向键查看');
    assets[0].tabIndex=0;
    loadout.addEventListener('focusin',event=>{
      for(const asset of assets)asset.tabIndex=asset===event.target?0:-1;
    });
    loadout.addEventListener('keydown',event=>{
      const i=assets.indexOf(event.target);
      const index={ArrowRight:i+1,ArrowLeft:i-1,Home:0,End:assets.length-1}[event.key];
      if(i<0||index===undefined)return;
      event.preventDefault();assets[Math.max(0,Math.min(index,assets.length-1))].focus();
    });
  }
  card.append(title,stats,loadout);return card;
}
function scoreboard(m,catalog) {
  const node=panel('pf-scoreboard','双方阵容');
  const names=group('pf-sides',el('h3','pf-side-blue','蓝色方'),el('span','','位置'),el('h3','pf-side-red','红色方'));
  node.append(names);
  const lineup=m.participants||[];
  const selfRole=lineup.find(p=>p.isSelf)?.role;
  for(const lane of positions) {
    const team=side=>lineup.find(p=>p.team===side && p.role===lane);
    const blue=team('blue'),red=team('red');
    node.append(group('pf-lane-pair',playerCard(blue,m.selfTeam,selfRole,catalog,red),el('span','pf-lane',lane),playerCard(red,m.selfTeam,selfRole,catalog,blue)));
  }
  const unknown=lineup.filter(p=>!positions.includes(p.role)||!['blue','red'].includes(p.team));
  if(unknown.length) {
    node.append(el('h3','pf-unassigned','队伍或位置待确认'));
    for(const p of unknown)node.append(playerCard(p,m.selfTeam,selfRole,catalog));
  }
  return node;
}
export function matchDetail(ctx,catalog,reviews,m) {
  const root=el('div','pf-root pf-match');root.dataset.skin=ctx.theme;
  root.append(readLink('/matches','← 排位记录','pf-back'));
  if(!m){root.append(empty('当前游戏档案下找不到这场对局。'));return root;}
  const hero=panel('pf-match-head',heroName(m.champion)+' · '+(m.role||'位置未知'),badge(m));
  const line=group('pf-match-lead',portrait(m.champion,68),group('pf-lead-score',kda(m,'strong',''),el('small','','击杀 / 死亡 / 助攻')));
  const meta=el('dl','pf-meta');
  const self=m.participants?.find(p=>p.isSelf);
  for(const [label,value] of Object.entries({'账号':self?.name||ctx.profile.gameName,'大区':ctx.profile.regionLabel||m.region,'比赛 ID':m.gameId,'对局时间':stamp(m.time),'模式':m.queue||(m.queueId===420?'单双排':'—'),'时长':duration(m.duration),'版本':m.version,'赛季':m.season,'补位':m.autofill==null?'—':m.autofill?'是':'否','个人伤害':shown(m.damage),'团队英雄伤害':shown(m.teamDamage),'个人经济':shown(m.gold),'补刀':shown(m.cs)}))metricPair(meta,label,value??'—');
  const settlement=readSettlement(m);
  metricPair(meta,'本场结算',settlement?signedLP(settlement.lp)+' LP · '+settlement.source:'—');
  hero.append(line,meta);
  if(m.version!==CATALOG_VERSION)hero.append(el('p','pf-note','图标与名称来自 '+CATALOG_VERSION+' 资料库。本场历史版本的装备与符文属性暂无资料。'));
  const linked=completedReviews(m,reviews);
  const related=el('details','pf-panel pf-related');
  const summary=el('summary','pf-review-toggle');
  summary.append(el('h2','','关联复盘'),el('small','pf-review-count',linked.length+' 篇'));
  const articles=el('div','pf-review-list');
  if(linked.length)for(const r of linked)articles.append(readLink('/review/'+encodeURIComponent(r.id),r.title+' ↗','pf-review-link'));
  else articles.append(empty('这场对局尚无已完成的复盘。'));
  related.append(summary,articles);
  root.append(group('pf-detail-layout',hero,scoreboard(m,catalog),related));
  arrangeMatch(root);
  bindAssetPreviews(root,ctx.onCleanup);return root;
}
