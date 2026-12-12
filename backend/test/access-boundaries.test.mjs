import test from 'node:test'
import assert from 'node:assert/strict'
import {admin,client,makeEnv,login} from '../testing/env.mjs'

const account='scope-test'
const game={account,season:'S1',patch:'16.24.1',region:'HN1',gameId:'73',queueId:420,champion:'Ahri',
  duration:1800,time:'2026-01-02T03:00:00Z',kills:2,win:false}
async function fixture(){
  const env=await makeEnv(),request=await admin(env)
  const result=await (await request('/api/matches','POST',game)).json()
  return {env,request,id:result.id}
}
test('browser sessions reject ambiguous Bearer requests, expired failed login buckets are cleaned',async()=>{
  const {env,request}=await fixture()
  const {secret}=await (await request('/api/admin/mcp/keys','POST',{name:'ai',scope:'read_write'})).json()
  const mixed=await client(env,{Cookie:request.cookie,Authorization:'Bearer '+secret})
  for(const method of ['GET','POST','DELETE']){
    const r=await mixed('/api/session',method,method==='POST'?login:undefined)
    assert.equal(r.status,403)
    assert.equal(r.headers.has('Set-Cookie'),false)
  }
  assert.equal((await (await request('/api/session')).json()).role,'admin')
  env._db.exec("INSERT INTO attempts VALUES('obsolete',1,0)")
  const unauthenticated=await client(env)
  assert.equal((await unauthenticated('/api/session','POST',{...login,password:'bad'})).status,401)
  assert.equal(env._db.prepare("SELECT count(*) AS n FROM attempts WHERE bucket='obsolete'").get().n,0)
  assert.equal((await request('/api/session','DELETE')).status,200)
  assert.equal(env._db.prepare('SELECT count(*) AS n FROM sessions').get().n,0)
})
test('MCP schema guards nullable edits, malformed arrays and nested fields before any mutation',async()=>{
  const {env,request,id}=await fixture()
  const {secret}=await (await request('/api/admin/mcp/keys','POST',{name:'ai',scope:'read_write'})).json()
  const ai=await client(env,{Authorization:'Bearer '+secret})
  const call=async params=>(await ai('/mcp','POST',{id:1,jsonrpc:'2.0',method:'tools/call',params})).json()
  const edit={id,revision:1}
  for (const [name,args] of [
    ['correct_match',{...edit,kills:null}],['correct_match',{...edit,win:'false'}],
    ['correct_match',{...edit,rankSettlement:{deltaLP:1,source:'sample',extra:true}}],
    ['correct_match',{...edit,rankSettlement:{deltaLP:1}}],
    ['list_matches',{account,page:'1'}],['list_accounts',null],
    ['save_training_cycle',{account,round:1,matchIds:[id,null],revision:0}],
    ['save_training_cycle',{account,round:1,matchIds:[id,0,null],revision:0}],
    ['set_preferences',{account,historyStart:101}],['set_preferences',{account,position:'bot'}]
  ])assert.equal((await call({name,arguments:args})).error.code,-32602,name)
  const match=await (await request('/api/matches/'+id)).json()
  assert.equal(match.revision,1)
  assert.equal(match.kills,2)
  const accepted=await call({name:'save_training_cycle',arguments:{account,revision:0,round:12,matchIds:[id,null,null]}})
  assert.equal(accepted.result.structuredContent.round,12)
})
test('statistics reject mixed revisions during profile, match and reference reads, before analysis persistence',async()=>{
  for(const phase of ['before','after']){
    const {env,request}=await fixture()
    const batch=env.DB.batch
    env.DB.batch=async statements=>{
      const change=()=>env._db.exec("UPDATE accounts SET season='S2'")
      if(phase==='before')change()
      const result=await batch(statements)
      if(phase==='after')change()
      return result
    }
    const res=await request('/api/analyses','POST',{account,kind:'stats'})
    assert.equal(res.status,409)
    assert.equal((await res.json()).code,'stats_changed')
    assert.equal(env._db.prepare('SELECT count(*) AS n FROM analyses').get().n,0)
  }
})
test('account observations cannot be joined to a different queue and never synthesize a settlement',async()=>{
  const {env,request}=await fixture()
  env._db.exec("UPDATE matches SET data=json_set(data,'$.queueId',440)")
  const {region,season,gameId}=game
  const res=await request('/api/snapshots','POST',{account,region,season,gameId,time:'2026-01-02T03:35:00Z',
    rank:'钻石',division:'II',lp:45,source:'测试观测'})
  assert.ok(res.ok)
  const report=await (await request('/api/rank?account='+account)).json()
  assert.equal(report.total,0)
  assert.equal(report.current.matchId,null)
  assert.equal(report.ranked.known,0)
})
