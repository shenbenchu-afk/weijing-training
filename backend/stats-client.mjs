// Browser reports merge only pages from the same business-data revision.
function inconsistent() {
  throw Object.assign(new Error('分页时业务记录发生变化，请重新加载。'),{
    status:409, code:'stats_changed'
  });
}
async function fetchPages(path,params,{signal,request=fetch}={}) {
  const query = new URLSearchParams();
  for (const [name,value] of Object.entries(params)) if (value!=null) query.set(name,String(value));
  const matches=[], chunks=[];
  const summary=path==='/api/rank'&&params.view==='chart';
  let initial, pages=1;
  for (let page=1;page<=pages;page++) {
    query.set('page',String(page));
    const timeout=AbortSignal.timeout(20000);
    const response = await request(path+'?'+query,{signal:signal?AbortSignal.any([signal,timeout]):timeout,cache:'no-store',redirect:'error'});
    const data = await response.json();
    if (!response.ok) throw Object.assign(new Error(data.message||'统计读取失败。'),{
      status:response.status,code:data.code
    });
    if (page===1) {
      initial = data;
      pages = Math.ceil(Math.max(summary?0:data.total,data.snapshotTotal||0)/data.pageSize);
    } else if (data.dataRevision!==initial.dataRevision || data.total!==initial.total ||
               data.snapshotTotal!==initial.snapshotTotal) {
      inconsistent();
    }
    matches.push(...data.matches);
    if (data.trendSnapshots) chunks.push(data.trendSnapshots);
  }
  if (matches.length!==(summary?0:initial.total) || new Set(matches.map(m=>m.id)).size!==matches.length) inconsistent();
  if (!initial.trendSnapshots) return {...initial,matches};
  const trendSnapshots = chunks.reverse().flat();
  if (trendSnapshots.length!==initial.snapshotTotal) inconsistent();
  return {...initial,matches,trendSnapshots,snapshots:new Map([[initial.season,trendSnapshots]]),
    ranked:{...initial.ranked,observations:trendSnapshots}};
}
export function loadComparisonReport({account,season,range,hero,position,historyStart,historyEnd},options) {
  return fetchPages('/api/stats',{account,season,range,hero,position,historyStart,historyEnd,view:options?.view},options);
}
export const loadRankReport = ({account,season},options) => fetchPages('/api/rank',{account,season,view:options?.view},options);
