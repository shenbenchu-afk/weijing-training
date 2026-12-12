import {first,all,stmt,run,changed,exists,fail,check,fields,plain,page,int,str,time,key,id,encode,guard} from './common.mjs'
import champions from '../src/library/data/champion.json' with {type:'json'}

const metrics=['kills','deaths','assists','cs','damage','gold']
import {positions as roles} from '../src/shared/definitions.mjs'
const identity=['account','region','displayName','season','time','gameId']
const stats=[...metrics,'role','teamDamage','patch','participants','selfTeam','win','rankSettlement','autofill']
const strip=obj=>Object.fromEntries(Object.entries(obj).filter(([,v])=>v!=null))
const championById=new Map(champions.map(c=>[String(c.key),c.id]))
function profile(m){
  key(m.account,'account')
  str(m.region,'region',20,/^[A-Z]{2,10}\d{1,5}$/)
  str(m.season,'season',32,/^[\w.-]+$/)
  if(m.displayName!=null)str(m.displayName,'displayName',80)
  m.time=time(m.time)
  if(m.gameId!=null)str(m.gameId,'gameId',64,/^[1-9][0-9]*$/)
}
function rank(r){
  const i=['黑铁','青铜','白银','黄金','铂金','翡翠','钻石','超凡大师','傲世宗师','最强王者'].indexOf(r.rank)
  check(i>=0&&(i>=7&&r.division==null||['I','II','III','IV'].includes(r.division)),'无效段位。')
  int(r.lp,'lp',0,i<7?99:100000)
}
function participant(p){
  fields(p,['team','isSelf','role','champion','name','autofill',...metrics,'items','trinket','keystone','secondary','spells','rankAtMatch'])
  check(['blue','red'].includes(p.team)&&typeof p.isSelf==='boolean','参赛者缺少队伍或本人标记。')
  key(p.champion,'champion')
  if(p.name!=null)str(p.name,'name',80)
  if(p.role!=null)check(roles.includes(p.role))
  if(p.autofill!=null)check(typeof p.autofill==='boolean')
  if(p.rankAtMatch!=null){fields(p.rankAtMatch,['rank','division','lp']);rank(p.rankAtMatch)}
  for(const k of [...metrics,'trinket','keystone','secondary'])if(p[k]!=null)int(p[k],k)
  if(p.items!=null)check(Array.isArray(p.items)&&p.items.length<=6&&p.items.every(x=>x===null||int(x,'item')>=0))
  if(p.spells!=null){
    check(Array.isArray(p.spells)&&p.spells.length<=2&&p.spells.every(x=>typeof x==='string'?key(x):int(x,'spell',1)))
    check(new Set(p.spells.map(String)).size===p.spells.length,'召唤师技能重复。')
  }
}
function lineup(m){
  const players=m.participants
  check(Array.isArray(players)&&players.length<=10,'阵容最多包含十位玩家。')
  players.forEach(participant)
  const mine=players.filter(p=>p.isSelf)
  check(mine.length===1&&mine[0].champion===m.champion&&(!m.selfTeam||m.selfTeam===mine[0].team),'无法核对本人参赛席位。')
  const self=mine[0]
  check(new Set(players.map(p=>p.champion)).size===players.length,'阵容中有重复的英雄，无法确认席位。')
  for(const team of ['blue','red'])check(players.filter(p=>p.team===team).length<=5,'每方最多五位玩家。')
  for(const k of [...metrics,'role','autofill']){
    check(m[k]==null||self[k]==null||m[k]===self[k],'本人表现与阵容数据不符。')
    if(m[k]==null&&self[k]!=null)m[k]=self[k]
  }
  m.selfTeam=self.team
  const allies=players.filter(p=>p.team===self.team)
  const total=allies.reduce((sum,p)=>sum+(p.damage??0),0)
  if(allies.length===5&&allies.every(p=>p.damage!=null)){
    check(m.teamDamage==null||m.teamDamage===total,'团队伤害与己方五人数据不符。')
    m.teamDamage=total
  }
}
function validate(m){
  profile(m)
  check(m.queueId===420&&typeof m.win==='boolean','仅接收已结束的排位单双排（420）。')
  int(m.duration,'duration',1,86400)
  check(Date.parse(m.time)+m.duration*1000<=Date.now()+300000,'对局尚未结束。')
  key(m.champion,'champion')
  if(m.patch!=null)str(m.patch,'patch',48,/^\d+(\.\d+){1,5}$/)
  if(m.role!=null)check(roles.includes(m.role),'分路无效。')
  if(m.autofill!=null)check(typeof m.autofill==='boolean')
  if(m.selfTeam!=null)check(['blue','red'].includes(m.selfTeam))
  if(m.participants!=null)lineup(m)
  for(const k of [...metrics,'teamDamage'])if(m[k]!=null)int(m[k],k,0,100000000)
  if(m.teamDamage!=null&&m.damage!=null)check(m.teamDamage>=m.damage,'团队伤害不能小于个人伤害。')
  const r=m.rankSettlement
  if(r!=null){
    check(!!m.gameId,'逐局 LP 必须有唯一对局 ID。')
    fields(r,['deltaLP','source','kind','rank','division','lp'])
    int(r.deltaLP,'deltaLP',-1000,1000)
    str(r.source,'source',256)
    check(!/快照|观测|当前段位|snapshot|current-ranked-stats/i.test(r.source)&&[undefined,'special','regular'].includes(r.kind),'快照不能作为逐局结算。')
    if(r.rank!=null||r.lp!=null||r.division!=null)rank(r)
  }
}
function accountStatement(env,m){
  return stmt(env,'INSERT INTO accounts VALUES(?,?,?,?,?,?) ON CONFLICT(id) DO UPDATE SET display_name=coalesce(?,display_name),season=excluded.season,version=coalesce(?,version),updated_at=excluded.updated_at WHERE excluded.updated_at>=accounts.updated_at AND excluded.region=accounts.region',
    m.account,m.region,m.displayName||m.account,m.season,m.patch||'',m.time,m.displayName??null,m.patch??null)
}
function conflict(){fail(409,'ambiguous_match','对局标识、时间或已知表现存在冲突。请核对原始记录后再提交。')}
function mergeItems(known, next) {
  const items = [...known]
  for (const [slot, item] of next.entries()) {
    if (item != null && known[slot] != null && item !== known[slot]) conflict()
    items[slot] = known[slot] ?? item
  }
  return items
}

function mergeSpells(known, next) {
  // A single reported spell does not reveal its original D/F slot.
  if (!known.length) return next
  if (!next.length) return known
  if (known.length === 1 && next.includes(known[0])) return next
  if (next.length === 1 && known.includes(next[0])) return known
  if (known.some((spell, index) => spell !== next[index])) conflict()
  return known
}

function mergePlayers(known, next) {
  const players = new Map(known.map(p => [p.champion, p]))
  if (players.size !== known.length) conflict()
  for (const player of next) {
    const saved = players.get(player.champion)
    if (!saved) {
      players.set(player.champion, player)
      continue
    }
    // Names may change between captures. Identity and side must stay the same.
    const {name, ...values} = player
    const merged = supplement(saved, values)
    if (!merged.name && name) merged.name = name
    players.set(player.champion, merged)
  }
  return [...players.values()]
}

function supplement(saved, incoming) {
  const out = {...saved}
  for (const [key, value] of Object.entries(strip(incoming))) {
    const known = saved[key]
    if (known == null || known === value) out[key] = value
    else if (key === 'participants') out[key] = mergePlayers(known, value)
    else if (key === 'items') out[key] = mergeItems(known, value)
    else if (key === 'spells') out[key] = mergeSpells(known, value)
    else if (plain(known) && plain(value)) out[key] = supplement(known, value)
    else if (key === 'kind' && (value === 'special' || known === 'special')) out[key] = 'special'
    else if (key !== 'source') conflict()
  }
  return out
}

function validateEvidence(raw, match) {
  if (raw == null) return
  check(plain(raw) && encode(JSON.stringify(raw)).length <= 384 * 1024, 'raw 限 384 KiB。')
  if (raw.provider !== 'LCU') return
  const same = (actual, expected) => {
    check(actual == null || actual === expected, 'LCU 原始记录与对局归属不符。')
  }
  same(raw.gameId, match.gameId)
  same(raw.queueId, match.queueId)
  same(raw.gameDuration, match.duration)
  if (raw.gameCreation != null && raw.gameCreation !== '') {
    const created = Number(raw.gameCreation)
    check(Number.isSafeInteger(created) && created > 0, 'LCU 开局时间应为秒或毫秒时间戳。')
    same(created < 1e10 ? created : Math.floor(created/1000), Math.floor(Date.parse(match.time)/1000))
  }
  if (match.rankSettlement) {
    for (const field of ['deltaLP','rank','division','lp']) {
      if (match.rankSettlement[field] != null) same(raw.settlement?.[field], match.rankSettlement[field])
    }
  }
  if (raw.participants == null) return
  const seats = raw.participants
  check(Array.isArray(seats) && seats.length <= 10 && seats.every(plain), 'LCU 原始席位无效。')
  const ids = seats.map(p => p.participantId).filter(v => v != null)
  check(ids.every(Number.isSafeInteger) && new Set(ids).size === ids.length, 'LCU 原始席位标识无效或重复。')
  if (raw.selfSeat == null) return
  const self = seats.find(p => p.participantId === raw.selfSeat)
  check(self, '无法核实 LCU 原始席位。')
  same(championById.get(String(self.championId)), match.champion)
  if (match.selfTeam) same(self.teamId, match.selfTeam === 'blue' ? 100 : 200)
  if (match.rankSettlement) same(self.leaguePointsDelta, match.rankSettlement.deltaLP)
  same(self.win, match.win)
  for (const [stat, field] of [['kills','kills'],['deaths','deaths'],['assists','assists'],
    ['damage','totalDamageDealtToChampions'],['gold','goldEarned']]) {
    if (match[stat] != null) same(self[field], match[stat])
  }
  if (match.cs != null && Number.isInteger(self.totalMinionsKilled) && Number.isInteger(self.neutralMinionsKilled)) {
    same(self.totalMinionsKilled + self.neutralMinionsKilled, match.cs)
  }
}

// Collect missing evidence without replacing earlier observations or aligning
// two different rosters by their array order.
function addEvidence(saved, incoming) {
  const out = {...saved}
  for (const [field, value] of Object.entries(incoming)) {
    const known = saved[field]
    if (known == null || known === '') out[field] = value ?? known
    else if (plain(known) && plain(value)) out[field] = addEvidence(known, value)
  }
  return out
}

function mergeRaw(saved, incoming) {
  if (!saved || !incoming) return saved ?? incoming ?? null
  if (saved.provider && incoming.provider && saved.provider !== incoming.provider) conflict()
  const result = addEvidence(saved, incoming)
  if (result.provider !== 'LCU') return result
  for (const field of ['gameId','selfSeat']) {
    if (saved[field] != null && incoming[field] != null && saved[field] !== incoming[field]) conflict()
  }
  for (const roster of [saved.participants, incoming.participants]) {
    if (roster != null && (!Array.isArray(roster) || !roster.every(plain))) conflict()
  }
  if (saved.participants == null || incoming.participants == null) return result
  const seats = [...saved.participants]
  for (const next of incoming.participants) {
    const index = seats.findIndex(p =>
      (next.participantId != null && p.participantId === next.participantId) ||
      (next.championId > 0 && p.championId === next.championId && p.teamId === next.teamId))
    if (index < 0) {
      if (next.participantId == null && !next.championId) {
        if (!seats.some(p => JSON.stringify(p) === JSON.stringify(next))) conflict()
      } else seats.push(next)
      continue
    }
    const prior = seats[index]
    for (const key of ['participantId','championId','teamId']) {
      if (next[key] != null && prior[key] != null && next[key] !== prior[key]) conflict()
    }
    seats[index] = addEvidence(prior, next)
  }
  if (seats.length > 10) conflict()
  result.participants = seats
  return result
}

async function findMatch(env, m) {
  const ms = Date.parse(m.time)
  const gameId = m.gameId ?? null
  const rows = await all(env,
    'SELECT * FROM matches WHERE account=? AND region=? AND game_id=? ' +
    'UNION SELECT * FROM matches WHERE account=? AND start_ms BETWEEN ? AND ? ' +
    'AND (game_id IS NULL OR ? IS NULL OR start_ms/1000=?) ' +
    'AND start_ms<? AND ?<start_ms+max(duration*1000,120000) LIMIT 2',
    m.account, m.region, gameId, m.account, ms-86400000, ms+86400000, gameId,
    Math.floor(ms/1000), ms+Math.max(m.duration*1000,120000), ms)
  if (!rows.length) return null
  const prev = rows[0]
  if (rows.length > 1 || prev.region !== m.region || (prev.game_id && gameId && prev.game_id !== gameId) ||
      Math.floor(prev.start_ms/1000) !== Math.floor(ms/1000) || prev.champion !== m.champion ||
      prev.duration !== m.duration) conflict()
  return prev
}

// A concurrent insert can win after findMatch. Only retry a guarded write
// conflict, then compare the input against the committed record again.
async function saveSync(env, statements) {
  try {
    await env.DB.batch(statements)
    return true
  } catch (error) {
    if (/UNIQUE constraint failed: (matches|snapshots)\.|uncertain_game|CHECK constraint failed: ok=1/i.test(error.message)) return false
    throw error
  }
}

export async function ingest(env, input) {
  fields(input,[...identity,'queueId','duration','champion',...stats,'raw'])
  const {raw, displayName, ...rest} = input
  const m = strip(rest)
  if (displayName != null) str(displayName, 'displayName', 80)
  validate(m)
  validateEvidence(raw, m)
  let previousId
  for (let attempt = 0; attempt < 3; attempt++) {
    const prev = await findMatch(env, m)
    if (attempt && (!prev || (previousId && previousId !== prev.id))) conflict()
    previousId = prev?.id
    const saved = prev && JSON.parse(prev.data)
    const data = saved ? supplement(saved, {...m, time:saved.time}) : {...m, queue:'单双排', status:'formal'}
    const collected = mergeRaw(prev && JSON.parse(prev.raw), raw)
    validate(data)
    if (prev && collected?.provider === 'LCU') {
      try { validateEvidence(collected, data) }
      catch (error) {
        if (error.status === 400) conflict()
        throw error
      }
    }
    const value = JSON.stringify(data)
    const payload = collected ? JSON.stringify(collected) : null
    if (prev && value === prev.data && payload === prev.raw) {
      return {id:prev.id, action:'skipped', revision:prev.revision}
    }
    check(encode(value).length <= 96*1024 && (!payload || encode(payload).length <= 384*1024), '战绩数据过大。')
    const mid = prev?.id ?? id()
    const write = prev
      ? stmt(env, 'UPDATE matches SET game_id=?,role=?,data=?,raw=?,revision=revision+1 WHERE id=? AND revision=?',
          data.gameId ?? null, data.role ?? null, value, payload, mid, prev.revision)
      : stmt(env, 'INSERT INTO matches SELECT ?,?,?,?,?,?,?,?,?,?,?,1 ' +
          'WHERE NOT EXISTS (SELECT 1 FROM matches WHERE account=? AND start_ms BETWEEN ? AND ?)',
          mid, m.account, m.region, m.season, m.gameId ?? null, Date.parse(m.time), m.duration,
          m.champion, m.role ?? null, value, payload, m.account, Math.floor(Date.parse(m.time)/1000)*1000,
          Math.floor(Date.parse(m.time)/1000)*1000+999)
    if (await saveSync(env, [accountStatement(env,{...data,displayName}), write, ...guard(env)])) {
      return {action:prev?'updated':'created', id:mid, revision:(prev?.revision ?? 0)+1}
    }
  }
  conflict()
}

export async function snapshot(env, input) {
  fields(input,[...identity,'rank','division','lp','source'])
  const m = strip(input)
  profile(m)
  rank(m)
  str(m.source,'source',256)
  const {displayName, ...observation} = m
  let previousId
  for (let attempt = 0; attempt < 3; attempt++) {
    const prev = await first(env, 'SELECT id,data FROM snapshots WHERE account=? AND time=?', m.account, m.time)
    if (attempt && (!prev || (previousId && previousId !== prev.id))) conflict()
    previousId = prev?.id
    const sid = prev?.id ?? id()
    const saved = prev && JSON.parse(prev.data)
    const value = prev ? supplement(saved, observation) : observation
    if (saved && !saved.gameId && observation.gameId) value.source = observation.source
    const payload = JSON.stringify(value)
    if (prev?.data === payload) return {id:sid, action:'skipped'}
    const write = prev
      ? stmt(env, 'UPDATE snapshots SET data=? WHERE id=? AND data=?', payload, sid, prev.data)
      : stmt(env, 'INSERT INTO snapshots VALUES(?,?,?,?,?,?)', sid, m.account, m.region, m.season, m.time, payload)
    if (await saveSync(env, [accountStatement(env,m), write, ...guard(env)])) {
      return {id:sid, action:prev?'updated':'created'}
    }
  }
  conflict()
}
const linked="SELECT a.id FROM article_matches am JOIN articles a ON a.id=am.article_id WHERE am.match_id=m.id AND a.section='reviews'"
export const selection='m.id,m.data,m.revision,(SELECT json_group_array(id) FROM ('+linked+')) review_ids'
export function matchView(row){
  const m=JSON.parse(row.data),reviewIds=JSON.parse(row.review_ids)
  return {...m,id:row.id,revision:row.revision,version:m.patch??null,reviewIds,reviewStatus:reviewIds.length?'已复盘':'待复盘'}
}
export async function matchRoute(env,method,path,input,actor){
  if(path==='/api/accounts'&&method==='GET')return {accounts:await all(env,"SELECT a.id,region,display_name AS displayName,season,coalesce((SELECT json_extract(m.data,'$.patch') FROM matches m WHERE m.account=a.id AND m.season=a.season AND json_extract(m.data,'$.patch') IS NOT NULL ORDER BY m.start_ms DESC LIMIT 1),'') AS version,updated_at AS updatedAt FROM accounts a ORDER BY updated_at DESC")}
  if(path==='/api/snapshots'&&method==='GET'){
    const p=page(input),account=key(input.account)
    const rows=await all(env,'SELECT id,data FROM snapshots WHERE account=? AND (? IS NULL OR season=?) ORDER BY time DESC LIMIT 101 OFFSET ?',account,input.season??null,input.season??null,100*(p-1))
    return {page:p,hasMore:rows.length>100,snapshots:rows.slice(0,100).map(r=>({id:r.id,...JSON.parse(r.data)}))}
  }
  if(path==='/api/snapshots'&&method==='POST')return snapshot(env,input)
  if(path==='/api/matches'){
    if(method==='POST')return ingest(env,input)
    if(method!=='GET')fail(405,'method','仅允许 GET 或 POST。')
    const p=page(input),parts=['m.account=?'],args=[key(input.account)]
    fields(input,['account','page','season','region','champion','role','gameId','status','from','to','view'])
    for(const k of ['season','region','champion','role','gameId'])if(input[k]!=null){
      parts.push('m.'+(k==='gameId'?'game_id':k)+'=?');args.push(str(input[k],k))
    }
    if(input.from){parts.push('start_ms>=?');args.push(Date.parse(time(input.from)))}
    if(input.to){parts.push('start_ms<=?');args.push(Date.parse(time(input.to)))}
    if(input.status&&input.status!=='全部'){
      check(['已复盘','待复盘'].includes(input.status))
      parts.push((input.status==='已复盘'?'':'NOT ')+'EXISTS('+linked+')')
    }
    const where=' FROM matches m WHERE '+parts.join(' AND ')
    const columns=input.view==='list'?selection.replace('m.data,',"json_remove(m.data,'$.participants','$.rankSettlement','$.items','$.spells') AS data,"):selection
    const [rows,count]=await env.DB.batch([
      stmt(env,'SELECT '+columns+where+' ORDER BY start_ms DESC,m.id DESC LIMIT 8 OFFSET ?',...args,(p-1)*8),
      stmt(env,'SELECT COUNT(*) n'+where,...args)])
    return {page:p,pageSize:8,total:count.results[0].n,matches:rows.results.map(matchView)}
  }
  const route=path.match(/^\/api\/(matches|snapshots)\/([\w-]+)$/)
  if(!route)fail(404,'not_found','没有此接口。')
  const [,table,mid]=route
  if(table==='snapshots'){
    if(method==='DELETE'){exists(await first(env,'DELETE FROM snapshots WHERE id=? RETURNING id',mid));return {deleted:true,id:mid}}
    fail(405,'method','请通过列表读取快照。')
  }
  if(method==='GET'){
    const raw=input.raw==='1'||input.raw===true
    if(raw&&actor.scope==='guest')fail(403,'private','原始数据需要授权。')
    const row=exists(await first(env,'SELECT '+selection+(raw?',m.raw':'')+' FROM matches m WHERE m.id=?',mid))
    return {...matchView(row),...(raw?{raw:JSON.parse(row.raw)}:{})}
  }
  const revision=int(input.revision,'revision',1)
  if(method==='DELETE'){
    changed(await run(env,'DELETE FROM matches WHERE id=? AND revision=?',mid,revision))
    return {deleted:true,id:mid}
  }
  if(method==='PATCH'){
    fields(input,['revision','season',...stats])
    const {revision:_,...delta}=input
    const saved=exists(await first(env,'SELECT revision,data FROM matches WHERE id=?',mid))
    if (revision !== saved.revision) fail(409,'revision_conflict','记录已变更，请重新读取并核对。')
    const data=strip({...JSON.parse(saved.data),...delta})
    validate(data)
    const value=JSON.stringify(data)
    check(encode(value).length<=96*1024,'战绩数据过大。')
    changed(await run(env,'UPDATE matches SET data=?,season=?,role=?,revision=revision+1 WHERE id=? AND revision=?',value,data.season,data.role??null,mid,revision))
    return {id:mid,revision:revision+1}
  }
  fail(405,'method','不支持该操作。')
}
