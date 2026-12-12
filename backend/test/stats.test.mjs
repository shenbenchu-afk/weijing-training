import test from 'node:test';
import assert from 'node:assert/strict';
import {statsRoute,validateStatRow} from '../stats.mjs';
import {makeEnv} from '../testing/env.mjs';
import {summarizeComparison} from '../../src/shared/stats.mjs';

const epoch = Date.parse('2025-11-20T08:00:00.000Z');
const iso = ms=>new Date(ms).toISOString();
const base = {account:'me',region:'CN1',season:'S2'};
const asAdmin = (env,path,input,method='GET',scope='admin') =>
  statsRoute(env,method,'/api/'+path,input,{scope});
async function setup() {
  const env = await makeEnv();
  for (const [account,region] of [['me','CN1'],['other','CN2']]) {
    env._db.prepare('INSERT INTO accounts VALUES (?,?,?,?,?,?)').run(
      account,region,account,'S2','16.24',iso(epoch)
    );
  }
  return env;
}
function add(env,i,record={}) {
  const game = {...base,id:'m-'+i,gameId:String(i),time:iso(epoch-i*3600000),duration:1200,champion:'Sylas',
    role:'中路',queueId:420,win:i%2===0,patch:'16.24.100.1',kills:i%12,assists:i%7,deaths:i%3,
    damage:i*1000,teamDamage:i*4000,gold:10000,cs:100+i,...record};
  env._db.prepare('INSERT INTO matches VALUES(?,?,?,?,?,?,?,?,?,?,?,?)').run(game.id,game.account,
    game.region,game.season,game.gameId,Date.parse(game.time),game.duration,game.champion,
    game.role,JSON.stringify(game),null,1);
  return game;
}
function observe(env,time,rank) {
  const snapshot = {...base,time:iso(time),rank:'钻石',division:'II',lp:60,source:'测试快照',...rank};
  env._db.prepare('INSERT INTO snapshots VALUES(?,?,?,?,?,?)').run('s-'+time,snapshot.account,snapshot.region,
    snapshot.season,snapshot.time,JSON.stringify(snapshot));
}
function checkRows(env) {
  for (const table of ['preferences','benchmarks','analyses']) {
    for (const row of env._db.prepare('SELECT * FROM '+table).all()) {
      assert.ok(validateStatRow(table,row));
    }
  }
}
const standard = {region:'CN1',version:'16.24.100.1',hero:'all',position:'all',rank:'钻石',date:'2025-11-19',
  source:'https://data.example.test/fixture',scope:'测试比赛均值',sampleCount:4,values:{dpm:700,kda:3},counts:{dpm:4}};

test('filtered ordinal range is inclusive, independent of season & current range, clamp only by available games',async()=>{
  const env = await setup();
  const matches = [];
  for (let i=0;i<220;i++) matches.push(add(env,i,{
    season:i<12?'S2':'S1',champion:i%2?'Vi':'Sylas',role:i%2?'打野':'中路',cs:i%4?null:i
  }));
  add(env,221,{account:'other',region:'CN2',time:iso(epoch+10000)});
  const filters = {account:'me',hero:'Sylas',position:'中路',range:'season',historyStart:'50',historyEnd:'80'};
  const stats = await asAdmin(env,'stats',filters,'GET','guest');
  assert.deepEqual(stats.historyRange,{requestedStart:50,requestedEnd:80,actualStart:50,actualEnd:80,availableCount:100});
  assert.deepEqual(stats.historyIds,[...Array(31)].map((_,i)=>'m-'+(98+2*i)));
  assert.equal(stats.total,6);
  assert.deepEqual(stats.matches.map(m=>m.id),['m-0','m-2','m-4','m-6','m-8','m-10']);
  assert.equal(stats.series.at(-1).sampleCount,31);
  assert.equal(stats.series.at(-1).period.start,matches[158].time);
  assert.equal(stats.series.at(-1).period.end,iso(Date.parse(matches[98].time)+1200000));
  assert.equal(stats.series[0].counts.cspm,3);
  assert.equal(stats.series[0].counts.share,5);
  assert.equal(stats.matches[0].values.share,null);
  assert.equal(stats.matches[0].normalized.survival,1);
  assert.equal(stats.matches[0].values.kda,0);
  const compare = summarizeComparison(matches.slice(0,12).filter((_,i)=>i%2===0));
  for (const [key,value] of Object.entries(compare.values)) {
    assert.ok(Math.abs(value-stats.series[0].values[key])<1e-9,key);
  }
  const all = await asAdmin(env,'stats',{account:'me',range:'all',page:3});
  assert.equal(all.total,220);
  assert.equal(all.matches.length,20);
  assert.equal(all.matches[0].id,'m-200');
  assert.equal((await asAdmin(env,'stats',{account:'me',hero:'pool',range:'all'})).total,110);
  assert.equal((await asAdmin(env,'stats',{account:'me',range:10,page:2})).matches.length,0);
  assert.equal((await asAdmin(env,'stats',{account:'me',historyStart:5})).series.at(-1).sampleCount,1);
  for (const [a,b] of [[0,1],[1,101],[1.5,2],[4,2],[null,2],[undefined,4]]) {
    await assert.rejects(asAdmin(env,'stats',{...filters,historyStart:a,historyEnd:b}),{status:400});
  }
});

test('empty result, zero denominator, unavailable metric and distinct preferences',async()=>{
  const env = await setup();
  const profile = {account:'me'};
  const empty = await asAdmin(env,'stats',profile);
  assert.equal(empty.series.length,8);
  assert.equal(empty.series[0].period,null);
  assert.equal(empty.series[0].values.kda,null);
  assert.equal(empty.series[1].sampleCount,null);
  assert.equal(empty.winRate,null);
  assert.equal(empty.historyRange.actualEnd,null);
  add(env,0,{deaths:0,assists:3,kills:2,damage:10,teamDamage:0,gold:0});
  add(env,1,{deaths:null,assists:null,kills:null,damage:null,cs:null,gold:null});
  const saved = await asAdmin(env,'stats/preferences',{...profile,historyStart:2,historyEnd:20},'PUT');
  assert.equal(saved.range,'10');
  await asAdmin(env,'stats/preferences',{...profile,range:'season',position:'中路'},'PUT');
  const stats = await asAdmin(env,'stats',profile);
  assert.deepEqual(stats.historyRange,{requestedStart:2,requestedEnd:20,actualStart:2,actualEnd:2,availableCount:2});
  assert.equal(stats.filters.range,'season');
  assert.equal(stats.series[0].sampleCount,2);
  assert.equal(stats.series[0].validCount,1);
  assert.equal(stats.series[0].values.kda,5);
  assert.equal(stats.series[0].values.share,null);
  assert.equal(stats.series[0].values.conversion,null);
  assert.equal(stats.series[0].values.gpm,0);
  assert.equal(stats.series.at(-1).values.survival,null);
  await asAdmin(env,'stats/preferences',{...profile,historyStart:1},'PUT');
  const loaded = await asAdmin(env,'stats/preferences',profile);
  assert.equal(loaded.range,'season');
  assert.equal(loaded.historyEnd,1);
  assert.equal((await asAdmin(env,'stats/preferences',{account:'other'})).range,'10');
  await assert.rejects(asAdmin(env,'stats/preferences',{...profile,range:'20'},'PUT','read'),{status:403});
  await assert.rejects(asAdmin(env,'stats',profile,'GET','sync'),{status:403});
  checkRows(env);
});

test('matching benchmark only, strict provenance and immutable evidence across edits',async()=>{
  const env = await setup();
  add(env,1);
  const me = {account:'me'};
  for (const change of [
    {date:'2025-02-30'},{source:'javascript:alert(1)'},{source:'https://usr:pass@exam.ple/'},
    {scope:'<script>'},{sampleCount:2},{values:{share:101}},{values:{survival:-1}},
    {values:{}},{version:''},{source:''},{demo:true},{aggregation:'weighted'},{queueId:440}
  ]) await assert.rejects(asAdmin(env,'benchmarks',{...standard,...change},'POST'),{status:400});
  const entry = await asAdmin(env,'benchmarks',standard,'POST','read_write');
  const stats = await asAdmin(env,'stats',me);
  const diamond = stats.series[3];
  assert.equal(diamond.reference.id,entry.id);
  assert.equal(diamond.values.dpm,700);
  assert.equal(diamond.values.gpm,null);
  assert.equal(diamond.counts.kda,null);
  assert.equal(diamond.counts.dpm,4);
  assert.equal((await asAdmin(env,'stats',{...me,position:'中路'})).series[3].reference,null);
  const snapshot = await asAdmin(env,'analyses',{...me,kind:'stats',comment:'按有效值核对'},'POST');
  assert.equal(snapshot.evidence.series[3].reference.id,entry.id);
  const path = 'benchmarks/'+entry.id;
  await asAdmin(env,path,{...standard,revision:1,region:'CN2'},'PUT');
  assert.equal((await asAdmin(env,'stats',me)).series[3].reference,null);
  await assert.rejects(asAdmin(env,path,{revision:1},'DELETE'),{status:409});
  await asAdmin(env,path,{revision:2},'DELETE');
  assert.equal((await asAdmin(env,'benchmarks',{})).items.length,0);
  await asAdmin(env,'benchmarks',standard,'POST');
  add(env,2,{patch:'16.24.100.2'});
  assert.equal((await asAdmin(env,'stats',me)).series[3].reference,null);
  const stored = (await asAdmin(env,'analyses',{...me,kind:'stats'})).items[0];
  assert.deepEqual(stored,snapshot);
  checkRows(env);
});


test('rank is account-only, snapshots never fill missing settlements, documented LP and rank evidence survive',async()=>{
  const env = await setup();
  const me = {account:'me'};
  for (let i=0;i<8;i++) add(env,i,{
    champion:i%2?'Sylas':'Vi',role:i%2?'中路':'打野',
    rankSettlement:i===0 ? null : i===1 ? {deltaLP:0,kind:'special',source:'测试结算'}
      : {deltaLP:i%2?-17:25,source:'测试结算',rank:'钻石',division:'II',lp:10+i},
    selfTeam:'blue',participants:[
      {isSelf:true,team:'blue',rankAtMatch:{rank:'钻石',division:'II'}},
      {team:'red',rankAtMatch:{rank:'钻石',division:'I'}},
      {team:'blue',rankAtMatch:{rank:'钻石',division:'I'}}
    ]
  });
  observe(env,epoch+1300000,{gameId:'0',lp:66});
  observe(env,epoch-10*3600000,{lp:54});
  observe(env,epoch+2000000,{season:'S1',lp:0});
  const view = await asAdmin(env,'rank',{...me,position:'中路',hero:'Sylas',range:10});
  const {ranked} = view;
  assert.equal(view.total,8);
  assert.equal(view.current.lp,66);
  assert.equal(view.current.matchId,'m-0');
  assert.equal(view.snapshotTotal,8);
  assert.equal(view.trendSnapshots[1].timeBasis,'gameEnd');
  assert.equal(view.trendSnapshots[1].time,iso(epoch-7*3600000+1200000));
  assert.equal(view.trendSnapshots.at(-1).timeBasis,'snapshot');
  assert.equal(view.matches[0].rankSettlement,null);
  assert.equal(ranked.net,12);
  assert.equal(ranked.known,7);
  assert.equal(ranked.points.at(-1).settlement,null);
  assert.equal(ranked.points.at(-2).settlement.lp,0);
  assert.equal(ranked.wins.average,25);
  assert.equal(ranked.losses.average,17);
  assert.equal(ranked.losses.count,3);
  assert.equal(ranked.estimateOnly,true);
  assert.match(ranked.verdict,/可能高于/);
  assert.equal(ranked.lobby.tendency.opponents,1);
  assert.deepEqual(ranked,(await asAdmin(env,'rank',me)).ranked);
  const entry = await asAdmin(env,'analyses',{...me,kind:'rank',comment:'核对'},'POST');
  assert.deepEqual(entry.evidence.ranked,ranked);
  observe(env,epoch+3100000,{lp:82});
  const path = 'analyses/'+entry.id;
  const edited = await asAdmin(env,path,{comment:'已核对',revision:1},'PUT');
  assert.equal(edited.evidence.current.lp,66);
  assert.equal((await asAdmin(env,'rank',me)).current.lp,82);
  await assert.rejects(asAdmin(env,path,{comment:'新评论',revision:1},'PUT'),{status:409});
  await assert.rejects(asAdmin(env,path,{comment:'<svg onload=foo />'},'PUT'),{status:400});
  await assert.rejects(asAdmin(env,path,{comment:'核对',evidence:{}},'PUT'),{status:400});
  checkRows(env);
  assert.throws(()=>validateStatRow('analyses',{account:'other',data:JSON.stringify(edited)}));
  await asAdmin(env,path,{},'DELETE');
  await assert.rejects(asAdmin(env,path,{}),{status:404});
});

test('past LP sparse or unknown, rank pages use stable scope',async()=>{
  const env = await setup();
  const me = {account:'me'};
  const empty = await asAdmin(env,'rank',me);
  assert.equal(empty.current,null);
  assert.equal(empty.ranked.known,0);
  for (let i=0;i<106;i++) {
    add(env,i);
    observe(env,epoch-i*3600000,{lp:i%100});
  }
  const report = await asAdmin(env,'rank',{...me,page:2});
  assert.equal(report.matches.length,6);
  assert.equal(report.trendSnapshots.length,6);
  assert.equal(report.current.lp,0);
  assert.equal(report.ranked.points.length,20);
  assert.equal(report.ranked.known,0);
  assert.equal(report.ranked.wins.average,null);
  assert.match(report.ranked.verdict,/缺少逐场结算/);
  assert.ok(report.matches.every(m=>m.rankSettlement===null));
});


test('single account rank node when the linked observation confirms identical settlement and no other queues',async()=>{
  const env = await setup();
  add(env,1,{rankSettlement:{rank:'钻石',division:'II',lp:60,deltaLP:-18,source:'测试结算'}});
  observe(env,epoch,{gameId:'1'});
  add(env,2,{queueId:440,rankSettlement:{rank:'钻石',division:'II',lp:78,deltaLP:19,source:'测试结算'}});
  const rank = await asAdmin(env,'rank',{account:'me'});
  assert.equal(rank.total,1);
  assert.equal(rank.snapshotTotal,1);
  assert.equal(rank.current.timeBasis,'snapshot');
  assert.equal(rank.current.matchId,'m-1');
  assert.equal(rank.ranked.points[0].settlement.lp,-18);
  assert.equal((await asAdmin(env,'stats',{account:'me'})).total,1);
});


test('optional PC adapters merge pages, preserve account rank scope and reject mixed revisions',async()=>{
  const {loadComparisonReport,loadRankReport} = await import('../stats-client.mjs');
  const env = await setup();
  for (let i=0;i<102;i++) {
    add(env,i);
    observe(env,epoch-i*3600000,{lp:i%100});
  }
  const request = async url=>{
    const {pathname,searchParams} = new URL(url,'https://test.example');
    return Response.json(await statsRoute(env,'GET',pathname,Object.fromEntries(searchParams),{scope:'guest'}));
  };
  const stats = await loadComparisonReport({account:'me',range:'all',metric:'kda'},{request});
  assert.equal(stats.matches.length,102);
  const rank = await loadRankReport({account:'me',hero:'Vi'},{request});
  assert.equal(rank.matches.length,102);
  assert.equal(rank.snapshots.get('S2')[0].lp,1);
  assert.equal(rank.ranked.observations.at(-1).lp,0);
  await assert.rejects(loadRankReport({account:'me'},{request:async url=>{
    if (url.endsWith('page=2')) observe(env,epoch+1000,{lp:63});
    return request(url);
  }}),{status:409,code:'stats_changed'});
});

// Web chart projections preserve every point and the sample/revision contract of the full API.
test('chart and full reports match for 512 games, missing results and multiple history pages',async()=>{
  const {loadComparisonReport,loadRankReport}=await import('../stats-client.mjs');
  const env=await setup();
  for(let i=0;i<512;i++){
    add(env,i,{win:i%7===0?null:i%2===0,champion:i%3?'Ahri':'Sylas'});
    observe(env,epoch-i*3600000,{lp:i%100});
  }
  const request=async url=>{
    const {pathname,searchParams}=new URL(url,'https://local.example');
    return Response.json(await statsRoute(env,'GET',pathname,Object.fromEntries(searchParams),{scope:'guest'}));
  };
  const params={account:'me',historyStart:50,historyEnd:80};
  for(const range of ['10','20','100','season','all']){
    const [full,light]=await Promise.all([undefined,'chart'].map(view=>loadComparisonReport({...params,range},{request,view})));
    for(const key of ['series','historyRange','historyIds','filters','dataRevision','winRate','total'])assert.deepEqual(light[key],full[key],key);
    assert.deepEqual(light.matches,full.matches.map(({champion,id,time,values})=>({champion,id,time,values})));
    assert.equal(light.historyIds.length,31);
    assert.equal(light.total,Number(range)||512);
  }
  const [full,light]=await Promise.all([undefined,'chart'].map(view=>loadRankReport(params,{request,view})));
  assert.equal(light.known,full.matches.filter(m=>typeof m.win==='boolean').length);
  assert.equal(light.wins,full.matches.filter(m=>m.win===true).length);
  assert.deepEqual(light.trendSnapshots,full.trendSnapshots);
  assert.deepEqual(light.ranked,full.ranked);
  assert.equal(light.total,full.total);
  assert.equal(light.matches.length,0);
  await assert.rejects(loadRankReport(params,{view:'chart',request:async url=>{
    if(url.endsWith('page=2'))observe(env,epoch+1000,{lp:15});
    return request(url);
  }}),{status:409,code:'stats_changed'});
  env._db.close();
});
