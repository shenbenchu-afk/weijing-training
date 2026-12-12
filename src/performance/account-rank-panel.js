import {chartSteps} from '../mobile/performance.js';
import {el,group,svg,readLink,shown,stamp,rankText,makeTable,choice} from './elements.js';
import {rankScore,signedLP} from './service.js';
import {gameAwards,rankComment} from './rank-panel.js';

let nextId=0;

// LP resets at a division boundary. When observations cross that boundary,
// compare their rank scores against the first observation in this window.
function snapshotChart(snapshots,state) {
  const points=snapshots.map(snapshot=>({snapshot,score:rankScore(snapshot),time:Date.parse(snapshot.time)}))
    .filter(point=>Number.isFinite(point.score) && Number.isFinite(point.time));
  const chart=el('div','dt-r-chart pf-rank-curve');
  if (!points.length) {
    chart.append(el('p','dt-r-empty','这个赛季尚无段位快照。'));
    return chart;
  }
  const first=points[0],last=points.at(-1);
  const divisionBase=first.score-first.snapshot.lp;
  const localLP=points.every(p=>p.score-p.snapshot.lp===divisionBase);
  const base=localLP ? divisionBase : first.score;
  const values=points.map(p=>p.score-base);
  const minimum=Math.min(...values),maximum=Math.max(...values);
  const roughStep=Math.max(1,(maximum-minimum)/3,Math.max(Math.abs(minimum),Math.abs(maximum))*Number.EPSILON*4);
  const power=10**Math.floor(Math.log10(roughStep));
  const step=[1,2,5,10].find(n=>n*power>=roughStep)*power;
  let low=Math.floor(minimum/step)*step,high=Math.ceil(maximum/step)*step;
  if (low===high) {
    if (!localLP || low>0) low-=step;
    high+=step;
  }
  const caption=el('div','dt-r-chart-label');
  caption.append(el('span','',localLP?'快照胜点（LP）':'相对首条快照（LP）'));
  if(points.length>1)caption.append(el('span','','区间净变动 '+signedLP(last.score-first.score)+' LP'));
  const plot=svg('svg',{viewBox:'0 0 470 147',class:'dt-r-plot',role:'group','aria-label':'段位积分走势，使用左右方向键查看相邻快照'});
  const left=50,right=449,top=14,bottom=116;
  let axis=state.rankAxis||'node';
  const y=value=>bottom-(value-low)/(high-low)*(bottom-top);
  const x=(p,i)=>points.length===1?(left+right)/2:axis==='node'||last.time===first.time
    ?left+i/(points.length-1)*(right-left):left+(p.time-first.time)/(last.time-first.time)*(right-left);
  const tickCount=Math.round((high-low)/step);
  for(let tick=0;tick<=tickCount;tick++) {
    const value=low+tick*step;
    const row=y(value);
    plot.append(svg('line',{x1:left,y1:row,x2:right,y2:row,class:'dt-r-rule'}),
      svg('text',{x:left-8,y:row+4,'text-anchor':'end'},String(value)));
  }
  const sameDay=stamp(first.snapshot.time).slice(0,10)===stamp(last.snapshot.time).slice(0,10);
  const timeLabel=p=>sameDay ? stamp(p.snapshot.time).slice(-5) : stamp(p.snapshot.time,true).slice(0,5);
  plot.append(svg('text',{x:x(first,0),y:139,'text-anchor':points.length===1?'middle':'start'},timeLabel(first)));
  if (points.length>1)plot.append(svg('text',{x:right,y:139,'text-anchor':'end'},timeLabel(last)));
  const poly=svg('polyline',{class:'dt-r-line'});
  if(points.length>1)plot.append(poly);
  const cursor=svg('line',{class:'dt-r-cursor','aria-hidden':'true',y2:bottom});
  plot.append(cursor);

  const readout=el('div','dt-r-readout');
  const steps=chartSteps(readout,points.length,select,'节点');
  const markers=[],controls=[];
  let selected=-1;
  function select(index) {
    if(index===selected) return;
    if(markers[selected]) {
      markers[selected].setAttribute('aria-pressed','false');
      markers[selected].setAttribute('tabindex','-1');
    }
    controls[selected]?.setAttribute('aria-pressed','false');
    selected=index;
    steps?.sync(index);
    moveCursor();
    markers[index].setAttribute('aria-pressed','true');
    markers[index].setAttribute('tabindex','0');
    controls[index]?.setAttribute('aria-pressed','true');
    const s=points[index].snapshot,time=el('time','',stamp(s.time));
    time.dateTime=s.time;
    readout.replaceChildren(time,el('strong','',rankText(s)+' · '+shown(s.lp)+' LP'));
    if(index>0)readout.append(el('span','','较上一节点 '+signedLP(points[index].score-points[index-1].score)+' LP'));
    if(s.matchId) readout.append(readLink('/match/'+s.matchId,'查看该场 ↗'));
  }
  points.forEach((p,i)=>{
    const cx=x(p,i),cy=y(values[i]);
    const description=stamp(p.snapshot.time)+'，'+rankText(p.snapshot)+' '+shown(p.snapshot.lp)+' LP';
    const point=svg('g',{class:'dt-r-point',role:'button',tabindex:'-1','aria-label':description,'aria-pressed':'false'});
    point.append(svg('rect',{y:top,height:bottom-top,fill:'transparent',class:'dt-observation-hit','aria-hidden':'true'}),
      svg('circle',{cx,cy,r:10,fill:'transparent'}),svg('circle',{cx,cy,r:3.2,class:'dt-r-dot'}));
    for(const event of ['click','focus','mouseenter']) point.addEventListener(event,()=>select(i));
    point.addEventListener('keydown',event=>{
      const next={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:points.length-1,Enter:i,' ':i}[event.key];
      if (next===undefined) return;
      event.preventDefault();
      const target=Math.max(0,Math.min(points.length-1,next));
      select(target);markers[target].focus();
    });
    markers.push(point);plot.append(point);
  });
  function moveCursor(){
    const cx=x(points[selected],selected);
    cursor.setAttribute('x1',cx);cursor.setAttribute('x2',cx);
    cursor.setAttribute('y1',y(values[selected]));
  }
  const details=el('details','dt-r-nodes'),list=el('summary','','历史节点 · '+points.length+' 条');
  details.append(list);
  details.addEventListener('toggle',()=>{
    if(!details.open||controls.length)return;
    const rows=points.map(({snapshot:s},i)=>{
      const b=el('button','dt-node-button',stamp(s.time));b.type='button';b.setAttribute('aria-label','定位到 '+stamp(s.time));
      b.setAttribute('aria-pressed',String(selected===i));
      b.onclick=()=>{select(i);markers[i].focus({preventScroll:true});};controls.push(b);
      return [b,rankText(s),shown(s.lp)+' LP'];
    }).reverse();
    details.append(makeTable(['记录时间','段位','胜点'],rows));
  });
  select(points.length-1);
  function arrange(mode){
    axis=state.rankAxis=mode;
    poly.setAttribute('points',points.map((p,i)=>x(p,i)+','+y(values[i])).join(' '));
    markers.forEach((g,i)=>{
      const cx=x(points[i],i);
      const start=i?(x(points[i-1],i-1)+cx)/2:left;
      const end=i+1<points.length?(cx+x(points[i+1],i+1))/2:right;
      const hit=g.querySelector('rect');hit.setAttribute('x',start);hit.setAttribute('width',end-start);
      g.querySelectorAll('circle').forEach(dot=>dot.setAttribute('cx',cx));
    });
    moveCursor();
  }
  if(points.length>2)caption.append(choice('横轴',[['node','按历史节点'],['date','按实际日期']],axis,arrange));
  arrange(axis);chart.append(caption,plot,steps?.node||readout,details);
  return chart;
}

function seasonChart(report,state){
  const seasons=[...new Set([report.season,...report.snapshots.keys()])].sort((a,b)=>b.localeCompare(a,undefined,{numeric:true}));
  const season=seasons.includes(state.snapshotSeason)?state.snapshotSeason:report.season;
  const pane=group('dt-r-season'),figure=group('dt-season-figure',snapshotChart(report.snapshots.get(season)||[],state));
  if(seasons.length>1)pane.append(choice('快照赛季',seasons.map(s=>[s,s+' 赛季']),season,s=>{
    state.snapshotSeason=s;figure.replaceChildren(snapshotChart(report.snapshots.get(s)||[],state));
  }));
  pane.append(figure);return pane;
}

export function accountRankPanel(report,state={}) {
  const ranked=report.ranked;
  const root=el('section','dt-rank pf-rank-panel');
  const heading=el('header','dt-r-heading');
  const scope=[ranked.region,'全部英雄 · 全部位置'].filter(Boolean);
  heading.append(group('dt-r-titles',el('small','','账号排位分析'),el('h2','','段位积分走势')),el('small','',scope.join(' · ')));
  const definitions=[
    ['curve','积分曲线',()=>seasonChart(report,state)],
    ['games','逐场结算',()=>gameAwards(ranked)]
  ];
  const tabs=el('div','dt-r-tabs');
  tabs.setAttribute('role','tablist');tabs.setAttribute('aria-label','段位积分数据');
  const panels=group('dt-r-pages'),prefix='dt-r-'+(++nextId)+'-';
  const entries=definitions.map(([key,label,render],index)=>{
    const tab=el('button','',label),panel=el('div','dt-r-page');
    tab.type='button';tab.id=prefix+key+'-tab';tab.setAttribute('role','tab');
    panel.id=prefix+key;panel.tabIndex=0;panel.setAttribute('role','tabpanel');panel.setAttribute('aria-labelledby',tab.id);
    tab.setAttribute('aria-controls',panel.id);
    tab.addEventListener('click',()=>activate(index));
    tab.addEventListener('keydown',event=>{
      let next;
      if(event.key==='ArrowRight') next=(index+1)%definitions.length;
      else if(event.key==='ArrowLeft') next=(index+definitions.length-1)%definitions.length;
      else if(event.key==='Home') next=0;
      else if(event.key==='End') next=definitions.length-1;
      else return;
      event.preventDefault();activate(next);entries[next].tab.focus();
    });
    tabs.append(tab);panels.append(panel);
    return {key,tab,panel,render};
  });
  function activate(index) {
    entries.forEach(({tab,panel},i)=>{
      const active=i===index;
      tab.setAttribute('aria-selected',String(active));tab.tabIndex=active?0:-1;panel.hidden=!active;
    });
    const target=entries[index];
    if(!target.panel.firstChild) target.panel.append(target.render());
    state.rankTab=target.key;
  }
  activate(Math.max(0,entries.findIndex(entry=>entry.key===state.rankTab)));
  const verdict=rankComment(ranked,{accountScope:true});
  verdict.querySelector('h3').after(el('small','dt-verdict-scope',report.season+' 赛季 · 最近 '+ranked.points.length+' 场'));
  root.append(heading,group('dt-r-body',group('dt-r-visual',tabs,panels),verdict));
  return root;
}
