// Only validated service input is passed here. All variable SQL arguments
// are bound. The selected columns intentionally exclude raw log payloads.
import {all, fail, stmt} from './common.mjs';
import {
  metrics, metricMap, normalized, comparisonMetrics, summarizeComparison, diagnose, rankScore
} from '../src/shared/stats.mjs';

import {HERO_IDS,rankNames} from '../src/shared/definitions.mjs';
export {rankNames};
const PAGE = 100;
const CHART_PAGE=500;
export function checkRevision(expected,actual) {
  if (expected!==actual) fail(409,'stats_changed','统计期间业务记录发生变化，请重新加载。');
}
const ordinal = 'ORDER BY start_ms DESC, id DESC';
const pool = "('"+HERO_IDS.join("','")+"')";
const fields = ['kills','assists','deaths','damage','gold','cs','teamDamage','patch','win'];
const projection = `id, region, season, start_ms, duration, champion, role,
  ${fields.map(f => "json_extract(data,'$."+f+"') AS "+f).join(', ')}`;
const iso = ms => new Date(ms).toISOString();
const normalize = values => metricMap(metric => normalized(values[metric.id], metric));
const period = (start,end) => start==null ? null : {start:iso(start),end:iso(end)};
function trendPoint(row) {
  const {start_ms, ...match} = row;
  const values = comparisonMetrics(match);
  return {...match, win:match.win === null ? null : !!match.win, version:match.patch,
    time:iso(start_ms), values, normalized:normalize(values)};
}

// The all/season aggregates are computed in D1. Loading an unbounded history
// into one Worker invocation would exceed the memory budget. Each AVG uses
// exactly its own non-null games, matching comparisonMetrics + summarizeComparison.
function summarySql(selection) {
  return `WITH selected AS (${selection}),
    per_game AS (
      SELECT start_ms, duration, patch, season, win,
        (kills + assists)*1.0/max(1,deaths) AS kda,
        damage*60.0/duration AS dpm, cs*60.0/duration AS cspm, gold*60.0/duration AS gpm,
        CASE WHEN damage<=teamDamage THEN damage*100.0/teamDamage END AS share,
        damage*100.0/gold AS conversion, deaths AS survival, kills+assists AS ka
        FROM selected
    )
    SELECT count(*) AS sampleCount, (SELECT revision FROM archive_version WHERE id=1) AS dataRevision,
      count(coalesce(kda,dpm,cspm,gpm,share,conversion,survival,ka)) AS validCount,
      min(start_ms) AS start, max(start_ms + duration*1000) AS end, avg(win)*100 AS winRate,
      CASE WHEN count(patch)=count(*) AND min(patch)=max(patch) THEN min(patch) END AS version,
      CASE WHEN min(season)=max(season) THEN min(season) END AS season,
      ${metrics.map(({id}) => 'avg('+id+') AS '+id+', count('+id+') AS n_'+id).join(', ')}
      FROM per_game`;
}

function personal(row,expectedCount) {
  const {sampleCount,validCount,start,end} = row;
  const values = metricMap(({id}) => row[id]);
  const counts = metricMap(({id}) => row['n_'+id]);
  return {id:'self',label:'个人',group:null,values,normalized:normalize(values),counts,
    sampleCount,validCount,expectedCount,period:period(start,end),reference:null,
    reason:!sampleCount ? '当前筛选没有已结束的单双排。'
      : !validCount ? '样本缺少可计算的指标。'
      : sampleCount < expectedCount ? '可用对局少于当前窗口。' : ''};
}

function historyWindow(history,{historyStart:requestedStart, historyEnd:requestedEnd}) {
  const availableCount = history.length;
  const rows = history.slice(requestedStart-1,requestedEnd);
  const expectedCount = requestedEnd-requestedStart+1;
  const range = {requestedStart, requestedEnd, availableCount,
    actualStart:rows.length ? requestedStart : null,
    actualEnd:rows.length ? Math.min(availableCount,requestedEnd) : null};
  const summary = summarizeComparison(rows);
  const end = rows.length ? Math.max(...rows.map(row=>row.start_ms+row.duration*1000)) : null;
  const series = {id:'history',label:'历史自己',group:null,...summary,expectedCount,
    period:period(rows.at(-1)?.start_ms,end),normalized:normalize(summary.values),reference:null,
    reason:!rows.length ? '所选历史区间没有记录。' : !summary.validCount ? '样本缺少可计算的指标。'
      : rows.length<expectedCount ? '样本不足，按实际覆盖的闭区间计算。' : ''};
  return {range,series,ids:rows.map(r=>r.id)};
}

// A benchmark must apply to the entire current sample. A mix of patches or
// missing version labels leaves all rank series empty, as in the PC report.
async function rankReferences(env,filters,summary,asOf) {
  const {region,hero,position,range} = filters;
  const rows = await all(env,`
    WITH refs AS (
      SELECT id, data, row_number() OVER (
        PARTITION BY json_extract(data,'$.rank')
        ORDER BY CASE WHEN json_extract(data,'$.kind')='external-reference' THEN 1 ELSE 0 END, CASE WHEN json_extract(data,'$.position')=? THEN 0 ELSE 1 END, json_extract(data,'$.date') DESC, json_extract(data,'$.updatedAt') DESC, id DESC
      ) AS seq
      FROM benchmarks
      WHERE json_extract(data,'$.date')<=? AND (
      (coalesce(json_extract(data,'$.kind'),'strict')='strict' AND region=? AND json_extract(data,'$.version')=?
       AND json_extract(data,'$.hero')=? AND json_extract(data,'$.position')=?
       AND (json_extract(data,'$.range') IS NULL OR json_extract(data,'$.range')=?)
       AND (json_extract(data,'$.season') IS NULL OR json_extract(data,'$.season')=?))
      OR (json_extract(data,'$.kind')='external-reference' AND json_extract(data,'$.aggregation')='source-aggregate'
       AND json_extract(data,'$.hero')=? AND (json_extract(data,'$.position')=? OR json_extract(data,'$.position')='all')
       AND (json_extract(data,'$.range') IS NULL OR json_extract(data,'$.range')=?)
       AND (json_extract(data,'$.season') IS NULL OR json_extract(data,'$.season')=?)))
    ) SELECT refs.id, refs.data, v.revision FROM archive_version v
      LEFT JOIN refs ON refs.seq=1 WHERE v.id=1`,
    position, iso(Date.parse(asOf)+8*3600000).slice(0,10), region, summary.version??null, hero, position, range, summary.season??null, hero, position, range, filters.season??null);
  checkRevision(summary.dataRevision,rows[0]?.revision);
  const available = rows.filter(row=>row.id!==null).map(row=>({id:row.id,...JSON.parse(row.data)}));
  return Object.entries(rankNames).map(([group,id])=>{
    const reference = available.find(ref=>ref.rank===group) ?? null;
    const values = reference?.values ?? metricMap(()=>null);
    const reason = reference ? (!Object.values(values).every(Number.isFinite) ? '部分指标缺失。' : '') : !summary.sampleCount ? '当前筛选没有已结束的单双排。'
      : !summary.version ? '版本缺失或跨版本，无法匹配可靠参照。'
      : !reference ? '暂无与本次筛选口径一致的'+group+'基准。'
      : !Object.values(values).every(Number.isFinite) ? '部分指标缺失。' : '';
    return {id,label:group,group,values,normalized:normalize(values),
      counts:reference?.counts ?? metricMap(()=>null),sampleCount:reference?.sampleCount ?? null,
      expectedCount:null,reference,reason};
  });
}

function chartPoint(row){
  return {id:row.id,time:iso(row.start_ms),champion:row.champion,values:comparisonMetrics(row)};
}
export async function statsReport(env,filters,page=1,view) {
  const compact=view==='chart',pageSize=compact?CHART_PAGE:PAGE;
  const {account,region,season,hero,position,range} = filters;
  const now = Date.now();
  let condition = "account=? AND region=? AND duration>0 AND start_ms+duration*1000<=? AND json_extract(data,'$.queueId')=420";
  const args = [account,region,now];
  if (hero==='pool') condition += ' AND champion IN '+pool;
  else if (hero!=='all') { condition+=' AND champion=?'; args.push(hero); }
  if (position!=='all') { condition+=' AND role=?'; args.push(position); }
  const eligible = 'SELECT '+projection+' FROM matches WHERE '+condition;
  const currentArgs = [...args];
  const expectedCount = ['10','20','100'].includes(range) ? Number(range) : null;
  let selection = eligible;
  if (range==='season') { selection += ' AND season=?'; currentArgs.push(season); }
  if (expectedCount) { selection += ' '+ordinal+' LIMIT ?'; currentArgs.push(expectedCount); }
  const points='SELECT * FROM ('+selection+') '+ordinal+' LIMIT ? OFFSET ?';
  // Subsequent chart pages need no repeated averages, rank references or history window.
  if(compact&&page>1){
    const [totals,rows]=await env.DB.batch([
      stmt(env,'SELECT (SELECT revision FROM archive_version WHERE id=1) AS dataRevision,count(*) AS total FROM ('+selection+')',...currentArgs),
      stmt(env,points,...currentArgs,pageSize,(page-1)*pageSize)
    ]);
    return {...totals.results[0],page,pageSize,matches:rows.results.map(chartPoint)};
  }
  const [aggregate,eligiblePage,currentPage] = await env.DB.batch([
    stmt(env,summarySql(selection),...currentArgs),
    stmt(env,eligible+' '+ordinal+' LIMIT 100',...args),
    ...(expectedCount&&page===1?[]:[stmt(env,points,...currentArgs,pageSize,(page-1)*pageSize)])
  ]);
  const row = aggregate.results[0], asOf = iso(now);
  const self = personal(row,expectedCount);
  const history = historyWindow(eligiblePage.results,filters);
  const comparisons = await rankReferences(env,filters,row,asOf);
  const games=currentPage?.results??eligiblePage.results.slice(0,expectedCount);
  return {asOf, dataRevision:row.dataRevision, filters, ...(compact?{}:{metrics}), series:[self,...comparisons,history.series],
    historyRange:history.range, historyIds:history.ids, winRate:row.winRate,
    matches:games.map(compact?chartPoint:trendPoint), page, pageSize, total:self.sampleCount};
}


// An observed account rank is one time point. A documented settlement rank
// can also be plotted, with the game end time explicitly labelled. Never
// create per-game LP deltas from either series or from adjacent snapshots.
const rankNodes = `WITH nodes AS (
  SELECT s.id, s.time, s.data, 'snapshot' AS basis, m.id AS matchId
    FROM snapshots AS s
    LEFT JOIN matches AS m ON m.account=s.account AND m.region=s.region AND m.season=s.season
       AND m.game_id=json_extract(s.data,'$.gameId')
       AND json_extract(m.data,'$.queueId')=420
       AND strftime('%Y-%m-%dT%H:%M:%fZ',(m.start_ms+m.duration*1000)/1000.0,'unixepoch')<=s.time
    WHERE s.account=? AND s.region=? AND s.season=? AND s.time<=?
  UNION ALL
  SELECT id, strftime('%Y-%m-%dT%H:%M:%fZ',(start_ms+duration*1000)/1000.0,'unixepoch'),
    json_extract(data,'$.rankSettlement'), 'gameEnd', id
    FROM matches WHERE account=? AND region=? AND season=? AND start_ms+duration*1000<=?
      AND json_extract(data,'$.queueId')=420
      AND json_extract(data,'$.rankSettlement.rank') IS NOT NULL
      AND json_extract(data,'$.rankSettlement.lp') IS NOT NULL
  ), grouped AS (
    SELECT *, max(basis='snapshot') OVER (
      PARTITION BY coalesce(matchId,id), json_extract(data,'$.rank'),
        json_extract(data,'$.division'), json_extract(data,'$.lp')
    ) AS hasSnapshot FROM nodes
  ), numbered AS (
    SELECT *, count(*) OVER () AS total, row_number() OVER (ORDER BY time DESC, id DESC) AS n
      FROM grouped WHERE basis='snapshot' OR hasSnapshot=0
  )
  SELECT * FROM numbered WHERE n=1 OR n=total OR n BETWEEN ? AND ? ORDER BY n`;

function rankMatch(row) {
  return {id:row.id,time:iso(row.start_ms),champion:row.champion,
    win:row.win===null ? null : !!row.win,rankSettlement:JSON.parse(row.settlement),
    selfTeam:row.selfTeam,participants:row.participants ? JSON.parse(row.participants) : []};
}

export async function rankReport(env,profile,page=1,view) {
  const compact=view==='chart',pageSize=compact?CHART_PAGE:PAGE;
  const {account,region,season} = profile;
  const now = Date.now(), asOf = iso(now);
  const offset = (page-1)*pageSize;
  const args = [account,region,season,now];
  const condition = " FROM matches WHERE account=? AND region=? AND season=? AND start_ms+duration*1000<=? AND json_extract(data,'$.queueId')=420";
  const columns = `SELECT id, start_ms, champion, json_extract(data,'$.win') AS win,
    json_extract(data,'$.rankSettlement') AS settlement`;
  const [summary,points,...history] = await env.DB.batch([
    stmt(env,`SELECT count(*) AS total, (SELECT revision FROM archive_version WHERE id=1) AS dataRevision,
      count(json_extract(data,'$.win')) AS known, coalesce(sum(json_extract(data,'$.win')),0) AS wins,
      avg(json_extract(data,'$.win'))*100 AS winRate`+condition,...args),
    stmt(env,columns+`, json_extract(data,'$.selfTeam') AS selfTeam,
      json_extract(data,'$.participants') AS participants`+condition+' '+ordinal+' LIMIT 20',...args),
    ...(compact?[]:[stmt(env,columns+condition+' '+ordinal+' LIMIT ? OFFSET ?',...args,PAGE,offset)]),
    stmt(env,rankNodes,account,region,season,asOf,...args,offset+1,offset+pageSize)
  ]);
  const observations=history.at(-1);
  const {total,known,wins,winRate,dataRevision} = summary.results[0];
  const observed = observations.results.map(row=>{
    const {rank,division,lp,source} = JSON.parse(row.data);
    return {id:row.id,account,region,season,time:row.time,timeBasis:row.basis,matchId:row.matchId,
      rank,division:division??null,lp,source,score:rankScore({rank,division,lp})};
  });
  const current = observed[0] ?? null;
  const trendSnapshots = observed.filter((_,i)=>{
    const n=observations.results[i].n;
    return n>offset && n<=offset+pageSize;
  }).reverse();
  const matches = compact?[]:history[0].results.map(row=>{
    const {id,time,champion,win,rankSettlement} = rankMatch(row);
    return {id,time,champion,win,rankSettlement};
  });
  const ranked = diagnose(points.results.map(rankMatch),current);
  const snapshotTotal = observations.results[0]?.total ?? 0;
  return {
    asOf, dataRevision, account, region, season, page, pageSize,total,winRate,matches,
    ...(compact?{known,wins,view}:{}),
    trendSnapshots, snapshotTotal, current,
    ranked:{...ranked,region,season,total,observationCount:snapshotTotal,initial:observed.at(-1) ?? null,
      net:observed.length>1 ? current.score-observed.at(-1).score : null}
  };
}
