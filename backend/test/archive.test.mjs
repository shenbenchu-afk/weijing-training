import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { crc32 } from 'node:zlib';
import { admin, client, makeEnv } from '../testing/env.mjs';
import { digest } from '../common.mjs';
import { exportArchive, restoreArchive, verifyArchive } from '../restore.mjs';
import { archiveBlob, downloadArchive } from '../archive-browser.mjs';

const api = '/api/admin/exports';
const account = 'archive-me';
const image = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
// A small valid ZIP for the unit tests. WJ_TEST_RELEASE can point to the
// release script's real source.zip and source.json for an end-to-end run.
const fixture = Buffer.from('UEsDBBQAAAAAALmhjF1Buy6PGQAAABkAAAAJAAAAUkVBRE1FLm1kVGVzdC1vbmx5IHNvdXJjZSBhcnRpZmFjdFBLAQIUABQAAAAAALmhjF1Buy6PGQAAABkAAAAJAAAAAAAAAAAAAACAAQAAAABSRUFETUUubWRQSwUGAAAAAAEAAQA3AAAAQAAAAAAA','base64');

async function source(env) {
  const dir = process.env.WJ_TEST_RELEASE;
  const bytes = dir ? readFileSync(join(dir, 'source.zip')) : fixture;
  const meta = { size: bytes.length, sha256: await digest(bytes), crc32: crc32(bytes) };
  if (dir) {
    const manifest = JSON.parse(readFileSync(join(dir, 'source.json'), 'utf8'));
    for (const k of Object.keys(meta)) assert.equal(manifest[k], meta[k]);
    assert.ok(manifest.release);
    env.RELEASE = manifest.release;
  }
  const prefix = 'releases/' + env.RELEASE + '/';
  await env.BUCKET.put(prefix + 'source.zip', bytes);
  await env.BUCKET.put(prefix + 'source.json', JSON.stringify({ ...meta, release: env.RELEASE }));
  return meta;
}

function workspace(t) {
  const dir = mkdtempSync(join(tmpdir(), 'wj-backup-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return name => join(dir, name + '.zip');
}
async function ok(response) {
  const r = await response;
  if (!r.ok) throw new Error(r.status + ' ' + await r.text());
  return r.json();
}
function transport(request) {
  return (path, init) => request(path, init.method,
    typeof init.body === 'string' ? JSON.parse(init.body) : init.body, init.headers);
}
async function match(request, i) {
  return ok(request('/api/matches', 'POST', { account, region: 'HN1', displayName: '归档测试',
    season: '2026', queueId: 420, gameId: String(i),
    time: new Date(Date.UTC(2026, 0, 1, i)).toISOString(), duration: 1234,
    champion: 'Sylas', role: '中路', win: true, raw: { verified: i } }));
}

test('browser export checks every source chunk and never offers a truncated or corrupt backup', async t => {
  const path = workspace(t);
  const env = await makeEnv(), request = await admin(env);
  t.after(() => env._db.close());
  const prefix = 'releases/' + env.RELEASE + '/source.';
  const meta = { size: fixture.length, sha256: await digest(fixture), crc32: crc32(fixture) };
  await env.BUCKET.put(prefix + 'zip', fixture);
  await env.BUCKET.put(prefix + 'json', JSON.stringify({ ...meta, release: env.RELEASE }));
  await match(request, 1);
  const send = transport(request);
  const simulate = mode => async (url, init) => {
    const response = await send(url, init);
    if (!url.endsWith('/source')) return response;
    const bytes = new Uint8Array(await response.arrayBuffer());
    if (mode === 'corrupt') bytes[bytes.length - 1] ^= 1;
    return new Response(new ReadableStream({start(controller) {
      controller.enqueue(bytes.subarray(0, 19));
      if (mode !== 'truncated') controller.enqueue(bytes.subarray(19));
      if (mode === 'extra') controller.enqueue(new Uint8Array([0]));
      controller.close();
    }}));
  };
  const {filename, blob} = await archiveBlob('full', simulate('ok'));
  assert.match(filename, /^wj-full-\d{14}\.zip$/);
  assert.equal(blob.type, 'application/zip');
  writeFileSync(path('browser'), new Uint8Array(await blob.arrayBuffer()));
  assert.equal(verifyArchive(path('browser')).tables.matches, 1);
  for (const mode of ['truncated', 'corrupt', 'extra']) {
    await assert.rejects(archiveBlob('full', simulate(mode)), /源码包长度/);
    let closed = false, aborted = false;
    await assert.rejects(downloadArchive('source', {
      async write() {}, async close() { closed = true; }, async abort() { aborted = true; }
    }, simulate(mode)), /源码包长度/);
    assert.ok(aborted && !closed);
  }
});

test('three real ZIP routes, empty restore, relations, credentials excluded, corrupted file rejection', async t => {
  const path = workspace(t);
  const env = await makeEnv(), request = await admin(env), guest = await client(env);
  const other = await admin(env);
  const sourceMeta = await source(env);
  const key = await ok(request('/api/admin/mcp/keys','POST',{ name:'archive',scope:'read_write' }));
  const writer = await client(env, { Authorization: 'Bearer ' + key.secret });
  const games = [];
  for (const i of [1, 2, 3]) games.push((await match(request, i)).id);
  const media = await ok(request('/api/media', 'POST', { base64: image.toString('base64') }));
  await ok(request('/api/snapshots','POST',{account,region:'HN1',season:'2026',time:'2026-01-01T07:00:00Z',rank:'翡翠',division:'II',lp:88,source:'测试快照'}))
  await ok(request('/api/stats/preferences','PUT',{account,historyStart:1,historyEnd:3}))
  await ok(request('/api/analyses','POST',{account,kind:'rank',comment:'测试'}))
  await ok(request('/api/benchmarks','POST',{region:'HN1',rank:'翡翠',date:'2026-01-01',version:'16.24.1',hero:'all',position:'all',source:'https://test.example/test-only',scope:'仅测试恢复',values:{kda:1}}))
  await ok(request('/api/builds','POST',{account,champion:'Sylas',role:'mid',system:'base',name:'测试',version:'16.24.1',skills:['W','E','Q'],
    primary:[8010,8009,9105,8299],secondary:[8473,8451],shards:[5005,5008,5001],spellSets:[{spells:['SummonerFlash','SummonerDot'],condition:'对线'}],
    starters:[1056,2003],items:[3152,3020,3100,3157,3089,3135],note:'测试'}))
  for (const extra of [{section:'insights'},{section:'heroes',champion:'Sylas'},{section:'matchups',champion:'Sylas',opponent:'Ahri'}])
    await ok(request('/api/articles','POST',{account,...extra,title:'测试',body:'测试恢复正文'}))
  const article = await ok(request('/api/articles', 'POST', {
    account, section: 'reviews', title: '复盘图', body: '局面\n\n![图](' + media.url + ')',
    matchIds: games.slice(0, 1), mediaIds: [media.id]
  }));
  await ok(request('/api/training-cycle', 'PUT', { account, round: 11, revision: 0, matchIds: games.slice().reverse() }));
  await ok(request('/api/training-cycle/next','POST',{account,revision:1}))
  await ok(request('/api/training-cycle','PUT',{account,revision:2,round:12,matchIds:games}))
  assert.equal((await guest('/api/admin/restore','POST',{})).status, 401);
  assert.equal((await writer('/api/admin/restore','POST',{})).status, 403);
  for (const kind of ['data', 'source', 'full']) {
    assert.equal((await guest(api,'POST',{kind})).status, 401);
    assert.equal((await writer(api,'POST',{kind})).status, 403);
    const ticket = await ok(request(api,'POST',{kind}));
    assert.equal((await guest(ticket.url)).status, 401);
    assert.equal((await writer(ticket.url)).status, 403);
    assert.equal((await other(ticket.url)).status, 404);
    const r = await request(ticket.url);
    assert.equal(r.status, 200);
    const bytes = Buffer.from(await r.arrayBuffer());
    assert.equal((await request(ticket.url)).status,404);
    writeFileSync(path(kind), bytes);
    const h = verifyArchive(path(kind));
    assert.equal(h.kind, kind);
    assert.equal(h.release, env.RELEASE);
    if (kind === 'source') assert.deepEqual(h.tables, {});
    else {
      assert.equal(h.tables.article_matches, 1);
      assert.equal(h.tables.article_media, 1);
      assert.equal(h.tables.matches, 3);
      assert.equal(h.tables.cycles, 2);
      assert.ok(Object.values(h.tables).every(n=>n>0));
      assert.ok(bytes.includes(image));
    }
    if (kind === 'data') assert.equal(h.source, null);
    else assert.equal(h.source.sha256, sourceMeta.sha256);
    for (const secret of [key.secret, env.ARCHIVE_SECRET, env.PASSWORD_PEPPER, env.BOOTSTRAP_TOKEN,
      request.cookie.split('=')[1], env._db.prepare('SELECT verifier FROM admin').get().verifier])
      assert.ok(!bytes.includes(secret));
  }
  const target = await makeEnv();
  const to = await admin(target);
  const send = transport(to);
  await assert.rejects(restoreArchive(path('source'), send), /源码包/);
  await assert.rejects(restoreArchive(path('full'), send), /签名/);
  target.ARCHIVE_SECRET = env.ARCHIVE_SECRET;
  const bad = readFileSync(path('data'));
  bad[bad.indexOf(image) + 8] ^= 1;
  writeFileSync(path('broken'), bad);
  await assert.rejects(restoreArchive(path('broken'), send), /CRC/);
  const counts = await restoreArchive(path('full'), send);
  assert.equal(counts.restored.matches, 3);
  for (const table of Object.keys(counts.restored)) {
    const all = db => db.prepare('SELECT * FROM ' + table + ' ORDER BY rowid').all();
    assert.deepEqual(all(target._db), all(env._db));
  }
  assert.equal(target._db.prepare('SELECT count(*) n FROM credentials').get().n, 0);
  assert.deepEqual(target._db.prepare('PRAGMA foreign_key_check').all(), []);
  const game = await ok(to('/api/matches/' + games[0] + '?raw=1'));
  assert.equal(game.raw.verified, 1);
  assert.equal(game.reviewStatus, '已复盘');
  const restoredArticle = await ok(to('/api/articles/' + article.id));
  assert.ok(restoredArticle.body.includes(media.url));
  assert.equal(restoredArticle.matches[0].id, games[0]);
  const cycle = await ok(to('/api/training-cycle?account=' + account));
  assert.equal(cycle.round, 12);
  assert.deepEqual(cycle.matchIds, games);
  assert.deepEqual(Buffer.from(await (await to(media.url)).arrayBuffer()), image);
  await assert.rejects(restoreArchive(path('data'), send), /已有业务数据/);
});

test('paged download, mutation fence, signature checks and transactional rollback', async t => {
  const path = workspace(t);
  const env = await makeEnv(), from = await admin(env);
  const old = await ok(from(api, 'POST', { kind: 'data', delivery:'paged' }));
  for (let i = 1; i <= 26; i++) await match(from, i);
  assert.equal((await from(old.url + '/complete')).status, 409);
  const h = await exportArchive(path('paged'), transport(from), 'data');
  assert.equal(h.tables.matches, 26);
  await assert.rejects(exportArchive(path('paged'), transport(from), 'data'), { code: 'EEXIST' });
  const copy = await makeEnv(), to = await admin(copy);
  copy.ARCHIVE_SECRET = env.ARCHIVE_SECRET;
  const ticket = await ok(from(api, 'POST', { kind: 'data', delivery: 'paged' }));
  const { header, signature } = ticket;
  const body = { mode: 'empty-only', header, signature };
  assert.equal((await to('/api/admin/restore','POST',{ ...body, mode: 'overwrite' })).status, 400);
  const job = await ok(to('/api/admin/restore', 'POST', body));
  const part = '/rows/accounts/0';
  const page = await from(ticket.url + part);
  const data = new Uint8Array(await page.arrayBuffer());
  assert.equal((await to(job.url + part, 'POST', data, { 'X-WJ-Signature': '0'.repeat(64) })).status, 422);
  await ok(to(job.url + part, 'POST', data, { 'X-WJ-Signature': page.headers.get('x-wj-signature') }));
  assert.equal((await to(job.url + '/commit','POST',{})).status, 409);
  assert.equal(copy._db.prepare('SELECT count(*) n FROM accounts').get().n, 0);
  const result = await restoreArchive(path('paged'), transport(to));
  assert.equal(result.restored.matches, 26);
});

test('reject stale source versions and same-size replacements of source or media', async t => {
  const path = workspace(t);
  const env = await makeEnv(), request = await admin(env);
  t.after(() => env._db.close());
  const prefix = 'releases/' + env.RELEASE + '/source.';
  const meta = { size: fixture.length, sha256: await digest(fixture), crc32: crc32(fixture) };
  await env.BUCKET.put(prefix + 'zip', fixture);
  const start = () => request(api, 'POST', { kind: 'full', delivery: 'paged' });
  for (const release of [undefined, '0'.repeat(40)]) {
    await env.BUCKET.put(prefix + 'json', JSON.stringify({ ...meta, release }));
    assert.equal((await start()).status, 503);
  }
  await env.BUCKET.put(prefix + 'json', JSON.stringify({ ...meta, release: env.RELEASE }));
  const ticket = await ok(start());
  await env.BUCKET.put(prefix + 'zip', Buffer.alloc(fixture.length, 1));
  assert.equal((await request(ticket.url + '/source')).status, 409);
  const media = await ok(request('/api/media', 'POST', { base64: image.toString('base64') }));
  await env.BUCKET.put('media/' + media.id, Buffer.alloc(image.length));
  await assert.rejects(exportArchive(path('broken'), transport(request), 'data'), /图片长度或摘要/);
  await env.BUCKET.put('media/' + media.id, image);
  assert.equal((await exportArchive(path('broken'), transport(request), 'data')).tables.media, 1);
});

test('large raw matches are split by UTF-8 bytes in D1 and restore without loss', async t => {
  const path = workspace(t);
  const env = await makeEnv(), from = await admin(env);
  const target = await makeEnv(), to = await admin(target);
  t.after(() => { env._db.close(); target._db.close(); });
  target.ARCHIVE_SECRET = env.ARCHIVE_SECRET;
  for (let i = 1; i <= 8; i++) await match(from, i);
  const raw = JSON.stringify({ note: '战绩'.repeat(60000) });
  env._db.prepare('UPDATE matches SET raw=?').run(raw);
  const ticket = await ok(from(api, 'POST', { kind: 'data', delivery: 'paged' }));
  const firstPage = await from(ticket.url + '/rows/matches/0');
  assert.equal(firstPage.headers.get('x-wj-count'), '4');
  assert.ok((await firstPage.arrayBuffer()).byteLength <= 1_800_000);
  await exportArchive(path('large'), transport(from), 'data');
  const result = await restoreArchive(path('large'), transport(to));
  assert.equal(result.restored.matches, 8);
  assert.equal(target._db.prepare('SELECT count(*) n FROM matches WHERE raw=?').get(raw).n, 8);
});

test('paged cursor binds export, table, offset and 64-bit rowid and preserves legacy archives', async t => {
  const path = workspace(t);
  const env = await makeEnv(), request = await admin(env);
  t.after(() => env._db.close());
  for (let i = 1; i <= 27; i++) await match(request, i);
  // A gap and an odd rowid above JS safe integer precision catch accidental
  // conversion of either the offset or the signed cursor to a Number.
  env._db.exec("DELETE FROM matches WHERE rowid=2; UPDATE matches SET rowid=rowid+9007199254740992;" +
    "INSERT INTO articles(id,account,section,title,body,summary,format,created_at,updated_at,revision) " +
    "SELECT id,account,'insights',champion,'正文','','markdown','2026-01-01','2026-01-01',1 FROM matches;");
  const start = () => ok(request(api, 'POST', { kind: 'data', delivery: 'paged' }));
  const a = await start(), b = await start();
  const first = await request(a.url + '/rows/matches/0');
  const cursor = first.headers.get('x-wj-next-cursor');
  assert.match(cursor, /^9007199254741017\.[a-f0-9]{64}$/);
  const rows = await first.json();
  assert.equal(rows.length, 24);
  assert.equal(Object.hasOwn(rows[0], '_cursor'), false);
  const next = a.url + '/rows/matches/24';
  const modern = await request(next + '?after=' + cursor), legacy = await request(next);
  assert.equal(modern.status, 200);
  assert.equal(modern.headers.get('x-wj-next-cursor'), null);
  assert.equal(modern.headers.get('x-wj-signature'), legacy.headers.get('x-wj-signature'));
  const tail = await modern.json();
  assert.deepEqual(tail, await legacy.json());
  assert.equal(new Set([...rows, ...tail].map(r => r.id)).size, 26);
  const forged = cursor.slice(0, -1) + (cursor.endsWith('0') ? '1' : '0');
  for (const url of [
    b.url + '/rows/matches/24?after=' + cursor,
    a.url + '/rows/articles/24?after=' + cursor,
    a.url + '/rows/matches/23?after=' + cursor,
    next + '?after=' + cursor.replace('1017.', '1016.'),
    next + '?after=' + forged
  ]) assert.equal((await request(url)).status, 422);
  for (const query of ['?after=', '?after=bad', '?after=' + cursor + '&after=' + cursor])
    assert.equal((await request(next + query)).status, 400);
  const send = transport(request);
  for (const legacyServer of [false, true]) {
    let cursors = 0;
    const result = await exportArchive(path('cursor-' + legacyServer), async (url, init) => {
      if (url.includes('?after=')) cursors++;
      const response = await send(url, init);
      if (legacyServer) response.headers.delete('X-WJ-Next-Cursor');
      return response;
    }, 'data');
    assert.equal(result.tables.matches, 26);
    assert.equal(cursors, legacyServer ? 0 : 2);
  }
  await match(request, 28);
  assert.equal((await request(next + '?after=' + cursor)).status, 409);
});

test('media restore hint selects only the signed page and older no-hint requests still work', async t => {
  const path = workspace(t);
  const env = await makeEnv(), from = await admin(env);
  const target = await makeEnv(), to = await admin(target);
  t.after(() => { env._db.close(); target._db.close(); });
  target.ARCHIVE_SECRET = env.ARCHIVE_SECRET;
  // Historical backups may contain separate IDs for identical bytes.
  const original = await ok(from('/api/media', 'POST', { base64: image.toString('base64') }));
  for (let i = 1; i <= 24; i++) {
    const id = crypto.randomUUID();
    env._db.prepare('INSERT INTO media SELECT ?,mime,size,width,height,sha256,crc32,created_at FROM media WHERE id=?')
      .run(id, original.id);
    await env.BUCKET.put('media/' + id, image);
  }
  await exportArchive(path('media'), transport(from), 'data');
  const send = transport(to);
  const offsets = [];
  const result = await restoreArchive(path('media'), async (url, init) => {
    if (url.includes('/media/') && !url.includes('/rows/')) {
      const [route, offset] = url.split('?offset=');
      offsets.push(offset);
      if (offsets.length === 1) return send(route, init);
      if (offset === '24') {
        assert.equal((await send(route + '?offset=0', init)).status, 409);
        assert.equal((await send(route + '?offset=25', init)).status, 400);
      }
    }
    return send(url, init);
  });
  assert.deepEqual(offsets, [...Array(24).fill('0'), '24']);
  assert.equal(result.restored.media, 25);
  assert.deepEqual(Buffer.from(await (await to(original.url)).arrayBuffer()), image);
});
