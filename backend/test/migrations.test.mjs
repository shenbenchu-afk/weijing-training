import assert from 'node:assert/strict'
import {execFileSync} from 'node:child_process'
import {copyFileSync,mkdirSync,mkdtempSync,readdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import test from 'node:test'
import {fileURLToPath} from 'node:url'

const migrations=new URL('../migrations/',import.meta.url)
const files=readdirSync(migrations).filter(name=>name.endsWith('.sql')).sort()
const cli=fileURLToPath(import.meta.resolve('wrangler'))

// Only the first schema is available when these synthetic records are written.
const fixture=`
INSERT INTO accounts VALUES ('mine','HN1','合成账号','S1','16.24.1','2026-01-01T10:00:00Z');
INSERT INTO matches VALUES
  ('a','mine','HN1','S1','101',1767254400000,1200,'Sylas','中路','{"queueId":420,"kills":7}','{"source":"fixture"}',3),
  ('b','mine','HN1','S1','102',1767258000000,1500,'Ahri','中路','{"queueId":420,"win":false}',NULL,2),
  ('c','mine','HN1','S1',NULL,1767261600000,1800,'Yone','上路','{"queueId":420,"assists":4}',NULL,1);
INSERT INTO snapshots VALUES ('obs','mine','HN1','S1','2026-01-01T10:40:00Z','{"rank":"钻石","division":"I","lp":42}');
INSERT INTO cycles VALUES
  ('previous','mine',11,'a','b','c',4,'2026-01-02T00:00:00Z'),
  ('current','mine',12,'c','a','b',5,NULL);
INSERT INTO articles VALUES
  ('review','mine','reviews',NULL,NULL,'升级前的复盘','![对线](/api/media/image)','摘要',
  'markdown','16.24.1',NULL,'2026-01-01T11:00:00Z','2026-01-02T11:00:00Z',7);
INSERT INTO article_matches VALUES ('review','a','mine',0);
INSERT INTO media VALUES ('image','image/png',68,1,1,'fixture-digest',1234,'2026-01-01T10:50:00Z');
INSERT INTO article_media VALUES ('review','image');
INSERT INTO builds VALUES ('plan','mine','Sylas','mid','test','standard','{"name":"测试配置","version":"16.24.1"}',2);
INSERT INTO preferences VALUES ('mine','{"range":"20","historyStart":50,"historyEnd":80}');
`
const tables=['accounts','matches','snapshots','cycles','articles','article_matches','media','article_media','builds','preferences']
const readAll=tables.map(table=>'SELECT * FROM '+table+' ORDER BY 1;').join('\n')+`
SELECT c.round, a.title, m.game_id, f.id AS mediaId
FROM cycles c JOIN matches m ON c.b=m.id AND m.account=c.account
  JOIN article_matches am ON am.match_id=m.id AND am.account=c.account
  JOIN articles a ON a.id=am.article_id JOIN article_media af ON af.article_id=a.id
  JOIN media f ON f.id=af.media_id WHERE c.closed_at IS NULL;
PRAGMA foreign_key_check;
SELECT name FROM sqlite_master WHERE name IN
  ('archive_version','shared_game_insert','media_deletions','oauth_grants') ORDER BY name;
SELECT * FROM d1_migrations ORDER BY id;`

test('Wrangler local D1 upgrades populated 0001 in place and repeated migrations apply skips recorded files',t=>{
  const dir=mkdtempSync(join(tmpdir(),'wj-migration-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true,maxRetries:4}))
  mkdirSync(join(dir,'migrations'))
  writeFileSync(join(dir,'wrangler.json'),JSON.stringify({
    name:'wj-migration-test',compatibility_date:'2026-05-01',send_metrics:false,
    d1_databases:[{binding:'DB',database_name:'wj-migration-test',database_id:crypto.randomUUID(),migrations_dir:'migrations'}]
  }))
  function local(...args){
    return execFileSync(process.execPath,[cli,'d1',...args,'--local','--persist-to','state'],{
      cwd:dir,encoding:'utf8',windowsHide:true,timeout:60000,
      env:{...process.env,CI:'true',WRANGLER_HIDE_BANNER:'true',WRANGLER_SEND_METRICS:'false',WRANGLER_SEND_ERROR_REPORTS:'false',
        WRANGLER_LOG_PATH:join(dir,'logs'),WRANGLER_NO_SKILLS_UPDATE_PROMPTS:'true'}
    })
  }
  // Reuse Wrangler's actual d1_migrations ledger; replaying raw CREATE TABLE
  // statements would test a different path than local and deployed upgrades.
  const apply=()=>local('migrations','apply','DB')
  const stage=file=>copyFileSync(new URL(file,migrations),join(dir,'migrations',file))
  function inspect(prefix=''){
    writeFileSync(join(dir,'inspect.sql'),prefix+readAll)
    const queries=JSON.parse(local('execute','DB','--file','inspect.sql','--json'))
    assert.ok(queries.every(q=>q.success))
    const rows=queries.slice(-(tables.length+4)).map(q=>q.results)
    const ledger=rows.pop()
    const objects=rows.pop().map(row=>row.name)
    assert.deepEqual(rows.pop(),[])
    assert.deepEqual(rows.pop(),[{round:12,title:'升级前的复盘',game_id:'101',mediaId:'image'}])
    assert.deepEqual(rows.map(records=>records.length),[1,3,1,2,1,1,1,1,1,1])
    return {rows,ledger,objects}
  }
  assert.equal(files[0],'0001_core.sql')
  assert.ok(files.length>1)
  stage(files[0])
  apply()
  const before=inspect(fixture)
  assert.deepEqual(before.ledger.map(row=>row.name),[files[0]])
  assert.deepEqual(before.objects,[])
  files.slice(1).forEach(stage)
  apply()
  const upgraded=inspect()
  assert.deepEqual(upgraded.ledger.map(row=>row.name),files)
  assert.deepEqual(upgraded.objects,['archive_version','media_deletions','oauth_grants','shared_game_insert'])
  assert.deepEqual(upgraded.ledger[0],before.ledger[0])
  before.rows[tables.indexOf('articles')][0].role=null
  assert.deepEqual(upgraded.rows,before.rows)
  apply()
  assert.deepEqual(inspect(),upgraded)
})
