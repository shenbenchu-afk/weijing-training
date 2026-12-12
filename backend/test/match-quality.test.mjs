import test from 'node:test'
import assert from 'node:assert/strict'
import {admin, client, makeEnv} from '../testing/env.mjs'
import {ingest, snapshot} from '../matches.mjs'

const account = {account:'test-account', region:'HN1', season:'2026'}
const game = {...account, queueId:420, champion:'Sylas', duration:1500, win:true, time:'2026-01-01T01:00:00.120Z'}
const mine = {team:'blue', champion:'Sylas', isSelf:true, kills:4}
const seat = {participantId:2, championId:517, teamId:100, kills:4, win:true}
const raw = {
  provider:'LCU', queueId:420, gameCreation:String(Date.parse(game.time)), gameDuration:1500,
  selfSeat:2, participants:[seat]
}
const settlement = {deltaLP:17, source:'LCU 对局本人统计', kind:'regular'}
const asJSON = async response => {
  const res = await response
  assert.ok(res.ok, await res.clone().text())
  return res.json()
}
const count = env => env._db.prepare('SELECT COUNT(*) n FROM matches').get().n

test('sync enriches the same game, participant slots and LCU evidence in any roster order', async () => {
  const env = await makeEnv()
  const request = await admin(env)
  const {secret} = await asJSON(request('/api/admin/mcp/keys','POST',{name:'test', scope:'sync'}))
  const helper = await client(env,{Authorization:'Bearer '+secret})
  const post = data => helper('/api/sync/matches','POST',data)
  const sparse = {
    ...game,
    participants:[{...mine, name:'旧名', spells:['SummonerFlash'], items:[null,1056]}],
    raw:{...raw, observations:{first:true}}
  }
  const first = await asJSON(post(sparse))
  assert.equal(first.action,'created')
  const detail = () => asJSON(request('/api/matches/'+first.id+'?raw=1'))
  assert.equal((await detail()).kills,4)
  const complete = {
    ...game, time:'2026-01-01T09:00:00.960+08:00', gameId:'347',
    participants:[
      {team:'red', champion:'Ahri', isSelf:false},
      {...mine, name:'新名', role:'中路', damage:18000, items:[3157,null,3020], spells:['SummonerDot','SummonerFlash']}
    ],
    rankSettlement:settlement,
    raw:{
      ...raw, gameId:'347', observations:{second:true}, settlement,
      participants:[{participantId:8, teamId:200, championId:103}, {...seat, kills:null, totalDamageDealtToChampions:18000}]
    }
  }
  assert.deepEqual(await asJSON(post(complete)),{id:first.id, action:'updated', revision:2})
  for (const data of [sparse, complete]) {
    assert.deepEqual(await asJSON(post(data)),{id:first.id, action:'skipped', revision:2})
  }
  const enriched = await detail()
  assert.equal(enriched.gameId,'347')
  assert.equal(enriched.time,game.time)
  assert.equal(enriched.damage,18000)
  assert.equal(enriched.teamDamage,undefined)
  assert.equal(enriched.role,'中路')
  assert.deepEqual(enriched.participants.map(p=>p.champion),['Sylas','Ahri'])
  assert.deepEqual(enriched.participants[0].items,[3157,1056,3020])
  assert.deepEqual(enriched.participants[0].spells,['SummonerDot','SummonerFlash'])
  assert.deepEqual(enriched.raw.participants[0],{...seat, totalDamageDealtToChampions:18000})
  assert.deepEqual(enriched.raw.observations,{first:true,second:true})
  assert.deepEqual(enriched.rankSettlement,settlement)
  for (const change of [
    {gameId:'348'}, {participants:[{...mine, items:[null,3152]}]},
    {participants:[{...mine, spells:['SummonerHeal']}]},
    {participants:[{...mine, team:'red'}]}, {kills:8},
    {raw:{...raw,selfSeat:4,participants:[{...seat,participantId:4}]}},
    {raw:{...raw,participants:[seat,{participantId:8,teamId:200,championId:69}]}},
    {gameId:'347', rankSettlement:{...settlement, deltaLP:15}}
  ]) {
    assert.equal((await post({...game,...change})).status,409)
  }
  assert.deepEqual(await detail(),enriched)
  assert.equal(count(env),1)
})

test('reject ambiguous self, invalid rank and mismatched LCU evidence before writing', async () => {
  const env = await makeEnv()
  const gameWithId = {...game, gameId:'347', participants:[mine]}
  const ally = {team:'blue', champion:'Vi', isSelf:false}
  for (const change of [
    {participants:[ally]}, {participants:[mine, {...ally,isSelf:true}]},
    {participants:[mine, {...ally, champion:'Sylas', team:'red'}]},
    {participants:[mine,...['Vi','Ahri','Viktor','Yone','Akali'].map(champion=>({...ally,champion}))]},
    {participants:[{...mine, rankAtMatch:false}]},
    {participants:[{...mine, spells:['SummonerFlash','SummonerFlash']}]},
    {kills:0}, {selfTeam:'red'}, {role:'上路',participants:[{...mine,role:'中路'}]},
    {rankSettlement:{...settlement,source:'current-ranked-stats'}},
    {rankSettlement:{...settlement,source:'赛后快照'}},
    {gameId:undefined,rankSettlement:settlement},
    {rankSettlement:settlement, raw:{...raw,settlement:{deltaLP:20}}},
    {raw:{...raw, gameId:'348'}}, {raw:{...raw, queueId:440}},
    {raw:{...raw, gameCreation:String(Date.parse(game.time)+1000)}},
    {raw:{...raw, gameDuration:1499}}, {raw:{...raw, selfSeat:8}},
    {raw:{...raw, participants:[seat,seat]}},
    ...[{kills:5},{championId:103},{teamId:200},{win:false}].map(delta=>({
      raw:{...raw,participants:[{...seat,...delta}]}
    }))
  ]) await assert.rejects(ingest(env,{...gameWithId,...change}), {status:400})
  assert.equal(count(env),0)
  assert.equal(env._db.prepare('SELECT count(*) n FROM accounts').get().n,0)
})

test('team damage is derived only when all allied contributions are known', async () => {
  const env = await makeEnv()
  const players = [mine,...['Vi','Ahri','Viktor','Yone'].map(champion=>({champion,team:'blue',isSelf:false}))]
  const filled = players.map((p,i)=>({...p,damage:i*1000}))
  const get = () => JSON.parse(env._db.prepare('SELECT data FROM matches').get().data)
  await ingest(env,{...game,participants:[...filled.slice(0,4), players[4]]})
  assert.equal(get().damage,0)
  assert.equal(get().teamDamage,undefined)
  await assert.rejects(ingest(env,{...game, participants:filled, teamDamage:9999}),{status:400})
  await ingest(env,{...game,participants:[mine,filled[4]]})
  assert.equal(get().teamDamage,10000)
  assert.equal(get().participants.length,5)
})

test('simultaneous retries and supplements preserve identity and reject same-second competing IDs', async () => {
  for (const gameId of [undefined,'347']) {
    const env = await makeEnv()
    const requests = Array.from({length:8},()=>ingest(env,{...game,gameId}))
    const inserts = await Promise.all(requests)
    assert.equal(inserts.filter(x=>x.action==='created').length,1)
    assert.equal(inserts.filter(x=>x.action==='skipped').length,7)
    assert.equal(new Set(inserts.map(x=>x.id)).size,1)
    const updates = await Promise.all([{kills:4,gameId:'347'},{deaths:1},{assists:5}].map(x=>ingest(env,{...game,...x})))
    assert.ok(updates.every(x=>x.action==='updated' && x.id===inserts[0].id))
    const {data,revision} = env._db.prepare('SELECT data,revision FROM matches').get()
    const stored = JSON.parse(data)
    assert.equal(revision,4)
    assert.deepEqual([stored.gameId,stored.kills,stored.deaths,stored.assists],['347',4,1,5])
    assert.equal(count(env),1)
  }
  const env = await makeEnv()
  const conflict = await Promise.allSettled([
    ingest(env,{...game,gameId:'347'}),
    ingest(env,{...game,gameId:'348',time:'2026-01-01T01:00:00.890Z'})
  ])
  assert.equal(conflict.filter(x=>x.status==='fulfilled').length,1)
  assert.equal(conflict.find(x=>x.status==='rejected')?.reason.status,409)
  assert.equal(count(env),1)
})

test('same-millisecond observations can gain a match link without inferring settlement LP', async () => {
  const env = await makeEnv()
  await ingest(env,{...game,gameId:'347'})
  const obs = {...account, time:'2026-01-01T01:26:00.120Z', source:'当前观测', rank:'超凡大师',lp:101}
  const linked = {...obs, source:'赛后观测',gameId:'347'}
  const first = await Promise.all([snapshot(env,obs),snapshot(env,obs)])
  assert.equal(first[0].id,first[1].id)
  assert.deepEqual(first.map(x=>x.action).sort(),['created','skipped'])
  const id = first[0].id
  assert.deepEqual(await snapshot(env,linked),{id,action:'updated'})
  for (const input of [obs,linked]) assert.deepEqual(await snapshot(env,input),{id,action:'skipped'})
  for (const change of [{lp:99},{gameId:'348'},{rank:'傲世宗师'}]) {
    await assert.rejects(snapshot(env,{...linked,...change}),{status:409})
  }
  const rows = env._db.prepare('SELECT data FROM snapshots').all()
  assert.equal(rows.length,1)
  assert.deepEqual(JSON.parse(rows[0].data),linked)
  assert.equal(JSON.parse(env._db.prepare('SELECT data FROM matches').get().data).rankSettlement,undefined)
})
