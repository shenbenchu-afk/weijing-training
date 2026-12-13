// Runs only against a private, empty loopback runtime. No production endpoints or stored keys.
import assert from 'node:assert/strict'
export async function seed(origin,password,n=25,readerTest=false) {
  assert.match(origin,/^http:\/\/127\.0\.0\.1:\d+$/)
  let cookie
  async function request(path,data,auth='',method=data?'POST':'GET'){
    const response=await fetch(origin+'/api/'+path,{method,cache:'no-store',redirect:'error',headers:{
      Origin:origin,'Content-Type':'application/json','X-WJ-Request':'1',
      ...(auth?{Authorization:'Bearer '+auth}:cookie?{Cookie:cookie}:{})},body:data?JSON.stringify(data):undefined})
    if(!response.ok)throw Error(path+' '+response.status+' '+(await response.json()).message)
    if(response.headers.has('set-cookie'))cookie=response.headers.get('set-cookie').split(';')[0]
    return response.status===204?null:response.json()
  }
  const session=await request('session')
  if(!session.setupRequired)throw new Error('测试需要全新独立数据库。')
  await request('session/setup',{username:'admin',password})
  const {secret}=await request('admin/mcp/keys',{name:'界面联调',scope:'sync'})
  const account='blue',profile={account,season:'2026',region:'HN1',displayName:'峡谷训练#CN1'}
  const ids=[]
  const champions=['Sylas','Syndra','Viktor','Akali','Yone','Ahri','Galio','Azir']
  const teams=['blue','red'],roles=['上路','打野','中路','下路','辅助']
  for(let i=0;i<n;i++){
    const champion=champions[i%8],win=i%3!==1
    const rest=['Malphite','LeeSin','Jinx','Braum','Gnar','Elise','Orianna','Ashe','Lux']
    const participants=teams.flatMap(team=>roles.map(role=>{
      const isSelf=team==='blue'&&role==='中路'
      return {team,isSelf,role,champion:isSelf?champion:rest.shift(),name:isSelf?profile.displayName:role+team,
        kills:isSelf?3+i%9:3,deaths:2+i%4,assists:5,damage:13480+i*99,gold:10800+i*17,cs:152+i%41,
        spells:['SummonerFlash','SummonerDot'],items:[1056,3020,3152,3100,3157],keystone:8010,secondary:8400}
    }))
    const game={...profile,queueId:420,patch:'16.24.1',gameId:String(2026200+i),duration:1544,
      champion,time:new Date(Date.UTC(2026,8,23,i)).toISOString(),win,participants,
      rankSettlement:{rank:'钻石',division:'II',lp:(i*6+18)%100,deltaLP:win?24:-18,source:'赛后结算',kind:'regular'}}
    if(i===0){delete game.gameId;delete game.rankSettlement}
    const result=await request('sync/matches',game,secret)
    ids.push(result.id)
    if(i===n-1)assert.equal((await request('sync/matches',game,secret)).action,'skipped')
  }
  await request('sync/snapshots',{...profile,time:new Date(Date.UTC(2026,8,23,n)).toISOString(),rank:'钻石',division:'II',lp:76,source:'段位记录'},secret)
  await request('training-cycle',{account,round:12,revision:0,matchIds:ids.slice(-3)},'','PUT')
  const media=await request('media',{base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='})
  let review
  for(const [section,title,champion,opponent] of [
    ['reviews','先锋团之前的两波兵线'],['reviews','边线推进后的视野交接'],['insights','优先判断兵线交汇时间'],
    ['heroes','找好团战里的第二次进场','Sylas'],['heroes','把被动普攻留进连招','Sylas'],
    ['matchups','球的位置决定换血距离','Sylas','Orianna'],['matchups','抢二后的兵线处理','Sylas','Orianna'],['matchups','魅惑与位移','Sylas','Ahri']
  ]){
    const row=await request('articles',{account,section,title,champion,opponent,
      body:'## 先看下一波兵线\n\n中路兵线进塔以后，再决定如何走进河道。**保留位移**，和打野一起移动。\n\n- 标记敌方打野的位置\n- 确认队友的支援时间\n\n![记录]('+media.url+')',
      summary:'推完线再靠近河道，提前考虑视野范围与撤退路线。',matchIds:[ids.at(section==='reviews'&&review?-2:-1)]})
    if(section==='reviews'&&!review)review=row.id
  }
  for(const [role,title] of [['top','上路长线的退路'],['jungle','野区入口的视野']]){
    await request('articles',{account,section:'matchups',champion:'Sylas',opponent:'Orianna',role,title,body:title})
  }
  let rich
  if(readerTest){
    for(const opponent of ['Akali','Yone','Sylas','Orianna','Ahri','Viktor','Ashe']){
      const role=opponent==='Ashe'?'bot':'mid'
      await request('articles',{account,section:'matchups',champion:'Syndra',opponent,role,
        title:'辛德拉对位 '+opponent,body:'分路检查 '+role})
    }
    for(let i=0;i<13;i++)await request('articles',{account,section:'reviews',title:'目录分页检查 '+i,body:'记录正文',matchIds:[ids.at(-1)]})
    const body=[
      '```mermaid','flowchart LR','A[Push] --> B[River]','```','',
      ...Array(34).fill('先确认河道视野，再决定推线的时间。\n'),
      '```dot','digraph G { mid -> river; river -> dragon }','```','',
      '```chart','{"values":[2,4,3],"labels":["A","B","C"]}','```','',
      '```rift','{"route":[[100,100],[3860,2121]],"wards":[{"name":"草丛","x":1200,"y":4621}]}','```','',
      '```svg','<svg viewBox="0 0 120 35"><circle cx="18" cy="17" r="14" fill="#bbb"/></svg>','```'
    ].join('\n')
    rich=(await request('articles',{account,section:'insights',title:'视野流转',body})).id
  }
  const plan={account,champion:'Sylas',role:'mid',system:'base',name:'征服者',version:'16.24.1',skills:['W','E','Q'],
    primary:[8010,8009,9105,8299],secondary:[8473,8451],shards:[5005,5008,5001],
    spellSets:[{spells:['SummonerFlash','SummonerDot'],condition:'对线压制'},{spells:['SummonerFlash','SummonerTeleport'],condition:'边线支援'}],
    starters:[1056,2003],items:[3152,3020,3100,3157,3089,3135],alternatives:[[3165,'敌方有大量回复时']],note:'先打出被动，再接下一段技能。'}
  await request('builds',plan)
  const burst={...plan,system:'burst',name:'电刑',skills:['Q','W','E'],primary:[8112,8143,8137,8105],items:[4645,...plan.items.slice(1)]}
  await request('builds',burst)
  await request('builds',{...burst,role:'top'})
  await request('session',null,'','DELETE')
  return {review,ids,rich}
}
