import test from 'node:test';
import assert from 'node:assert/strict';
import {completedReviews,matchState} from '../src/performance/service.js';
import {validatePlan,trainingCycle} from '../src/performance/cycle.js';
import {rankScore,readSettlement,comparisonMetrics,normalized,metrics,summarizeComparison,diagnose} from '../src/shared/stats.mjs';

test('仅本档案内有效关联且实际完成的对局复盘计入状态，悬空、草稿和游戏理解不算',()=>{
  const row={account:'my-account',id:'game-1',reviewIds:['valid','draft','foreign','dangling','insight','wrong-game','unknown']};
  const valid={id:'valid',account:row.account,status:'completed',section:'reviews',matches:[{id:'game-1'}]};
  const all=[valid,{...valid,id:'draft',status:'draft'},{...valid,id:'foreign',account:'other'},
    {...valid,id:'insight',section:'insights'},{...valid,id:'wrong-game',matches:['game-2']},
    {...valid,id:'unknown',status:undefined},{...valid,id:'unlinked'}];
  assert.deepEqual(completedReviews(row,all),[valid]);
  assert.equal(matchState({...row,completedReviews:completedReviews(row,all.slice(1))}),'待复盘');
});

test('三场按手选顺序计算，历史插入及对局替换不改变轮次',()=>{
  const matches=[{id:'a',reviewStatus:'已复盘'},{id:'b'},{id:'c'},{id:'d'}];
  const plan={round:12,revision:1,matchIds:['c','b','a']};
  const view=trainingCycle([{id:'new'},...matches],plan);
  assert.equal(view.round,12);
  assert.equal(view.reviewed,1);
  assert.equal(view.filled,3);
  assert.deepEqual(view.slots.map(m=>m.id),plan.matchIds);
  assert.equal(trainingCycle(matches,{...plan,matchIds:['d',null,'c']}).reviewed,0);
  for(const ids of [['a','b','b'],['a','b'],['a',null,'z']])
    assert.throws(()=>validatePlan({...plan,matchIds:ids},new Set(matches.map(m=>m.id))));
  for(const round of [0,1.1,1000000])assert.throws(()=>validatePlan({...plan,round}));
});
test('逐场八维按自己的有效场次求均值，零死亡和越界伤害占比分别处理',()=>{
  const a={kills:4,deaths:0,assists:5,damage:24000,teamDamage:96000,duration:1200,cs:200,gold:12500};
  const b={...a,deaths:3,duration:2400,teamDamage:13000,gold:null};
  assert.equal(comparisonMetrics(a).kda,9);
  assert.equal(comparisonMetrics(b).share,null);
  const summary=summarizeComparison([a,b,{}]);
  assert.deepEqual(summary.counts,{kda:2,dpm:2,cspm:2,gpm:1,share:1,conversion:1,survival:2,ka:2});
  assert.equal(summary.values.dpm,900);
  assert.equal(summary.values.kda,6);
  assert.equal(summary.values.share,25);
  assert.equal(summary.validCount,2);
  assert.equal(normalized(0,metrics.find(m=>m.id==='survival')),1);
  assert.equal(normalized(null,metrics[0]),null);
});
test('快照跨段连续，空结算不猜测 LP，特殊结算不进入胜负均值',()=>{
  assert.equal(rankScore({rank:'钻石',division:'I',lp:99})+1,rankScore({rank:'超凡大师',lp:0}));
  assert.equal(rankScore({rank:'钻石',lp:100}),null);
  assert.equal(readSettlement({win:true}),null);
  const list=Array.from({length:25},(_,i)=>({id:i,win:i%2===0,rankSettlement:{deltaLP:i%2===0?25:-14,source:'结算'}}));
  list[0].rankSettlement.kind='exception';
  list[1].rankSettlement=null;
  const report=diagnose(list,null);
  assert.equal(report.points.length,20);
  assert.equal(report.known,19);
  assert.equal(report.wins.average,25);
  assert.equal(report.wins.count,9);
  assert.equal(report.losses.average,14);
  assert.equal(report.estimateOnly,true);
});
