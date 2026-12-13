import {all, fail, first, id, run, safeTree, time} from './common.mjs';
import {metricMap, metrics} from '../src/shared/stats.mjs';
import {rankNames, rankReport, statsReport, checkRevision} from './stats-query.mjs';

const defaults = {range:'10',hero:'all',position:'all',historyStart:1,historyEnd:10};
const filterKeys = Object.keys(defaults);
const statKeys = metrics.map(m=>m.id);
const listSize = 20;
import {positions} from '../src/shared/definitions.mjs';
const roles = ['all',...positions];
const ranges = ['10','20','100','season','all'];
const now = () => new Date().toISOString();
const reject = message => fail(400,'invalid_stats',message);
const notFound = () => fail(404,'not_found','未找到记录。');
const conflict = () => fail(409,'revision_conflict','记录已变更，请重新读取后操作。');

function shape(value,keys) {
  if (!value || typeof value!=='object' || Array.isArray(value) ||
      Object.keys(value).some(k=>!keys.includes(k))) reject('请检查参数名或对象格式。');
}
function positive(value,key,max=1000000) {
  const n = typeof value==='string' && /^\d+$/.test(value) ? Number(value) : value;
  if (!Number.isInteger(n) || n<1 || n>max) reject(key+' 应为 1 到 '+max+' 的整数。');
  return n;
}
function label(value,key,max=100) {
  if (typeof value!=='string' || !value.trim() || value.length>max ||
      /[<>\x00-\x08\x0b\x0c\x0e-\x1f]|(?:javascript|vbscript|data)\s*:|\bBearer\s+\S+|-----BEGIN [\w ]*PRIVATE KEY|wj_[a-z\d_-]{15,}/i.test(value)) {
    reject(key+' 格式错误，禁止敏感信息及活动内容。');
  }
  return value.trim();
}
function one(value,key,choices) {
  if (!choices.includes(value)) reject(key+' 取值不在允许范围。');
  return value;
}
function filters(input) {
  const result = {};
  if (input.range!==undefined && !['string','number'].includes(typeof input.range)) reject('range 无效。');
  if (input.range!==undefined) result.range = one(String(input.range),'range',ranges);
  if (input.position!==undefined) result.position = one(input.position,'position',roles);
  if (input.hero!==undefined) {
    if (typeof input.hero!=='string' || !/^[a-z][a-z0-9]{0,39}$/i.test(input.hero)) reject('hero 应为英文英雄 ID、all 或 pool。');
    result.hero = input.hero;
  }
  if (input.historyStart!==undefined || input.historyEnd!==undefined) {
    result.historyStart = positive(input.historyStart,'historyStart',100);
    result.historyEnd = positive(input.historyEnd===undefined ? result.historyStart : input.historyEnd,'historyEnd',100);
    if (result.historyStart>result.historyEnd) reject('历史区间起点不能大于终点。');
  }
  return result;
}
async function profile(env,input) {
  const account = label(input.account,'account',160);
  const row = await first(env,`SELECT a.region,a.season,v.revision,p.data
    FROM accounts a JOIN archive_version v ON v.id=1
    LEFT JOIN preferences p ON p.account=a.id WHERE a.id=?`,account);
  if (!row) notFound();
  const season = input.season===undefined ? row.season : label(input.season,'season',40);
  return {owner:{account,region:row.region,season},revision:row.revision,
    saved:{...defaults,...(row.data ? JSON.parse(row.data) : {})}};
}
async function savePreferences(env,account,changes) {
  if (!Object.keys(changes).length) reject('至少指定一个筛选条件。');
  // Keep concurrent edits of the current range and history bounds independent.
  const row = await first(env,'INSERT INTO preferences(account,data) VALUES (?,?) ON CONFLICT(account) '+
    'DO UPDATE SET data=json_patch(preferences.data,excluded.data) RETURNING data',
    account,JSON.stringify(changes));
  return {...defaults,...JSON.parse(row.data)};
}
async function report(env,kind,input,page=1) {
  const {owner,saved,revision} = await profile(env,input);
  const result = kind==='rank' ? await rankReport(env,owner,page,input.view)
    : await statsReport(env,{...owner,...saved,...filters(input)},page,input.view);
  checkRevision(revision,result.dataRevision);
  return result;
}

function benchmark(input) {
  shape(input,['rank','region','version','hero','position','range','season','date','scope',
    'source','sampleCount','values','counts','queueId','aggregation','kind','queueScope','rankMethod','metricMethods']);
  const kind = input.kind===undefined ? 'strict' : one(input.kind,'kind',['strict','external-reference']);
  const external = kind==='external-reference';
  const rank = one(input.rank,'rank',Object.keys(rankNames));
  const region = label(input.region,'region',64);
  const version = label(input.version,'version',80);
  if (external) {
    if (input.queueId!=null || input.aggregation!=='source-aggregate') reject('外部参考须声明 source-aggregate，queueId 为 null。');
  } else {
    if (input.queueId!==undefined && input.queueId!==420) reject('仅接受单双排（420）。');
    if (input.aggregation!==undefined && input.aggregation!=='per-game-mean') reject('请使用逐场均值。');
    if (['queueScope','rankMethod','metricMethods'].some(k=>input[k]!==undefined)) reject('来源方法仅用于外部参考。');
  }
  if (input.hero===undefined || input.position===undefined) reject('必须指定英雄与分路口径。');
  const {hero,position,range} = filters(input);
  const season = input.season===undefined ? undefined : label(input.season,'season',40);
  const source = label(input.source,'source',1024);
  let url;
  try { url = new URL(source); } catch { reject('请提供可核对的公开 HTTPS 来源。'); }
  if (!/^https:\/\//i.test(source) || url.username || url.password || (!external && url.search) || url.hash || [...url.searchParams.keys()].some(k=>/password|passwd|secret|token|credential|authorization|api[-_]?key|signature|^auth$|^key$|^sig$|^x-amz-/i.test(k)) ||
      /[\s\\]/.test(source)) reject('来源必须为无密码、查询串和片段的 HTTPS 地址。');
  const scope = label(input.scope,'scope',600);
  const date = input.date;
  if (typeof date!=='string') reject('采样日期应为 YYYY-MM-DD。');
  const ms = Date.parse(date+'T00:00:00.000Z');
  if (typeof date!=='string' || !/^\d{4}-\d\d-\d\d$/.test(date) || !Number.isFinite(ms) ||
      new Date(ms).toISOString().slice(0,10)!==date || ms>Date.now()+8*3600000) reject('采样日期须为已到达的北京时间日期 YYYY-MM-DD。');
  const sampleCount = input.sampleCount==null ? null : positive(input.sampleCount,'sampleCount',Number.MAX_SAFE_INTEGER);
  shape(input.values,statKeys);
  if (input.counts!==undefined) shape(input.counts,statKeys);
  const values = metricMap(({id})=>{
    const v = input.values[id] ?? null;
    if (v!==null && (!Number.isFinite(v) || v<0 || v>(id==='share' ? 100 : Number.MAX_SAFE_INTEGER))) reject('指标值无效。');
    return v;
  });
  if (!Object.values(values).some(Number.isFinite)) reject('至少提供一个有来源的指标。');
  const counts = metricMap(({id})=>{
    const count = input.counts?.[id] ?? null;
    if (count!==null && (!Number.isSafeInteger(count) || count<0 || (sampleCount!==null && count>sampleCount)
        || (count===0)!==(values[id]===null))) reject('指标样本数与指标值或总样本数不一致。');
    return count;
  });
  let metadata = input.kind===undefined ? {} : {kind};
  if (external) {
    shape(input.metricMethods,statKeys);
    metadata={kind,queueScope:label(input.queueScope,'queueScope',120),rankMethod:label(input.rankMethod,'rankMethod',240),
      metricMethods:metricMap(({id})=>input.metricMethods[id]==null && values[id]===null ? null : label(input.metricMethods[id],'metricMethods.'+id,240))};
  }
  return {rank,region,version,hero,position,range,season,date,scope,source,...metadata,
    queueId:external?null:420,aggregation:external?'source-aggregate':'per-game-mean',sampleCount,values,counts};
}

async function analysis(env,input) {
  const kind = one(input.kind,'kind',['rank','stats']);
  shape(input,['account','kind','season','comment',...(kind==='stats'?filterKeys:[])]);
  const comment = input.comment===undefined || input.comment==='' ? '' : label(input.comment,'comment',4000);
  const result = await report(env,kind,input);
  // Freeze the computed report; do not let an AI replace recorded calculations
  // or present a client-provided hidden rating as if supplied by the game.
  let evidence;
  if (kind==='rank') {
    const {current,ranked,asOf} = result;
    evidence = {asOf,current,ranked};
  } else {
    const {asOf,filters,series,historyRange,historyIds,winRate} = result;
    evidence = {asOf,filters,series,historyRange,historyIds,winRate};
  }
  const {account,season} = result.filters ?? result;
  return {account,season,kind,comment,evidence};
}


function parseRow(row) {
  return {id:row.id,...JSON.parse(row.data)};
}

async function list(env,table,input) {
  const isRank = table==='benchmarks';
  shape(input,isRank?['region','rank','page']:['account','season','kind','page']);
  const params = [];
  const criteria = [];
  function where(expr,value) { criteria.push(expr+'=?'); params.push(value); }
  if (isRank) {
    if (input.region!==undefined) where('region',label(input.region,'region',64));
    if (input.rank!==undefined) where("json_extract(data,'$.rank')",one(input.rank,'rank',Object.keys(rankNames)));
  } else {
    where('account',label(input.account,'account',160));
    if (input.season!==undefined) where("json_extract(data,'$.season')",label(input.season,'season',40));
    if (input.kind!==undefined) where("json_extract(data,'$.kind')",one(input.kind,'kind',['rank','stats']));
  }
  const page = positive(input.page??1,'page');
  const clause = criteria.length ? ' WHERE '+criteria.join(' AND ') : '';
  const rows = await all(env,'SELECT id, data FROM '+table+clause+
    " ORDER BY json_extract(data,'$.createdAt') DESC, id DESC LIMIT ? OFFSET ?",
    ...params,listSize+1,(page-1)*listSize);
  return {page,pageSize:listSize,hasMore:rows.length>listSize,items:rows.slice(0,listSize).map(parseRow)};
}

// The route regex is the only source of interpolated table names.
async function resource(env,table,key,method,input) {
  const isRank = table==='benchmarks';
  const localKey = isRank ? 'region' : 'account';
  const created = now();
  if (!key) {
    if (method==='GET') return list(env,table,input);
    if (method!=='POST') fail(405,'method_not_allowed','使用 GET 或 POST。');
    const value = isRank ? benchmark(input) : await analysis(env,input);
    const row = {id:id(),data:JSON.stringify({...value,createdAt:created,updatedAt:created,revision:1})};
    await run(env,'INSERT INTO '+table+'(id,'+localKey+',data) VALUES(?,?,?)',row.id,value[localKey],row.data);
    return parseRow(row);
  }
  const row = await first(env,'SELECT id,data FROM '+table+' WHERE id=?',key);
  if (!row) notFound();
  if (method==='GET') return parseRow(row);
  const previous = JSON.parse(row.data);
  const {revision,...change} = input;
  if (revision!==undefined && positive(revision,'revision')!==previous.revision) conflict();
  if (method==='DELETE') {
    shape(change,[]);
    if (!await first(env,'DELETE FROM '+table+' WHERE id=? AND data=? RETURNING id',key,row.data)) conflict();
    return {id:key,deleted:true};
  }
  if (method!=='PUT') fail(405,'method_not_allowed','使用 GET、PUT 或 DELETE。');
  let value;
  if (isRank) value = benchmark(change);
  else {
    shape(change,['comment']);
    value = {...previous,comment:change.comment==='' ? '' : label(change.comment,'comment',4000)};
  }
  const data = JSON.stringify({...value,createdAt:previous.createdAt,updatedAt:created,revision:previous.revision+1});
  const updated = await first(env,'UPDATE '+table+' SET '+localKey+'=?,data=? WHERE id=? AND data=? RETURNING id,data',
    value[localKey],data,key,row.data);
  if (!updated) conflict();
  return parseRow(updated);
}

export async function statsRoute(env,method,path,input,actor) {
  if (actor.scope==='sync' || (method!=='GET' && !['admin','read_write'].includes(actor.scope))) {
    fail(403,'forbidden','当前凭据无权执行此操作。');
  }
  safeTree(input);
  if (path==='/api/stats/preferences') {
    if (!['GET','PUT'].includes(method)) fail(405,'method_not_allowed','使用 GET 或 PUT。');
    shape(input,['account',...(method==='GET'?[]:filterKeys)]);
    const {owner:{account},saved} = await profile(env,input);
    return {account,...(method==='PUT'?await savePreferences(env,account,filters(input)):saved)};
  }
  if (path==='/api/stats' || path==='/api/rank') {
    if (method!=='GET') fail(405,'method_not_allowed','使用 GET。');
    shape(input,['account','season','page','view',...filterKeys]);
    if(input.view!==undefined)one(input.view,'view',['chart']);
    return report(env,path.slice(5),input,positive(input.page??1,'page'));
  }
  const parts = /^\/api\/(benchmarks|analyses)(?:\/([\w-]{1,100}))?$/.exec(path);
  if (!parts) notFound();
  return resource(env,parts[1],parts[2],method,input);
}


// Restore validates snapshots as immutable historical evidence. Queries never
// re-run a historical snapshot against a different day's match table.
function inspectEvidence(value,depth=0) {
  if (depth>14) reject('证据层级过深。');
  if (typeof value==='string' && value) label(value,'evidence',5000);
  if (typeof value==='number' && !Number.isFinite(value)) reject('无效统计数值。');
  if (value && typeof value==='object') {
    for (const [name,child] of Object.entries(value)) {
      if (!/^[\w-]+$/.test(name)) reject('证据字段无效。');
      inspectEvidence(child,depth+1);
    }
  }
}
function validateBenchmarkData(value) {
  const {createdAt,updatedAt,revision,...fields} = value;
  if (typeof revision!=='number') reject('无效修订号。');
  positive(revision,'revision');
  time(createdAt); time(updatedAt);
  benchmark(fields);
}

export function validateStatRow(table,row) {
  if (typeof row.data!=='string' || row.data.length>131072) reject('统计记录长度异常。');
  let value;
  try { value = JSON.parse(row.data); } catch { reject('统计记录损坏。'); }
  safeTree(value);
  if (table==='preferences') {
    shape(value,filterKeys);
    const validated = filters(value);
    if (!Object.keys(validated).length || Object.keys(validated).some(k=>validated[k]!==value[k])) reject('统计偏好无效。');
  } else if (table==='benchmarks') {
    if (!value || value.region!==row.region) reject('基准所属大区不一致。');
    validateBenchmarkData(value);
  } else if (table==='analyses') {
    shape(value,['createdAt','updatedAt','revision','account','season','kind','comment','evidence']);
    time(value.createdAt); time(value.updatedAt);
    positive(value.revision,'revision');
    label(value.season,'season',40);
    if (value.account!==row.account) reject('分析账号不一致。');
    if (value.comment!=='') label(value.comment,'comment',4000);
    const e = value.evidence;
    inspectEvidence(e);
    if (one(value.kind,'kind',['rank','stats'])==='stats') {
      shape(e,['asOf','filters','series','historyRange','historyIds','winRate']);
      shape(e.filters,['account','region','season',...filterKeys]);
      filters(e.filters);
      if (e.filters.account!==row.account || e.filters.season!==value.season ||
          !Array.isArray(e.historyIds) || e.historyIds.length>100 ||
          !Array.isArray(e.series) || e.series.length!==8) reject('能力证据不一致。');
      for (const group of e.series) {
        shape(group.values,statKeys);
        shape(group.normalized,statKeys);
        shape(group.counts,statKeys);
        if (group.reference) {
          const {id,...ref} = group.reference;
          label(id,'reference.id');
          validateBenchmarkData(ref);
        }
      }
    } else {
      shape(e,['asOf','current','ranked']);
      if (e.ranked?.season!==value.season || e.ranked?.estimateOnly!==true ||
          !Array.isArray(e.ranked?.points) || e.ranked.points.length>20 ||
          (e.current!==null && e.current?.account!==row.account)) reject('段位证据不一致。');
    }
    time(e.asOf);
  } else reject('不支持的统计表。');
  return true;
}
