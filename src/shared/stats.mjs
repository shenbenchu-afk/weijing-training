// Shared by the D1 reports and the browser chart renderers.
export const metrics = [
  {id:'kda', label:'KDA', short:'KDA', decimals:2, scale:8},
  {id:'dpm', label:'分均伤害', short:'分均伤害', decimals:1, scale:1300},
  {id:'cspm', label:'分均补刀', short:'分均补刀', decimals:2, scale:12},
  {id:'gpm', label:'分均经济', short:'分均经济', decimals:1, scale:620},
  {id:'share', label:'伤害占比', short:'伤害占比', decimals:1, unit:'%', scale:45},
  {id:'conversion', label:'伤害转化率', short:'伤害转化', decimals:1, unit:'%', scale:340},
  {id:'survival', label:'生存能力（场均死亡）', short:'生存能力', decimals:1, scale:12, inverse:true},
  {id:'ka', label:'场均击杀与助攻', short:'击杀与助攻', decimals:1, scale:25}
];
function ratio(a,b,multiplier=1) {
  return Number.isFinite(a) && Number.isFinite(b) && b>0 ? a/b*multiplier : null;
}
export function singleMetrics(m) {
  const ka=Number.isFinite(m.kills)&&Number.isFinite(m.assists) ? m.kills+m.assists : null;
  const minutes=Number.isFinite(m.duration) ? m.duration/60 : null;
  return {
    kda:ratio(ka,Number.isFinite(m.deaths)?Math.max(1,m.deaths):null),
    dpm:ratio(m.damage,minutes), cspm:ratio(m.cs,minutes), gpm:ratio(m.gold,minutes),
    share:ratio(m.damage,m.teamDamage,100), conversion:ratio(m.damage,m.gold,100),
    survival:Number.isFinite(m.deaths)?m.deaths:null, ka
  };
}
export function normalized(value,metric) {
  if (!Number.isFinite(value)) return null;
  const scaled=Math.max(0,Math.min(1,value/metric.scale));
  return metric.inverse ? 1-scaled : scaled;
}
const rankedFields = ['kills','assists','deaths','damage','teamDamage','gold','cs'];
export const metricMap = fn => Object.fromEntries(metrics.map((metric,index) => [metric.id,fn(metric,index)]));

export function comparisonMetrics(match) {
  const fields={duration:match.duration};
  for (const key of rankedFields) fields[key]=Number.isFinite(match[key]) && match[key]>=0 ? match[key] : null;
  const values=singleMetrics(fields);
  if (values.share>100) values.share=null;
  return values;
}

export function summarizeComparison(matches) {
  const counts=metricMap(() => 0), sums=metricMap(() => 0);
  let validCount=0;
  for (const match of matches) {
    const values=comparisonMetrics(match);
    if(Object.values(values).some(Number.isFinite))validCount++;
    for (const metric of metrics) {
      const value=values[metric.id];
      if (Number.isFinite(value)) {
        counts[metric.id]++;
        sums[metric.id]+=value;
      }
    }
  }
  const values=metricMap(({id:key}) => counts[key] ? sums[key]/counts[key] : null);
  return {values,counts,sampleCount:matches.length,validCount};
}

// A snapshot is an account observation. A settlement is attached to exactly
// one formal game. Never derive the latter from two unrelated observations.
export const ranks=['黑铁','青铜','白银','黄金','铂金','翡翠','钻石','超凡大师','傲世宗师','最强王者'];
const divisions=['IV','III','II','I'];
export function rankScore(s) {
  const tier=ranks.indexOf(s?.rank);
  if(tier<0 || !Number.isInteger(s.lp) || s.lp<0) return null;
  if(tier>=7) return 2800+s.lp;
  const division=divisions.indexOf(s.division);
  return division<0 || s.lp>99 ? null : tier*400+division*100+s.lp;
}
const rankBand=s=>{
  const tier=ranks.indexOf(s?.rank),division=divisions.indexOf(s?.division);
  if(tier<0 || (tier<7 && division<0)) return null;
  return tier>=7 ? 28+tier-7 : tier*4+division;
};
const bandLabel=band=>band>=28 ? ranks[7+band-28] : ranks[Math.floor(band/4)]+' '+divisions[band%4];

const mean=list=>list.length ? list.reduce((s,v)=>s+v,0)/list.length : null;
const num=n=>n.toLocaleString('zh-CN',{maximumFractionDigits:1});


export function readSettlement(match) {
  const entry=match.rankSettlement;
  if(!entry || !Number.isSafeInteger(entry.deltaLP) || typeof entry.source!=='string' || !entry.source.trim()) return null;
  const regular=(entry.kind==null || entry.kind==='regular') &&
    ((match.win===true && entry.deltaLP>0) || (match.win===false && entry.deltaLP<0));
  return {lp:entry.deltaLP,source:entry.source.trim(),regular};
}
function outcomeSeries(points,win) {
  const values=points.filter(p=>p.win===win && p.settlement?.regular).map(p=>Math.abs(p.settlement.lp));
  // Compare the same outcome with the same outcome. A changing win rate alone
  // therefore cannot masquerade as rising win awards or shrinking loss costs.
  const n=Math.floor(values.length/2);
  return {count:values.length,average:mean(values),earlier:n>=2 ? mean(values.slice(0,n)) : null,
    recent:n>=2 ? mean(values.slice(-n)) : null};
}
function lobbyContext(matches) {
  const bands={allies:[],opponents:[]};
  const peers={allies:[],opponents:[]};
  for(const match of matches) {
    if(!['blue','red'].includes(match.selfTeam)) continue;
    const players=Array.isArray(match.participants)?match.participants:[];
    const own=rankBand(players.find(p=>p?.isSelf && p.team===match.selfTeam)?.rankAtMatch);
    for(const player of players) {
      if(!player || player.isSelf || !['blue','red'].includes(player.team)) continue;
      const score=rankBand(player.rankAtMatch);
      if(score===null)continue;
      const side=player.team===match.selfTeam?'allies':'opponents';
      bands[side].push(score);
      if(own!==null)peers[side].push({match:match.id,direction:Math.sign(score-own)});
    }
  }
  const summarize=values=>{
    if(!values.length) return null;
    const low=bandLabel(Math.min(...values)),high=bandLabel(Math.max(...values));
    return {count:values.length,range:low===high?low:low+' 至 '+high};
  };
  // Only repeatable, time-matched observations can corroborate the LP signal.
  // Without the player's own rank *at that match*, ranks remain descriptive.
  function frequentSide(entries) {
    if(entries.length<6 || new Set(entries.map(e=>e.match)).size<3) return null;
    return [-1,0,1].find(d=>entries.filter(e=>e.direction===d).length>=entries.length*2/3) ?? null;
  }
  return {allies:summarize(bands.allies),opponents:summarize(bands.opponents),
    tendency:{allies:frequentSide(peers.allies),opponents:frequentSide(peers.opponents)}};
}
const direction=gap=>Math.abs(gap)<3?0:Math.sign(gap);
function recentDirection(wins,losses) {
  const shift=c=>c.earlier===null?0:c.recent-c.earlier;
  const w=shift(wins),l=shift(losses);
  const win=Math.abs(w)>=2?(w>0?'胜场加分回升':'胜场加分减少'):'';
  const loss=Math.abs(l)>=2?(l>0?'败场扣分加重':'败场扣分减轻'):'';
  if(!win&&!loss)return '';
  if(win && loss && Math.sign(w)===Math.sign(l))return '最近'+win+'，同时'+loss+'，两项走势有分歧。';
  return '最近'+[win,loss].filter(Boolean).join('、')+'。';
}
function corroboration(tendency,signal) {
  const groups=[['allies','队友'],['opponents','对手']].filter(([key])=>tendency[key]===signal).map(([,name])=>name);
  if(!groups.length)return '';
  const relation=signal===0?'和你处在相同小段':signal>0?'高于你当场的段位':'低于你当场的段位';
  return '已知'+groups.join('和')+'也多'+relation+'。';
}
function assessment(count,known,wins,losses,lobby) {
  if(!count) return '当前筛选没有本赛季的单双排对局。';
  if(!known) return '缺少逐场结算记录，暂时无法判断隐藏分倾向。';
  if(!wins.count || !losses.count) {
    if(!wins.count&&!losses.count) return '没有可比较的常规胜负结算，暂时无法判断隐藏分倾向。';
    return '目前只有'+(wins.count?'胜场加分':'败场扣分')+'样本，等两类结算都积累后再判断。';
  }
  if(wins.count<3 || losses.count<3 || (wins.count+losses.count)/count<0.5)
    return '可对照的胜负结算偏少，暂时无法判断隐藏分倾向。';
  const gap=wins.average-losses.average;
  const signal=direction(gap), movement=recentDirection(wins,losses);
  if(movement && wins.recent!==null && losses.recent!==null && signal*direction(wins.recent-losses.recent)<0) {
    return movement+'最近胜场均加 '+num(wins.recent)+' LP、败场均扣 '+num(losses.recent)+' LP，已与整个窗口的加扣方向相反，隐藏分倾向还需观察。';
  }
  const overall=signal===0?'赢一场拿到的分与输一场扣掉的分接近，隐藏分可能与当前段位相近。':signal>0
    ? '近期赢一场平均比输一场多拿 '+num(gap)+' LP，隐藏分可能高于当前段位。'
    : '近期输一场平均比赢一场多扣 '+num(-gap)+' LP，隐藏分可能低于当前段位。';
  return overall+movement+corroboration(lobby.tendency,signal);
}

export function diagnose(newestFirst, current) {
  const recent = newestFirst.slice(0, 20).reverse();
  const points = recent.map(m => ({
    id: m.id, time: m.time, champion: m.champion, win: m.win, settlement: readSettlement(m)
  }));
  const known = points.filter(p => p.settlement).length;
  const wins = outcomeSeries(points, true);
  const losses = outcomeSeries(points, false);
  const lobby = lobbyContext(recent);
  const base = current
    ? '最近记录为' + current.rank + (current.division || '') + ' ' + current.lp + ' LP。'
    : '这个赛季尚无可核对的段位记录。';
  const enough = wins.count >= 3 && losses.count >= 3 && (wins.count + losses.count) >= points.length / 2;
  const note = enough && !current
    ? '可以对照实际胜负加扣分，暂不能与当前段位比较。'
    : assessment(points.length, known, wins, losses, lobby);
  return {
    points, wins, losses, known, lobby, estimateOnly: true,
    verdict: base + note + '判断只依据已有记录，无法获知官方隐藏分。'
  };
}
