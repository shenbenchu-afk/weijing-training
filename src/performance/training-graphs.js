import {chartSteps} from '../mobile/performance.js';
import {metrics,normalized,champions} from './service.js';
import {el,group,svg,shown,stamp,readLink} from './elements.js';

const format=(value,m)=>shown(value,m.decimals,m.unit);
const point=(i,r)=>[214+Math.sin(i*Math.PI/4)*r,134-Math.cos(i*Math.PI/4)*r];
const coordinates=points=>points.map(p=>p.join(',')).join(' ');

const inks={
  self:['#942958','none'],'rank-platinum':['#26726d','7 3'],'rank-emerald':['#547727','2 3'],
  'rank-diamond':['#5264ad','4 2'],'rank-master':['#87529a','8 2 2 2'],
  'rank-grandmaster':['#aa4d32','2 2 6 2'],'rank-challenger':['#8b641a','10 4'],history:['#246985','3 2 1 2']
};
export function seriesInk(node,id){
  const [color,dash]=inks[id];
  node.style.setProperty('--series-color','var(--dt-series-'+id+', '+color+')');node.style.setProperty('--series-dash',dash);
  return node;
}
// The eight ends of the dial coincide with the axis maxima. Each sheet
// uses its own register marks, with no change to the statistical scale.
function registerMarks(skin) {
  const group=svg('g',{class:'dt-dial-register','aria-hidden':'true'});
  if(skin==='star') {
    group.append(svg('circle',{cx:214,cy:134,r:96,class:'dt-orbit'}));
  }
  const tip={
    project:'M 0 -96 V -90 M -5 -93 H -3 M 3 -93 H 5',
    arena:'M -10 -87 L 0 -92 L 10 -87 M 0 -97 V -93',
    dream:'M -7 -90 Q -2 -90 0 -96 Q 2 -90 7 -90 Q 2 -90 0 -86 Q -2 -90 -7 -90 Z',
    star:'M 0 -99 L 2 -96 L 0 -93 L -2 -96 Z',
    'minimal-light':'M 0 -95 V -90',
    'minimal-dark':'M -3 -93 H 3'
  }[skin];
  if(tip)for(let i=0;i<8;i++){
    group.append(svg('path',{d:tip,transform:'translate(214 134) rotate('+i*45+')'}));
  }
  return group;
}
// Only the foreground values change when the user inspects a comparison.
// The grid, axis ranges and polygons below it always use the same samples.
export function readDial(chart,series){
  chart.querySelectorAll('.dt-dial-value').forEach((value,i)=>{
    const metric=metrics[i];
    value.textContent=format(series.values[metric.id],metric);
  });
}
export function abilityDial(selected,skin,expanded=false) {
  const labeled=expanded ? selected[0] : selected.find(s=>s.id==='self');
  const chart=svg('svg',{viewBox:expanded?'37 -4 354 280':'0 0 428 267',class:'dt-dial','aria-label':'八维能力雷达图。已选对象：'+(selected.map(s=>s.label).join('、')||'无')+'。数值见能力对比明细。',role:'img'});
  const atRadius=r=>metrics.map((_,i)=>point(i,r));
  chart.append(svg('polygon',{points:coordinates(atRadius(90)),class:'dt-grid-wash'}));
  for(const r of [22.5,45,67.5,90]) chart.append(svg('polygon',{points:coordinates(atRadius(r)),class:'dt-rings'+(r===90?' dt-rim':'')}));
  chart.append(registerMarks(skin));
  for(const [i,m] of metrics.entries()) {
    const [x,y]=point(i,90),[lx,ly]=point(i,106);
    chart.append(svg('line',{x1:214,y1:134,x2:x,y2:y,class:'dt-spoke'}));
    const anchor=i===0||i===4?'middle':i<4?'start':'end';
    const top=ly+(i===0?-9:i===4?7:-4);
    chart.append(svg('text',{x:lx,y:top,'text-anchor':anchor,class:'dt-dial-label'},m.short));
    if(labeled)chart.append(svg('text',{x:lx,y:top+16,'text-anchor':anchor,class:'dt-dial-value'},format(labeled.values[m.id],m)));
  }
  for(const s of [...selected].reverse()) {
    const trace=seriesInk(svg('g',{class:'dt-trace dt-trace-'+s.id,'data-series':s.id}),s.id);
    const coords=metrics.map((m,i)=>{const n=normalized(s.values[m.id],m);return n===null?null:point(i,n*90);});
    if(coords.every(Boolean)) trace.append(svg('polygon',{points:coordinates(coords)}));
    else coords.forEach((p,i)=>{const next=coords[(i+1)%8];if(p&&next)trace.append(svg('line',{x1:p[0],y1:p[1],x2:next[0],y2:next[1]}));});
    coords.forEach((p,i)=>{if(p){const dot=svg('circle',{cx:p[0],cy:p[1],r:s.id==='self'?3.1:2.3});dot.append(svg('title',{},s.label+' · '+metrics[i].short+' '+format(s.values[metrics[i].id],metrics[i])));trace.append(dot);}});
    chart.append(trace);
  }
  return chart;
}

export function metricLine(matches,m) {
  const data=[...matches].reverse().map(game=>({game,v:game.values[m.id]}));
  const valid=data.map((p,i)=>Number.isFinite(p.v)?i:-1).filter(i=>i>=0);
  if(!valid.length) return el('p','dt-graph-empty','所选对局没有可用的'+m.short+'数据。');
  let low=Math.min(...valid.map(i=>data[i].v)),high=Math.max(...valid.map(i=>data[i].v));
  if(high===low){const step=Math.max(Math.abs(low)*.1,Math.pow(10,-m.decimals));low=Math.max(0,low-step);high+=step;}
  const left=82,right=447,top=16,bottom=172;
  const x=i=>data.length===1?(right+left)/2:left+(right-left)*i/(data.length-1);
  const y=n=>bottom-(n-low)/(high-low)*(bottom-top);
  const plot=svg('svg',{viewBox:'0 0 460 202',role:'group','aria-label':m.short+'逐场趋势。可用左右方向键切换对局。',class:'dt-metric-line'});
  for(const ratio of [0,.5,1]) {
    const py=top+ratio*(bottom-top);
    plot.append(svg('line',{x1:left,x2:right,y1:py,y2:py,class:'dt-guide'}),
      svg('text',{x:left-8,y:py+4,'text-anchor':'end',class:'dt-tick'},shown(high-ratio*(high-low),m.decimals)));
  }
  if(data.length>1)plot.append(svg('text',{x:left,y:196,class:'dt-tick'},'第 '+data.length+' 场'));
  plot.append(svg('text',{x:data.length>1?right:(left+right)/2,y:196,'text-anchor':data.length>1?'end':'middle',class:'dt-tick'},'最近 · 第 1 场'));
  let run=[];
  function flush(){if(run.length>1){const points=coordinates(run);plot.append(svg('polygon',{points:points+' '+run.at(-1)[0]+','+bottom+' '+run[0][0]+','+bottom,class:'dt-line-wash'}),svg('polyline',{points,class:'dt-line-ink'}));}run=[];}
  data.forEach((p,i)=>{if(Number.isFinite(p.v))run.push([x(i),y(p.v)]);else flush();});flush();
  // This vertical rule follows the active observation. It stays behind
  // all interactive marks so nearby points keep their full hit areas.
  const cursor=svg('line',{class:'dt-time-cursor','aria-hidden':'true'});
  plot.append(cursor);
  const out=el('div','dt-game-readout');
  const steps=chartSteps(out,valid.length,index=>select(valid[index]));
  const markers=new Map();
  let active=-1;
  const indices=new Map(valid.map((i,n)=>[i,n]));
  function select(i){
    if(active===i)return;
    const previous=markers.get(active),current=markers.get(i);
    previous?.setAttribute('aria-pressed','false');previous?.setAttribute('tabindex','-1');
    current.setAttribute('aria-pressed','true');current.setAttribute('tabindex','0');
    active=i;
    steps?.sync(indices.get(i));
    const {game,v}=data[i];
    cursor.setAttribute('x1',x(i));cursor.setAttribute('x2',x(i));
    cursor.setAttribute('y1',y(v));cursor.setAttribute('y2',bottom);
    out.replaceChildren(el('time','',stamp(game.time,true)),el('strong','',(champions[game.champion]||game.champion)+' · '+format(v,m)),readLink('/match/'+game.id,'查看该场 ↗'));
  }
  for(const [idx,i] of valid.entries()) {
    const p=data[i],g=svg('g',{class:'dt-line-point',role:'button',tabindex:'-1','aria-pressed':'false','aria-label':stamp(p.game.time)+' '+m.short+' '+format(p.v,m)});
    const start=data.length===1?left:Math.max(left,x(i-.5));
    const end=data.length===1?right:Math.min(right,x(i+.5));
    g.append(svg('rect',{x:start,y:top,width:end-start,height:bottom-top,fill:'transparent',class:'dt-observation-hit','aria-hidden':'true'}),
      svg('circle',{cx:x(i),cy:y(p.v),r:Math.min(11,Math.max(4,195/data.length)),fill:'transparent'}),
      svg('circle',{cx:x(i),cy:y(p.v),r:6.4,class:'dt-current-rim','aria-hidden':'true'}),
      svg('circle',{cx:x(i),cy:y(p.v),r:valid.length>35?1.8:3.4,class:'dt-dot'}));
    for(const ev of ['focus','click','mouseenter'])g.addEventListener(ev,()=>select(i));
    g.addEventListener('keydown',e=>{const next={ArrowLeft:Math.max(0,idx-1),ArrowRight:Math.min(valid.length-1,idx+1),Home:0,End:valid.length-1}[e.key];if(next!==undefined){e.preventDefault();markers.get(valid[next]).focus();}else if(e.key==='Enter'||e.key===' '){e.preventDefault();select(i);}});
    markers.set(i,g);plot.append(g);
  }
  select(valid.at(-1));
  return group('dt-line-figure',plot,steps?.node||out);
}
