import {champions,metrics} from './service.js';
import {rankNames} from '../shared/definitions.mjs';
import {metricMap} from '../shared/stats.mjs';
import * as reports from '../gateway/stats-client.mjs';
import {filterFields} from './training-filters.js';
import {abilityDial,metricLine,seriesInk} from './training-graphs.js';
import {abilityFocus} from './ability-focus.js';
import {accountRankPanel} from './account-rank-panel.js';
import {el,group,svg,shown,stamp,rankText,choice} from './elements.js';
import {icon,btn,tell} from '../ui.js';
import {phone} from '../mobile/viewport.js';
import {arrangeTraining,dialDetails} from '../mobile/performance.js';

const views=new Map();
const initial=()=>({range:'10',hero:'all',position:'all',metric:'kda',selected:new Set(['self','rank-platinum','rank-challenger']),intervals:new Map()});
const format=(v,m)=>shown(v,m.decimals,m.unit);
function cover(ctx,account) {
  const {profile}=ctx,{total=0,known=0,wins=0,current:rank}=account;
  const section=el('section','dt-cover pf-overview');
  section.setAttribute('aria-labelledby','dt-cover-title');
  const title=el('h2','','排位概况');title.id='dt-cover-title';
  const identity=group('dt-cover-caption',title,el('span','',(profile.regionLabel||profile.region)+' · '+profile.gameName));
  const stats=el('dl','dt-account-stats');
  for(const [label,value,unit,sub] of [
    ['当前段位',rank?rankText(rank):'—',rank?rank.lp+' LP':'',rank?'':'暂无段位记录'],
    ['赛季场次',shown(total),'场',''],
    ['赛季胜率',known?shown(wins/known*100,1):'—',known?'%':'',known?wins+' 胜 · '+(known-wins)+' 负':'']]){
    const cell=el('div','dt-stat'),dd=el('dd');dd.append(el('strong','',value),el('span','',unit));
    cell.append(el('dt','',label),dd);if(sub)cell.append(el('small','',sub));stats.append(cell);
  }
  const info=group('dt-cover-info',group('dt-cover-meta',el('span','',ctx.account?profile.season+' 赛季 · 单双排':'国服单双排')),identity,stats);
  const art=group('dt-cover-art');art.setAttribute('aria-hidden','true');
  const emblem=el('span','dt-emblem');emblem.setAttribute('aria-hidden','true');
  section.append(emblem,info,art);return section;
}

function historyEditor(apply){
  const form=el('form','dt-history-control'),fields=group('dt-history-fields');
  const input=(label)=>{
    const wrap=el('label'),n=el('input');n.type='number';n.min='1';n.max='100';n.step='1';n.required=true;n.inputMode='numeric';
    wrap.append(el('span','',label),n);fields.append(wrap);return n;
  };
  const start=input('起始场次'),end=input('结束场次'),button=el('button','dt-apply','应用区间');
  button.type='submit';fields.append(button);
  const result=el('p','dt-history-result');result.setAttribute('role','status');
  form.append(fields,result);form.hidden=true;
  function validate(){
    end.setCustomValidity(start.valueAsNumber>end.valueAsNumber?'结束场次不能小于起始场次。':'');
  }
  for(const n of [start,end])n.addEventListener('input',validate);
  form.onsubmit=e=>{e.preventDefault();validate();if(form.reportValidity())apply(start.valueAsNumber,end.valueAsNumber);};
  function sync(report){
    const r=report.historyRange,n=r.availableCount,s=report.series.find(x=>x.id==='history');
    for(const f of [start,end]){f.max=String(Math.max(1,n));f.disabled=!n;f.setCustomValidity('');}
    button.disabled=!n;
    start.value=n?String(r.actualStart):'';end.value=n?String(r.actualEnd):'';
    result.replaceChildren();
    if(!n){result.textContent='当前英雄和位置没有可用的历史对局。有效样本 0 场。';return;}
    result.append('最近一场为第 1 场，可选 1～'+n+'。',el('span','dt-history-taken','已取第 '+r.actualStart+'～'+r.actualEnd+' 场，共 '+s.sampleCount+' 场。'));
    if(s.period){
      const time=iso=>{const t=el('time','',stamp(iso));t.dateTime=iso;return t;};
      result.append(el('br'),'北京时间 ',time(s.period.start),' 至 ',time(s.period.end),'。');
    }
    result.append(el('span','dt-history-valid',' 有效样本 '+s.validCount+' / '+s.sampleCount+' 场。'));
    if(Object.values(s.counts).some(x=>x!==s.sampleCount))result.append(' 各项有效场数见明细。');
  }
  return {form,sync};
}
function method(){
  const box=el('details','dt-method');
  box.append(el('summary','','指标口径与数据来源'),el('p','','每项取有效对局的逐场均值。KDA 为击杀与助攻之和除以死亡数，分母最低为 1。分均指标按实际对局时长计算。伤害占比以团队伤害为分母，伤害转化率以个人经济为分母。'),
    el('p','','八轴上限依次为 8、1300、12、620、45%、340%、12 和 25。生存能力以场均死亡数反向绘制。历史对局先按英雄和位置筛选，再从最近一场向前编号；起止两场都计入。'));
  const source=el('p','dt-source');box.append(source);return {box,source};
}
function swatch(){
  const holder=el('i','dt-swatch'),mark=svg('svg',{viewBox:'0 0 22 8',width:22,height:8,'aria-hidden':'true'});
  mark.append(svg('line',{x1:0,x2:22,y1:4,y2:4,stroke:'var(--series-color)','stroke-width':2.5,'stroke-dasharray':'var(--series-dash)'}));holder.append(mark);return holder;
}
// All skins share these account-scoped filters, applied intervals and selections.
export async function training(ctx,official,decorate){
  const live=!!ctx.account;
  const scope={account:ctx.account,season:ctx.profile.season};
  const previous=views.get(ctx.account);
  const state=previous||initial(),root=el('div','pf-root pf-training dt-work');root.dataset.skin=ctx.theme;
  const filterKey=()=>JSON.stringify([state.hero,state.position]);
  const [historyStart,historyEnd]=state.intervals.get(filterKey())||[1,10];
  const selection=previous?{range:state.range,hero:state.hero,position:state.position,historyStart,historyEnd}:{};
  const [initialRank,initialReport]=live?await Promise.all([
    reports.loadRankReport(scope,{signal:ctx.signal,view:'chart'}),reports.loadComparisonReport({...scope,...selection},{signal:ctx.signal,view:'chart'})
  ]):[];
  for(const {id,name} of official)champions[id]=name;
  views.set(ctx.account,state);
  if(initialReport&&!previous){
    const {range,hero,position,historyStart,historyEnd}=initialReport.filters;
    Object.assign(state,{range,hero,position});
    state.intervals.set(JSON.stringify([hero,position]),[historyStart,historyEnd]);
  }
  const folio=group('dt-folio');
  const filters=group('dt-filter-mount'),count=el('span','dt-count'),toolbar=el('section','dt-toolbar');toolbar.setAttribute('aria-label','能力分析筛选');
  toolbar.append(group('dt-filter-lead',icon('settings',17),el('strong','','能力筛选')),filters,count);
  const message=el('p','dt-no-matches','当前筛选下暂无正式排位记录。');message.setAttribute('role','status');

  const left=el('section','dt-ability'),diagram=el(phone.matches?'div':'button','dt-diagram');
  const keys=el('fieldset','dt-keys'),keyGrid=group('dt-key-grid');keys.append(el('legend','','对比对象'),keyGrid);
  const reason=el('p','dt-reason');reason.setAttribute('role','status');
  const hist=historyEditor((start,end)=>{state.intervals.set(filterKey(),[start,end]);refreshAnalysis();});
  const focus=abilityFocus({section:left,diagram,filters,controls:[keys,hist.form,reason],skin:ctx.theme});
  left.append(group('dt-section-title',el('h2','','八维能力'),focus.trigger),diagram,keys,hist.form,reason);

  const track=el('section','dt-track'),metricChoice=choice('趋势指标',metrics.map(m=>[m.id,m.short]),state.metric,selectMetric);
  const metricName=el('span','dt-metric-name'),metricValue=el('strong','dt-metric-value'),metricSamples=el('small','dt-metric-samples');
  const stat=group('dt-track-stat',group('dt-track-values',metricName,metricValue,metricSamples)),line=group('dt-line-mount');
  track.append(group('dt-section-title',el('h2','','八维逐场趋势'),metricChoice),stat,line);
  const details=el('section','dt-details'),table=el('table','dt-table'),scroll=group('dt-table-scroll',table);
  scroll.tabIndex=0;scroll.setAttribute('role','region');scroll.setAttribute('aria-label','能力对比明细，可横向滚动');
  const empty=el('p','dt-detail-note','请在雷达图下方勾选对比对象。'),differences=el('p','dt-detail-note');
  details.append(group('dt-section-title',el('h2','','能力对比明细'),el('small','','选择指标可切换逐场趋势')),scroll,empty,differences);
  const {box,source}=method();
  const spread=group('dt-spread',left,track);
  folio.append(toolbar,message,spread,details,box);
  const account=initialRank||{snapshots:new Map(),current:null,season:'—',
    ranked:{points:[],verdict:'同步排位战绩后，这里会显示结算分析。'}};
  account.ranked.region=ctx.profile.regionLabel;
  const overview=cover(ctx,account);
  root.append(overview,folio,group('dt-account',accountRankPanel(account,state)),focus.dialog);
  decorate?.({root,cover:overview,spread});
  arrangeTraining(root);
  const showTrend=()=>track.scrollIntoView({block:'start'});
  let report,request;
  if(live&&ctx.can?.('training:write')){
    const save=btn('quiet-action','保存当前筛选为档案默认值',async()=>{
      const {range,hero,position}=state,[historyStart,historyEnd]=state.intervals.get(filterKey())||[1,10];
      save.disabled=true;
      try{
        await ctx.management.saveStatistics({account:ctx.account,hero,position,range,historyStart,historyEnd});
        tell('已保存这个档案的默认统计范围与历史区间。');
        ctx.changed('statistics');
      }catch(error){tell(error.message);}finally{save.disabled=false;}
    });
    box.append(save);
  }
  async function loadReport(signal,provided){
    const saved=state.intervals.get(filterKey());
    if(live){
      const {range,hero,position}=state;
      const query=(historyStart,historyEnd)=>reports.loadComparisonReport({...scope,range,hero,position,historyStart,historyEnd},{signal,view:'chart'});
      let result=provided||await query(...(saved||[1,10]));
      const {availableCount,requestedStart,requestedEnd}=result.historyRange;
      if(availableCount){
        const start=Math.min(requestedStart,availableCount),end=Math.min(requestedEnd,availableCount);
        if(start!==requestedStart)result=await query(start,end);
        if(!signal.aborted)state.intervals.set(filterKey(),[start,end]);
      }
      return result;
    }
    const series=Object.entries({'个人':'self',...rankNames,'历史自己':'history'}).map(([label,id])=>({
      label,id,sampleCount:0,validCount:0,values:metricMap(()=>null),counts:metricMap(()=>0)
    }));
    return {matches:[],series,historyRange:{availableCount:0}};
  }
  function selectMetric(id){
    state.metric=id;metricChoice.querySelector('select').value=id;
    const m=metrics.find(k=>k.id===id),self=report.series[0];
    table.querySelectorAll('button').forEach(b=>b.setAttribute('aria-pressed',String(b.value===id)));
    metricName.textContent=m.short+' · 逐场均值';metricValue.textContent=format(self.values[id],m);
    metricSamples.textContent=self.counts[id]+' / '+report.matches.length+' 场有效';
    line.replaceChildren(metricLine(report.matches,m));
  }
  function renderTable(selected){
    let deltas=[];
    if(selected.length===2&&selected[0].id==='self'){
      const [self,target]=selected;
      deltas=metrics.filter(m=>[self,target].every(s=>Number.isFinite(s.values[m.id])))
        .map(m=>({m,d:self.values[m.id]-target.values[m.id]}))
        .sort((a,b)=>Math.abs(b.d)/b.m.scale-Math.abs(a.d)/a.m.scale).slice(0,2);
      differences.textContent=deltas.length?'按雷达尺度，与'+target.label+'差距最大的是'+deltas.map(({m,d})=>
        (m.id==='survival'?'场均死亡':m.short)+'（'+(d>0?'+':d<0?'−':'')+shown(Math.abs(d),m.decimals)+(m.unit==='%'?' 个百分点':'')+'）').join('、')+'。':'';
    }
    differences.hidden=!deltas.length;
    table.replaceChildren();scroll.hidden=!selected.length;empty.hidden=!!selected.length;if(!selected.length)return;
    const row=table.createTHead().insertRow(),first=el('th','','指标');first.scope='col';row.append(first);
    for(const s of selected){
      const header=seriesInk(el('th',''),s.id);header.scope='col';header.dataset.series=s.id;
      header.append(swatch(),s.label);header.title=s.reference?.source || s.label;row.append(header);
    }
    const body=table.createTBody();
    for(const m of metrics){
      const row=body.insertRow(),th=el('th'),b=el('button','',m.id==='survival'?'生存能力（场均死亡）':m.short);b.type='button';b.value=m.id;b.setAttribute('aria-pressed',String(m.id===state.metric));th.scope='row';th.append(b);row.append(th);
      row.onclick=e=>{
        if(b.contains(e.target)||!window.getSelection()?.toString()){
          selectMetric(m.id);
          if(phone.matches)showTrend();
        }
      };
      for(const s of selected){
        const cell=row.insertCell();cell.dataset.series=s.id;cell.textContent=format(s.values[m.id],m);
        const n=s.counts[m.id];if(n!=null){
          cell.title=n+' 场有效对局';if(s.id==='history'||n!==s.sampleCount)cell.append(el('small','dt-cell-count',' · '+n+' 场'));
        }else cell.title=s.reference?.source||'暂无同口径参照';
      }
    }
  }
  function renderSelection(){
    const selected=report.series.filter(s=>state.selected.has(s.id));
    diagram.replaceChildren(abilityDial(selected,ctx.theme));
    dialDetails(diagram,metrics,selected,selectMetric,showTrend,seriesInk);
    hist.form.hidden=!state.selected.has('history');
    const unavailable=selected.filter(s=>s.id!=='self'&&s.id!=='history'&&!Object.values(s.values).some(Number.isFinite));
    const notes=[];
    if(!selected.length)notes.push('尚未勾选对比对象。');
    if(unavailable.length)notes.push(unavailable.map(s=>s.label).join('、')+'暂无同口径参照。');
    if(selected.some(s=>s.reference&&Object.values(s.values).some(v=>!Number.isFinite(v))))notes.push('参照缺失的指标留空。');
    reason.textContent=notes.join(' ');reason.hidden=!notes.length;
    const refs=[...new Set(selected.map(s=>s.reference).filter(Boolean).map(ref=>[ref.source,ref.scope,ref.region,'版本 '+ref.version,ref.date].join(' · ')))];
    source.textContent=refs.join('；')||'个人和历史数值来自当前档案。无同口径参照时不绘制段位数据。';
    renderTable(selected);
    focus.update(selected,report.matches.length);
  }
  async function refreshAnalysis(provided){
    request?.abort();
    request=new AbortController();
    const signal=ctx.signal?AbortSignal.any([request.signal,ctx.signal]):request.signal;
    const previous=document.activeElement?.getAttribute('aria-label');
    filters.replaceChildren(filterFields(state,official,refreshAnalysis));
    [...filters.querySelectorAll('select')].find(n=>n.getAttribute('aria-label')===previous)?.focus({preventScroll:true});
    count.textContent='统计中…';
    folio.setAttribute('aria-busy','true');
    try{
      const next=await loadReport(signal,provided);
      if(signal.aborted)return;
      report=next;
      hist.sync(report);
    }catch(error){
      if(signal.aborted)return;
      if(!report)throw error;
      count.textContent='更新失败';
      message.hidden=false;message.replaceChildren('未能更新，当前仍显示上次结果。',btn('manage-text','重试',()=>refreshAnalysis()));
      return;
    }finally{if(!signal.aborted)folio.removeAttribute('aria-busy');}
    message.textContent=ctx.account?'当前筛选下暂无正式排位记录。':'尚无游戏档案。同步首场排位后，这里会显示你的训练数据。';
    if(!keyGrid.childElementCount)for(const s of report.series){
      const label=seriesInk(el('label','dt-key'),s.id),check=el('input');check.type='checkbox';check.value=s.id;check.checked=state.selected.has(s.id);
      label.dataset.series=s.id;check.onchange=()=>{if(check.checked)state.selected.add(s.id);else state.selected.delete(s.id);renderSelection();};
      label.append(check,swatch(),el('span','',s.label));keyGrid.append(label);
    }
    count.textContent=report.matches.length+' 场对局';message.hidden=!!report.matches.length;
    renderSelection();selectMetric(state.metric);
  }
  await refreshAnalysis(initialReport);return root;
}
