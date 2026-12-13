// Repeatable comparison on the same SQLite engine as the backend tests.
// An isolated :memory: DB keeps generated data away from user archives.
import {makeEnv} from './env.mjs'
import {statsRoute} from '../stats.mjs'
import {matchRoute} from '../matches.mjs'
import {libraryRoute} from '../library.mjs'
import {writeFile} from 'node:fs/promises'
const env=await makeEnv()
const db=env._db
const count=1050
const epoch=Date.parse('2025-12-30T09:00:00Z')
const profile={account:'bench',region:'HN1',season:'S1'}
const iso=ms=>new Date(ms).toISOString()
db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?,?)').run('bench','HN1','测试','S1','16.24.1',iso(epoch))
const game=db.prepare('INSERT INTO matches VALUES(?,?,?,?,?,?,?,?,?,?,?,?)')
const note=db.prepare('INSERT INTO articles VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,NULL)')
db.exec('BEGIN')
for(let i=0;i<count;i++){
  const start=epoch-i*3600000
  const row={...profile,time:iso(start),gameId:String(i+1000),duration:1650,champion:i%2?'Sylas':'Ahri',role:'中路',queueId:420,
    win:i%2===0,patch:'16.24.1',kills:i%9,deaths:i%5,assists:8,damage:14000+i,gold:9600+i,cs:180,teamDamage:69000,
    participants:Array(10).fill({team:'blue',champion:'Lux',name:'测试',items:[1056,2003],kills:3,assists:7,deaths:5,cs:171,damage:18002,gold:11190}),
    rankSettlement:{rank:'钻石',division:'I',lp:i%100,deltaLP:i%2?-16:20,source:'结算'}}
  game.run('g-'+i,row.account,row.region,row.season,row.gameId,start,row.duration,row.champion,row.role,JSON.stringify(row),null,1)
  note.run('a-'+i,row.account,'reviews',null,null,'测试'+i,'训练'.repeat(100),'简述','markdown',null,null,iso(start),iso(start),1)
}
db.exec('COMMIT')
const queries={
  history:"SELECT id FROM matches WHERE account='bench' ORDER BY start_ms DESC,id DESC LIMIT 8",
  champion:"SELECT id FROM matches WHERE account='bench' AND champion='Ahri' ORDER BY start_ms DESC,id DESC LIMIT 8",
  reviews:"SELECT id FROM articles WHERE account='bench' AND section='reviews' ORDER BY created_at DESC,id DESC LIMIT 20",
  ranked:"SELECT id FROM matches WHERE account='bench' AND region='HN1' AND season='S1' ORDER BY start_ms DESC,id DESC LIMIT 20"
}
const plan=Object.fromEntries(Object.entries(queries).map(([key,query])=>[key,db.prepare('EXPLAIN QUERY PLAN '+query).all().map(r=>r.detail)]))
const chart=process.argv.includes('--chart')?{view:'chart'}:{}
const measure=async task=>{
  const times=[]
  let bytes=0,pages=0
  for(let i=0;i<8;i++){
    const start=performance.now()
    bytes=0
    pages=0
    for(let page=1; ;page++){
      const result=await task(page)
      bytes+=Buffer.byteLength(JSON.stringify(result))
      pages++
      if(!result.more)break
    }
    if(i)times.push(performance.now()-start)
  }
  return {ms:Number(times.sort((a,b)=>a-b)[3].toFixed(2)),bytes,pages}
}
const stats=(kind,params={})=>measure(async page=>{
  const result=await statsRoute(env,'GET','/api/'+kind,{account:'bench',...params,...chart,page},{scope:'guest'})
  const total=kind==='rank'&&chart.view?result.snapshotTotal:Math.max(result.total,result.snapshotTotal??0)
  return {...result,more:page*result.pageSize<total}
})
const data={count,plan,rank:await stats('rank'),recent:await stats('stats'),all:await stats('stats',{range:'all'}),
  matches:await measure(page=>matchRoute(env,'GET','/api/matches',{account:'bench',view:'list',page})),
  articles:await measure(page=>libraryRoute(env,'GET','/api/articles',{account:'bench',section:'reviews',view:'list',page}))}
console.log(JSON.stringify(data))
if(process.argv[2]?.endsWith('.json'))await writeFile(process.argv[2],JSON.stringify(data,null,2))
db.close()
