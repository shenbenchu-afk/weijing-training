import test from 'node:test'
import assert from 'node:assert/strict'
import {makeEnv,client,admin,login,origin} from '../testing/env.mjs'
import {createHash} from 'node:crypto'
const account='a1'
const game=(n=1)=>({account,region:'HN1',season:'2026',displayName:'测试',queueId:420,gameId:String(n),
  time:new Date(Date.UTC(2026,1,1,n)).toISOString(),duration:1800,champion:'Sylas',win:true,kills:4,raw:{source:'test'}})
async function ok(res){const r=await res;assert.ok(r.ok,await r.clone().text());return r.json()}
async function issue(env,req,scope){
  const {key,secret}=await ok(req('/api/admin/mcp/keys','POST',{scope,name:scope}))
  return {key,secret,req:await client(env,{Authorization:'Bearer '+secret})}
}
test('matchups separate the same opponent by position and preserve legacy notes',async()=>{
  const env=await makeEnv(),req=await admin(env)
  await ok(req('/api/matches','POST',game()))
  const base={account,champion:'Sylas',section:'matchups',opponent:'Ahri',title:'先看兵线',body:'打野可能来抓。'}
  const add=role=>req('/api/articles','POST',{...base,role})
  const list='/api/articles?account='+account+'&section=matchups&champion=Sylas'
  for(const role of ['mid','bot','top','support','jungle'])await ok(add(role))
  assert.equal((await add('off')).status,400)
  assert.equal((await req('/api/articles','POST',{...base,section:'heroes',role:'top',opponent:null})).status,400)
  const rows=(await ok(req(list+'&view=lane'))).articles
  assert.equal(new Set(rows.map(a=>a.role)).size,5)
  assert.ok(rows.every(a=>!('body' in a)&&a.opponent==='Ahri'))
  const [{id}]=(await ok(req(list+'&role=top&view=list'))).articles
  const url='/api/articles/'+id
  await ok(req(url,'PUT',{...base,revision:1}))
  assert.equal((await ok(req(url))).role,'top')
  await ok(req(url,'PUT',{...base,role:'bot',revision:2}))
  assert.equal((await ok(req(list+'&role=bot'))).articles.length,2)
  assert.equal((await ok(req(list+'&role=top'))).articles.length,0)
  env._db.prepare('UPDATE articles SET title=?,role=NULL WHERE id=?').run('河道 · 打野博弈',id)
  assert.equal((await ok(req(url))).role,'jungle')
  assert.equal((await ok(req(list+'&role=jungle&view=lane'))).articles.length,2)
  assert.equal(env._db.prepare('SELECT role FROM articles WHERE id=?').get(id).role,null)
})
test('bootstrap secret, same-origin, limited sessions, logout, invalid and scoped credentials',async()=>{
  const env=await makeEnv(),guest=await client(env)
  assert.equal((await guest('/api/session/setup','POST',login)).status,403)
  assert.equal((await guest('/api/session','POST',login,{Origin:'https://evil.example'})).status,403)
  const req=await admin(env)
  assert.equal((await guest('/api/session/setup','POST',login)).status,409)
  const [read,rw,sync]=await Promise.all(['read','read_write','sync'].map(s=>issue(env,req,s)))
  const list=await ok(req('/api/admin/mcp'))
  assert.equal(list.keys.length,3)
  assert.equal(JSON.stringify(list).includes(read.secret),false)
  assert.ok(!JSON.stringify(env._db.prepare('SELECT * FROM credentials').all()).includes(sync.secret))
  assert.equal((await guest('/api/matches','POST',game())).status,401)
  assert.equal((await read.req('/api/matches','POST',game())).status,403)
  for (const actor of [rw,sync,read])assert.equal((await actor.req('/api/admin/mcp/keys','POST',{})).status,403)
  assert.equal((await rw.req('/api/sync/matches','POST',game())).status,403)
  assert.equal((await sync.req('/api/accounts')).status,403)
  assert.deepEqual(await ok(sync.req('/api/sync/status')),{ok:true,scope:'sync',queueId:420,release:env.RELEASE})
  for(const wrong of [read.req,rw.req,req])assert.equal((await wrong('/api/sync/status')).status,403)
  assert.equal((await guest('/api/sync/status')).status,401)
  const match=await ok(sync.req('/api/sync/matches','POST',game()))
  assert.equal((await guest('/api/matches/'+match.id+'?raw=1')).status,403)
  assert.equal((await ok(read.req('/api/matches/'+match.id+'?raw=1'))).raw.source,'test')
  assert.equal((await req('/api/admin/mcp/keys/'+sync.key.id,'DELETE')).status,204)
  assert.equal((await sync.req('/api/sync/matches','POST',game())).status,401)
  assert.equal((await sync.req('/api/sync/status')).status,401)
  assert.equal((await req('/api/session','DELETE')).status,200)
  assert.equal((await req('/api/admin/mcp')).status,401)
  const next=await admin(env)
  env._db.exec('UPDATE sessions SET expires=1')
  assert.equal((await next('/api/admin/mcp')).status,401)
  for(let i=1;i<=9;i++)assert.equal((await guest('/api/session','POST',{...login,password:'no'})).status,i===9?429:401)
})
test('identity, UTC second fallback, enrichment, ambiguity, concurrent dupes, filters, 8 games/page',async()=>{
  const env=await makeEnv(),req=await admin(env)
  const add=x=>req('/api/matches','POST',x)
  const noId={...game(),gameId:null}
  const first=await ok(add(noId))
  assert.equal((await ok(add({...noId,time:'2026-02-01T09:00:00.500+08:00'}))).action,'skipped')
  assert.equal((await ok(add({...game(),damage:5000}))).id,first.id)
  assert.equal((await ok(add(noId))).action,'skipped')
  assert.equal((await ok(req('/api/matches/'+first.id))).damage,5000)
  for(const change of [{champion:'Ahri'},{duration:1801},{time:'2026-02-01T01:00:01Z'}])
    assert.equal((await add({...noId,...change})).status,409)
  assert.equal((await add({...game(),kills:999})).status,409)
  for(const change of [{duration:undefined},{queueId:430},{account:''},{raw:{authToken:'x'}},{time:'2026-02-01'},{time:'2026-02-30T10:10:00Z'}])
    assert.equal((await add({...noId,...change})).status,400)
  await ok(add({...game(),account:'a2',champion:'Ahri'}))
  await ok(add({...game(),account:'a3',region:'HN2'}))
  const results=await Promise.all([add(game(2)),add(game(2))])
  assert.ok(results.every(r=>r.ok||r.status===409))
  for(let n=3;n<=11;n++)await ok(add(game(n)))
  const list=await ok(req('/api/matches?account=a1&season=2026&champion=Sylas&status=待复盘'))
  assert.equal(list.total,11)
  assert.deepEqual(list.matches.map(m=>m.gameId),['11','10','9','8','7','6','5','4'])
  assert.equal((await ok(req('/api/matches?account=a1&page=2'))).matches.length,3)
  assert.equal((await req('/api/matches/'+first.id,'PATCH',{revision:1,kills:5})).status,409)
  await ok(req('/api/matches/'+first.id,'PATCH',{revision:2,kills:5}))
})
test('empty pool, dynamic Markdown, article links and complete independent builds',async()=>{
  const env=await makeEnv(),req=await admin(env)
  assert.deepEqual((await ok(req('/api/accounts'))).accounts,[])
  assert.deepEqual((await ok(req('/api/heroes'))).heroes.map(h=>h.id),['Sylas','Syndra','Viktor','Akali','Yone','Ahri','Galio','Azir'])
  const m=await ok(req('/api/matches','POST',game()))
  const base={account,section:'reviews',matchIds:[m.id],title:'测试',body:'$a+b$\n\n| 左 | 右 |\n|---|---|\n|1|2|\n\n~~~mermaid\nflowchart LR\nA --> B\n~~~'}
  const post=body=>req('/api/articles','POST',body)
  for(const body of ['<script>x</script>','[点](javascript:alert)','![test](https://example.org/a.jpg)','<img src=x onerror=x>','~~~mermaid\nclick A callback\n~~~','~~~svg\n<svg><foreignObject/></svg>\n~~~'])
    assert.equal((await post({...base,body})).status,400,body)
  const art=await ok(post(base))
  const put=body=>req('/api/articles/'+art.id,'PUT',body)
  await ok(put({...base,revision:1,title:'第二版'}))
  assert.equal((await put({...base,revision:1})).status,409)
  assert.equal((await put({...base,revision:2,matchIds:['gone']})).status,409)
  assert.equal((await ok(req('/api/articles/'+art.id))).matches[0].id,m.id)
  await ok(post({...base,section:'heroes',champion:'Azir'}))
  await ok(post({...base,section:'matchups',champion:'Sylas',opponent:'Ahri'}))
  assert.equal((await req('/api/matches/'+m.id,'DELETE',{revision:1})).status,409)
  await ok(req('/api/articles/'+art.id,'DELETE',{revision:2}))
  assert.equal((await ok(req('/api/matches/'+m.id))).reviewStatus,'待复盘')
  const plan={account,champion:'Sylas',role:'mid',system:'base',name:'征服者',version:'16.24.1',skills:['W','E','Q'],
    primary:[8010,8009,9105,8299],secondary:[8473,8451],shards:[5005,5008,5001],spellSets:[{spells:['SummonerFlash','SummonerDot'],condition:'对线'}],
    starters:[1056,2003],items:[3152,3020,3100,3157,3089,3135],alternatives:[[3165,'治疗多']],note:'对线'}
  await ok(req('/api/builds','POST',plan))
  const alt={...plan,role:'top',primary:[8112,8143,8137,8105],items:[4645,...plan.items.slice(1)]}
  await ok(req('/api/builds','POST',alt))
  const result=await ok(req('/api/builds?account=a1&role=top&champion=Sylas'))
  assert.deepEqual(result.builds[0].items,alt.items)
  assert.deepEqual(result.builds[0].primary,alt.primary)
})
test('registered OAuth S256 client, code single use, refresh rotation and parent revoke',async()=>{
  const env=await makeEnv()
  Object.assign(env,{MCP_CLIENT_ID:'assistant',MCP_REDIRECT_URI:'https://client.example/cb'})
  const req=await admin(env),ai=await issue(env,req,'read')
  const worker=(await import('../worker.mjs')).default
  const challenge='v'.repeat(55)
  const base={client_id:env.MCP_CLIENT_ID,redirect_uri:env.MCP_REDIRECT_URI,resource:origin+'/mcp'}
  const params=new URLSearchParams({...base,response_type:'code',code_challenge_method:'S256',state:'s',code_challenge:createHash('sha256').update(challenge).digest('base64url')})
  const form=(url,data)=>worker.fetch(new Request(origin+url,{method:'POST',body:new URLSearchParams(data),headers:{Origin:origin}}),env)
  const url='/oauth/authorize?'+params
  const consent=await form(url,{key:ai.secret})
  const location=new URL(consent.headers.get('location'))
  assert.equal(location.searchParams.get('state'),'s')
  const exchange={...base,code:location.searchParams.get('code'),code_verifier:challenge,grant_type:'authorization_code'}
  const token=args=>form('/oauth/token',args)
  assert.equal((await token({...exchange,code_verifier:'w'.repeat(44)})).status,400)
  const pair=await ok(token(exchange))
  assert.equal((await token(exchange)).status,400)
  const refresh={...base,grant_type:'refresh_token',refresh_token:pair.refresh_token}
  const next=await ok(token(refresh))
  assert.equal((await token(refresh)).status,400)
  const call=async()=> (await client(env,{Authorization:'Bearer '+next.access_token}))('/mcp','POST',{id:0,jsonrpc:'2.0',method:'ping'})
  assert.equal((await call()).status,200)
  await req('/api/admin/mcp/keys/'+ai.key.id,'DELETE')
  assert.equal((await call()).status,401)
})

test('article directory pages are ordered, bounded, filtered and carry link counts without bodies',async()=>{
  const env=await makeEnv(),req=await admin(env)
  const {id}=await ok(req('/api/matches','POST',game()))
  for(let i=0;i<14;i++)await ok(req('/api/articles','POST',{account,section:i===0?'insights':'reviews',title:'记录 '+i,summary:'摘要',body:'正文',matchIds:[id]}))
  const get=(p,section='reviews')=>ok(req('/api/articles?view=directory&account='+account+'&section='+section+'&page='+p))
  const a=await get(1),b=await get(2),other=await get(1,'insights')
  assert.equal(a.total,13)
  assert.equal(a.articles.length,12)
  assert.equal(a.hasMore,true)
  assert.equal(b.hasMore,false)
  assert.equal(other.total,1)
  assert.equal(new Set([...a.articles,...b.articles].map(r=>r.id)).size,13)
  assert.ok(a.articles.every(row=>row.matchCount===1&&!('body' in row)&&!('mediaIds' in row)&&row.date))
})
