import {chartSteps} from '../mobile/performance.js';
import {champions,signedLP} from './service.js';
import {el,empty,group,readLink,shown,stamp} from './elements.js';

export function gameAwards(ranked) {
  const area=el('div','pf-lp-history');
  area.append(el('h3','','逐场加扣 LP'));
  if(!ranked.points.length) {area.append(empty('没有当前范围内的结算。'));return area;}
  const strip=group('pf-lp-strip');
  const output=el('output','pf-lp-readout');
  const max=Math.max(1,...ranked.points.map(p=>Math.abs(p.settlement?.lp || 0)));
  const steps=chartSteps(output,ranked.points.length,i=>select(ranked.points[i],strip.children[i]));
  const select=(point,button)=>{
    steps?.sync(ranked.points.indexOf(point));
    for(const entry of strip.children){
      entry.setAttribute('aria-pressed',String(entry===button));entry.tabIndex=entry===button?0:-1;
    }
    output.replaceChildren(el('span','',stamp(point.time,true)),el('strong','',point.settlement?signedLP(point.settlement.lp)+' LP':'结算缺失'),
      el('span','',[champions[point.champion]||point.champion,point.win===true?'胜利':point.win===false?'失败':'胜负未知',point.settlement?.source].filter(Boolean).join(' · ')),
      readLink('/match/'+point.id,'查看该场 ↗'));
  };
  ranked.points.forEach((p,i)=>{
    const value=p.settlement?.lp;
    const b=el('button','pf-lp-bar');b.type='button';
    b.dataset.sign=value==null?'missing':value>0?'up':value<0?'down':'zero';
    b.style.setProperty('--amount',(value==null?0:Math.abs(value)/max*44)+'%');
    const change=value==null?'结算缺失':signedLP(value)+' LP';
    const label=stamp(p.time)+' · '+(p.win===true?'胜利':p.win===false?'失败':'胜负未知')+' · '+change;
    b.setAttribute('aria-label',label);
    b.setAttribute('aria-pressed','false');
    b.append(el('i'));
    for(const event of ['click','focus','mouseenter'])b.addEventListener(event,()=>select(p,b));
    b.onkeydown=event=>{
      const to={ArrowLeft:i-1,ArrowRight:i+1,Home:0,End:ranked.points.length-1}[event.key];
      if(to===undefined)return;
      event.preventDefault();strip.children[Math.max(0,Math.min(to,strip.children.length-1))].focus();
    };
    strip.append(b);if(i===ranked.points.length-1)select(p,b);
  });
  area.append(strip,steps?.node||output);return area;
}
export function rankComment(r,{accountScope=false}={}) {
  const box=el('section','pf-lp-verdict');box.append(el('h3','','隐藏分点评'),el('p','pf-lp-assessment',r.verdict));
  if(!r.points.length)return box;
  const facts=[];
  if(r.wins.count)facts.push(r.wins.count+' 胜均加 '+shown(r.wins.average,1)+' LP');
  if(r.losses.count)facts.push(r.losses.count+' 负均扣 '+shown(r.losses.average,1)+' LP');
  if(facts.length)box.append(el('p','pf-lp-summary',facts.join('　／　')));
  if(r.net!==null)box.append(el('p','pf-lp-snapshot-net',r.observations.length+' 次段位快照，首末净变动 '+signedLP(r.net)+' LP。'));
  const info=el('details','pf-disclosure pf-rank-evidence');info.append(el('summary','','查看样本与走势'));
  const spread=(entry,label)=>entry.earlier===null?'':label+'从 '+shown(entry.earlier,1)+' 到 '+shown(entry.recent,1)+' LP';
  const movement=[spread(r.wins,'胜场平均加分'),spread(r.losses,'败场平均扣分')].filter(Boolean);
  if(movement.length)info.append(el('p','','同类结算按时间比较前后两组，'+movement.join('，')+'。'));
  const allied=r.lobby.allies,enemy=r.lobby.opponents;
  if(allied||enemy)info.append(el('p','','当场段位样本包括'+[
    allied?'队友 '+allied.count+' 人次，'+allied.range:'',
    enemy?'对手 '+enemy.count+' 人次，'+enemy.range:''
  ].filter(Boolean).join('，以及')+'。阵容段位仅作辅助参考。'));
  else info.append(el('p','','所选对局没有可用的队友或对手段位。'));
  info.append(el('p','',(accountScope?'取账号本赛季最近的单双排，最多 20 场。':'本次筛选中，本赛季最多取最近 20 场。')+r.known+' / '+r.points.length+' 场有来源明确的单场结算，特殊结算不参与胜负均值。'),
    el('p','','胜负各有至少 3 场常规结算，并覆盖至少一半所选对局时，才给出方向判断。均值差小于 3 LP 时描述为接近。隐藏分倾向由公开结算推测，游戏未提供精确 MMR。'));
  box.append(info);return box;
}
