import {all,first,run,stmt,guard,fields,check,exists,fail,int,key,id,now,page,changed} from './common.mjs'
import {selection,matchView} from './matches.mjs'
async function plans(env,rows){
  const ids=[...new Set(rows.flatMap(r=>[r.a,r.b,r.c]).filter(Boolean))]
  const matches=new Map()
  if(ids.length){
    const list=await all(env,'SELECT '+selection+' FROM matches m WHERE m.id IN ('+ids.map(()=>'?').join(',')+')',...ids)
    for(const row of list)matches.set(row.id,matchView(row))
  }
  return rows.map(r=>{
    const matchIds=[r.a,r.b,r.c]
    const slots=matchIds.map(mid=>matches.get(mid)??null)
    const reviewed=slots.filter(m=>m?.reviewIds.length).length
    return {id:r.id,account:r.account,round:r.round,revision:r.revision,matchIds,closedAt:r.closed_at,slots,
      filled:slots.filter(Boolean).length,reviewed,progress:reviewed+'/3'}
  })
}
export async function cycleRoute(env,method,path,input){
  const account=key(input.account)
  exists(await first(env,'SELECT id FROM accounts WHERE id=?',account))
  if(path==='/api/training-cycle/history'&&method==='GET'){
    const p=page(input)
    const rows=await all(env,'SELECT * FROM cycles WHERE account=? AND closed_at IS NOT NULL ORDER BY revision DESC LIMIT 21 OFFSET ?',account,(p-1)*20)
    return {page:p,hasMore:rows.length>20,cycles:await plans(env,rows.slice(0,20))}
  }
  const current=()=>first(env,'SELECT * FROM cycles WHERE account=? AND closed_at IS NULL',account)
  const row=await current()
  const active=path==='/api/training-cycle'
  if(method==='GET'&&active)return (await plans(env,[row??{id:null,account,round:1,revision:0,a:null,b:null,c:null,closed_at:null}]))[0]
  const rev=int(input.revision,'revision')
  if(rev!==(row?.revision??0))fail(409,'revision_conflict','训练安排已修改，请重新读取。')
  if(method==='PUT'&&active){
    fields(input,['account','round','revision','matchIds'])
    const round=int(input.round,'round',1,999999)
    const list=input.matchIds
    check(Array.isArray(list)&&list.length===3,'一轮须有三个位置。')
    const ids=list.filter(mid=>mid!==null).map(mid=>key(mid))
    check(new Set(ids).size===ids.length,'一轮的三场必须不同。')
    if(ids.length){
      const selected=await all(env,'SELECT id FROM matches WHERE account=? AND id IN (?,?,?)',account,...list)
      check(selected.length===ids.length,'请选择该账号的历史对局。')
    }
    if(row)changed(await run(env,'UPDATE cycles SET round=?,a=?,b=?,c=?,revision=revision+1 WHERE id=? AND revision=? AND closed_at IS NULL',round,...list,row.id,rev))
    else await run(env,'INSERT INTO cycles VALUES(?,?,?,?,?,?,1,NULL)',id(),account,round,...list)
  }else if(method==='POST'&&path==='/api/training-cycle/next'){
    fields(input,['account','revision'])
    check(row?.a&&row.b&&row.c&&row.round<999999,'请先选齐三场，且轮次须小于 999999。')
    await env.DB.batch([
      stmt(env,'UPDATE cycles SET closed_at=? WHERE id=? AND revision=? AND closed_at IS NULL',now(),row.id,rev),
      ...guard(env),stmt(env,'INSERT INTO cycles VALUES(?,?,?,NULL,NULL,NULL,?,NULL)',id(),account,row.round+1,rev+1)
    ])
  }else fail(405,'method','不支持该操作。')
  return (await plans(env,[await current()]))[0]
}
