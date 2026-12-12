import { btn, el, icon } from '../ui.js';
import { svg, shown } from '../performance/elements.js';
import { phone } from './viewport.js';

// Move existing paintings to the two title areas. Keep both plots free of overlapping layers.
export function arrangeTraining(root) {
  if (!phone.matches) return;
  const crest=root.querySelector('.dt-cover-art');
  const heading=root.querySelector('.dt-r-heading');
  const players=root.querySelector('.at-cast');
  if (players) {
    crest.append(players.querySelector('.at-deft'));
    heading.append(players.querySelector('.at-rookie'));
    players.remove();
  }
  const singers=root.querySelector('.dt-stage-cast');
  if (singers) heading.append(singers);
  // The small illustrations below the fold use existing narrow srcset variants.
  for (const image of heading.querySelectorAll('img.paint')) {
    image.sizes='92px';
    image.fetchPriority='low';
  }
  root.querySelector('.dt-ability .dt-section-title').append(el('small','','点选指标查看明细'));
}

// Each wedge includes both the data marks and the label at the end of its axis.
// Even coincident series have one generous target and a complete readout.
export function dialDetails(container,metrics,selected,onPick,onTrend,seriesInk) {
  if (!phone.matches) return;
  const dial=container.querySelector('.dt-dial');
  dial.setAttribute('viewBox','0 -24 428 320');
  if (!selected.length) return;
  const report=el('div','dt-axis-report');
  report.setAttribute('aria-live','polite');
  report.hidden=true;
  container.append(report);
  dial.setAttribute('role','group');
  const zones=[
    '159,-24 269,-24','269,-24 428,-24 428,83','428,83 428,185','428,185 428,296 269,296',
    '269,296 159,296','159,296 0,296 0,185','0,185 0,83','0,83 0,-24 159,-24'
  ];
  const labels=dial.querySelectorAll('.dt-dial-label');
  const readings=dial.querySelectorAll('.dt-dial-value');
  const offsets=[[0,-15],[8,0],[0,0],[8,0],[0,11],[-8,0],[0,0],[-8,0]];
  offsets.forEach(([dx,dy],i)=>{
    for(const text of [labels[i],readings[i]]) {
      if(!text)continue;
      text.setAttribute('x',Number(text.getAttribute('x'))+dx);
      text.setAttribute('y',Number(text.getAttribute('y'))+dy);
    }
  });
  metrics.forEach((m,i)=>{
    const target=svg('polygon',{class:'dt-axis-hit',points:'214,134 '+zones[i],fill:'transparent',
      role:'button',tabindex:0,'aria-label':'对比'+m.label,'aria-pressed':false});
    function choose(){
      const close=target.getAttribute('aria-pressed')==='true';
      dial.querySelectorAll('.dt-axis-hit').forEach((n,j)=>{
        n.setAttribute('aria-pressed',String(!close && i===j));
        labels[j].classList.toggle('dt-chosen',!close && i===j);
      });
      report.hidden=close;
      if (close) return;
      onPick(m.id);
      const jump=btn('dt-axis-jump','逐场趋势',()=>{onPick(m.id);onTrend();});
      jump.append(icon('chevron',16));
      const values=el('dl');
      for(const s of selected) {
        const item=seriesInk(el('div',''),s.id);
        item.append(el('dt','',s.label),el('dd','',shown(s.values[m.id],m.decimals,m.unit)));
        if (s.counts[m.id]!=null) item.lastChild.append(el('small','','有效 '+s.counts[m.id]+' 场'));
        values.append(item);
      }
      report.replaceChildren(el('div','dt-axis-heading',el('strong','',m.label),jump),values);
    }
    target.addEventListener('click',choose);
    target.addEventListener('keydown',e=>{
      if(e.key==='Enter'||e.key===' '){e.preventDefault();choose();}
    });
    dial.append(target);
  });
}

// Dense series can contain 100+ marks. Buttons step between valid observations
// with the same selection function used by the keyboard and ordinary taps.
export function chartSteps(out,count,select,kind='场') {
  if (!phone.matches || count<2) return;
  let current=0;
  function arrow(delta,label,direction){
    const control=btn('dt-step','',()=>select(current+delta),direction);
    control.setAttribute('aria-label',label+kind);
    return control;
  }
  const prev=arrow(-1,'上一','back'),next=arrow(1,'下一','arrow');
  out.setAttribute('aria-live','polite');
  out.setAttribute('aria-atomic','true');
  return {
    node:el('div','dt-steps',prev,out,next),
    sync(index){
      current=index;
      prev.disabled=index===0;
      next.disabled=index===count-1;
    }
  };
}

// Keep the lane order. Team names travel with their loadouts on the stacked sheet.
export function arrangeMatch(root) {
  if(!phone.matches) return;
  const score=root.querySelector('.pf-scoreboard');
  score.before(root.querySelector('.pf-related'));
  score.querySelector('.pf-heading').append(el('small','','点选图标查看详情'));
  const lanes=el('div','pf-lane-links');
  lanes.setAttribute('role','group');
  lanes.setAttribute('aria-label','跳至对应位置');
  score.querySelector('.pf-sides').after(lanes);
  for(const pair of score.querySelectorAll('.pf-lane-pair')){
    const lane=pair.querySelector('.pf-lane');
    lane.tabIndex=-1;
    pair.prepend(lane);
    lanes.append(btn('',lane.textContent,()=>{
      lane.focus({preventScroll:true});
      lane.scrollIntoView({block:'start'});
    }));
  }
  for(const player of score.querySelectorAll('.pf-player[data-team]')) {
    const name=player.querySelector('.pf-player-name small');
    if (['blue','red'].includes(player.dataset.team)) {
      name.prepend(el('span','pf-team-label',player.dataset.team==='blue'?'蓝色方':'红色方'),' · ');
    }
    const loadout=player.querySelector('.pf-loadout');
    if (loadout.hasAttribute('aria-label')) loadout.setAttribute('aria-label',name.textContent+'，点选图标查看装备、符文和技能');
  }
}
