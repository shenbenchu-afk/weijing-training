import test from 'node:test'
import assert from 'node:assert/strict'
import {makeEnv,admin,client} from '../testing/env.mjs'
const account='cycle-1',path='/api/training-cycle'
async function ok(response){const r=await response;assert.ok(r.ok,await r.clone().text());return r.json()}
test('manual cycles isolate history, enforce revisions, support replacements and follow real reviews',async()=>{
  const env=await makeEnv(),req=await admin(env),guest=await client(env)
  const add=async(n,who=account)=>(await ok(req('/api/matches','POST',{account:who,region:'HN1',season:'2026',gameId:String(n),queueId:420,
    time:new Date(Date.UTC(2026,1,1,n)).toISOString(),duration:1100,champion:'Yone',win:false}))).id
  const [a,b,c,d]=await Promise.all([1,2,3,4].map(i=>add(i)))
  const other=await add(5,'other')
  const read=()=>ok(guest(path+'?account='+account))
  const save=(revision,matchIds,round=12)=>req(path,'PUT',{account,round,revision,matchIds})
  assert.deepEqual((await read()).matchIds,[null,null,null])
  assert.equal((await guest(path,'PUT',{})).status,401)
  assert.equal((await save(0,[a,b,other])).status,400)
  assert.equal((await save(0,[a,b,a])).status,400)
  assert.equal((await ok(save(0,[a,b,c]))).round,12)
  assert.equal((await save(0,[c,b,d])).status,409)
  await ok(save(1,[c,a,b]))
  const review=matchId=>ok(req('/api/articles','POST',{account,body:'已完成',title:'回看',section:'reviews',matchIds:[matchId]}))
  const article=await review(b)
  assert.equal((await read()).reviewed,1)
  const swapped=await ok(save(2,[c,a,d]))
  assert.equal(swapped.reviewed,0)
  for(const [i,mid] of [d,a,c].entries()){
    await review(mid)
    assert.equal((await read()).reviewed,i+1)
  }
  await add(6)
  assert.equal((await read()).round,12)
  const advance=()=>req(path+'/next','POST',{account,revision:3})
  const next=await ok(advance())
  assert.equal(next.round,13)
  assert.equal(next.reviewed,0)
  assert.equal((await advance()).status,409)
  const history=await ok(req(path+'/history?account='+account))
  assert.deepEqual(history.cycles[0].matchIds,[c,a,d])
  assert.equal(history.cycles[0].reviewed,3)
  assert.equal((await ok(req('/api/articles/'+article.id))).matches[0].time,new Date(Date.UTC(2026,1,1,2)).toISOString())
  assert.equal((await ok(req('/api/matches?account='+account))).total,5)
})
