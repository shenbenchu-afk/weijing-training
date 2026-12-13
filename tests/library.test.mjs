import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync, existsSync } from 'node:fs';
import {HERO_IDS,ROLE_NAMES} from '../src/shared/definitions.mjs';
import {iconPath} from '../src/shared/catalog.mjs';
import { assignedFigure } from '../src/art/figure-assignments.js';
import { resolveBuilds, keystoneName } from '../src/library/builds.js';
import {laneSelection} from '../src/library/matchups.js';
import { worldToMap } from '../src/library/reader.js';

test('分路按有攻略的对手去重，旧链接保留对手和具体笔记',()=>{
  const study={id:'Sylas',matchups:[
    {role:'top',opponent:'Orianna',id:'top-1'},
    {role:'mid',opponent:'Orianna',id:'mid-1'},
    {role:'mid',opponent:'Orianna',id:'mid-2'},
    {role:'mid',opponent:'Ahri',id:'mid-3'}
  ]};
  const select=(...parts)=>laneSelection(study,parts);
  const fallback=select('support');
  assert.equal(fallback.replacement,'/hero/Sylas/lane/mid');
  assert.equal(fallback.groups.size,2);
  assert.equal(fallback.opponents.size,2);
  assert.equal(fallback.articles.length,2);
  assert.equal(select('top','Orianna').id,'top-1');
  assert.equal(select('Orianna','top-1').role,'top');
  assert.equal(select('Orianna','top-1').replacement,null);
  assert.equal(select('bot','Orianna','top-1').replacement,'/hero/Sylas/lane/top/Orianna/top-1');
  assert.equal(select('mid','Orianna','unknown'),null);
});

test('没有中路时选有记录的分路，完全没有对位时不生成默认分路',()=>{
  const study={id:'Ahri',matchups:[{role:'support',opponent:'Lux',id:'note'}]};
  assert.equal(laneSelection(study,['mid']).replacement,'/hero/Ahri/lane/support');
  assert.equal(laneSelection(study,['support']).replacement,null);
  const empty=laneSelection({id:'Ahri',matchups:[]},['top']);
  assert.equal(empty.groups.size,0);
  assert.equal(empty.role,undefined);
  assert.equal(empty.replacement,'/hero/Ahri/lane');
});

test('峡谷世界坐标转换到图片时纵轴反转',()=>{
  assert.deepEqual(worldToMap(-120,-120),[0,100]);
  assert.deepEqual(worldToMap(14870,14980),[100,0]);
});
test('稀疏记录以真实分路和基石分组，不回填缺少的方案或串用其他分路',()=>{
  const rows=[
    {role:'top',system:'one',variant:'resist',primary:[8010],spells:['F','T']},
    {role:'top',system:'two',variant:'standard',primary:['8010'],spells:['T','F']},
    {role:'top',system:'three',variant:'resist',primary:[8112],spells:['F','D']},
    {role:'support',system:'four',variant:'resist',primary:[8112],spells:['F','E']}
  ];
  const {active,choices,variants,otherSpells}=resolveBuilds(rows);
  assert.equal(active,rows[1]);
  assert.deepEqual(choices,[rows[1],rows[2]]);
  assert.deepEqual(variants,rows.slice(0,2));
  assert.deepEqual(otherSpells,[rows[2]]);
  assert.equal(resolveBuilds(rows,['top','one','standard']).active,undefined);
  assert.equal(resolveBuilds(rows,['support']).active,rows[3]);
  assert.equal(resolveBuilds(rows,['top','two','standard','extra']).active,undefined);
  assert.equal(resolveBuilds(rows,['mid']).active,undefined);
  assert.equal(resolveBuilds([]).active,undefined);
});

test('研究立绘由功能位置决定，八位英雄切换分路、天赋、对位均不换人',()=>{
  for (const theme of ['arena','dream']) for (const id of HERO_IDS) {
    const at=(...params)=>assignedFigure({theme,route:'hero',params:[id,...params]})?.key;
    assert.equal(at(),theme==='arena'?'arena-review':'dream-build');
    assert.equal(at(),at('article'));
    for (const key of ['new-id','a12-bc'])assert.equal(at('article',key),at());
    if(theme==='dream')assert.equal(assignedFigure({theme,route:'hero',params:[id]},'companion')?.key,'dream-diana');
    assert.equal(at('lane'),theme==='arena'?'arena-lane':'dream-lane');
    assert.equal(at('lane','Orianna'),theme==='arena'?'arena-lane':'dream-opponent');
    for (const role of Object.keys(ROLE_NAMES)) for (const system of ['base','alt']) {
      for(const variant of ['resist','standard']) {
        assert.equal(at('build',role,system,variant),theme==='arena'?'arena-blade-full':'dream-article');
        const companion=assignedFigure({theme,route:'hero',params:[id,'build',role,system,variant]},'companion');
        assert.equal(companion?.key,theme==='dream'?'dream-catalog':undefined);
        if(companion)assert.equal(companion.side,'right');
      }
    }
    if(theme==='dream'){
      assert.equal(at('article','field-notes'),'dream-build');
      assert.equal(assignedFigure({theme,route:'hero',params:[id,'article','field-notes']},'companion')?.key,'dream-diana');
    }
  }
});

test('未境对局复盘与游戏理解沿用同一场馆的两侧人物',()=>{
  for(const slot of ['main','companion']){
    const view={theme:'arena',route:'reviews'};
    const person=assignedFigure(view,slot);
    assert.equal(person.key,slot==='main'?'arena-review-duo':'arena-training-knight-full');
    assert.equal(assignedFigure({...view,params:['insights']},slot),person);
  }
});

test('正文和战绩详情以页面类型选择立绘，新增记录和已有记录共用同一组', async()=>{
  const ids=['test-article','long-note-2027','无对局的游戏理解','article','0'];
  for(const theme of ['dream','arena','star','minimal-light','minimal-dark']){
    const lookup=(route,id,slot)=>assignedFigure({theme,route,params:[id]},slot);
    for(const route of ['review','match'])for(const slot of ['main','companion']){
      const expected=lookup(route,ids[0],slot);
      for(const id of ids)assert.equal(lookup(route,id,slot),expected);
      if(expected)assert.equal(expected.path,'/'+route+'/:id');
      assert.equal(assignedFigure({theme,route,params:[]},slot),null);
    }
    const names=['main','companion'].map(slot=>lookup('review','new-entry',slot)?.key).filter(Boolean);
    assert.deepEqual(names,theme==='dream'?['dream-study']:theme==='arena'?['arena-chain-full','arena-elements-full']:[]);
    assert.equal(lookup('match','future-game')?.key,theme==='dream'?'dream-match':theme==='arena'?'arena-match':undefined);
  }
});

test('绮梦复盘目录保留睡衣双人，游戏理解左侧单独使用端茶格温',()=>{
  const list={theme:'dream',route:'reviews'};
  assert.equal(assignedFigure(list).key,'dream-reviews');
  assert.equal(assignedFigure(list,'companion').key,'dream-settings');
  const insights={...list,params:['insights']};
  assert.equal(assignedFigure(insights).key,'dream-review');
  assert.equal(assignedFigure(insights).side,'left');
  assert.equal(assignedFigure(insights,'companion'),null);
});

test('全量资料 ID 解析到真实图标，去重后所有条目及关联技能仍能访问',()=>{
  const read=name=>JSON.parse(readFileSync(new URL('../src/library/data/'+name+'.json',import.meta.url),'utf8'));
  const exists=(kind,key)=>{
    const file=iconPath(kind,key)?.split('?')[0];
    assert.ok(file&&existsSync(new URL('..'+file,import.meta.url)),kind+' '+key);
  };
  for(const kind of ['champion','item','spell','rune'])for(const {id} of read(kind))exists(kind,id);
  const heroes=read('heroes');
  for(const id of HERO_IDS){
    for(const kind of ['portrait','champion-banner'])exists(kind,id);
    for(const skill of Object.values(heroes[id].skills))exists('skill',skill.id);
  }
  const runes=new Map(read('rune').map(r=>[String(r.id),r]));
  assert.equal(keystoneName({primary:[8010]},runes),'征服者');
  assert.equal(iconPath('item','../index'),null);
  assert.equal(iconPath('other',1001),null);
});
test('五个分路下的天赋与技能均由所选配置决定，召唤师技能说明跟随分路',()=>{
  const rows=Object.keys(ROLE_NAMES).flatMap((role,i)=>[8010,8112].map(primary=>({
    role,primary:[primary],system:'choice-'+primary,variant:'standard',skills:i%2?'QEW':'WEQ',
    spellSets:[{spells:['F','T'],condition:role},{spells:['F','D'],condition:'对线'+role}]
  })));
  for(const row of rows){
    const {active,roles,choices,otherSpells}=resolveBuilds(rows,[row.role,row.system,row.variant]);
    assert.equal(active,row);
    assert.equal(roles.length,5);
    assert.equal(choices.length,2);
    assert.equal(otherSpells.length,1);
    assert.equal(otherSpells[0].spellCondition,'对线'+row.role);
  }
});
