import { crc32 } from 'node:zlib';
import { archiveChunks, checkFile } from './archive-browser.mjs';
import { inspectImage } from './media.mjs';

// Explicit allowlist, including columns. Never derive this set from sqlite_schema,
// user input or the backup. Parent tables precede their dependent tables.
const columns = {
  accounts: 'id region display_name season version updated_at',
  matches: 'id account region season game_id start_ms duration champion role data raw revision',
  snapshots: 'id account region season time data',
  cycles: 'id account round a b c revision closed_at',
  articles: 'id account section champion opponent title body summary format version source created_at updated_at revision role',
  article_matches: 'article_id match_id account position',
  builds: 'id account champion role system variant data revision',
  media: 'id mime size width height sha256 crc32 created_at',
  article_media: 'article_id media_id',
  preferences: 'account data',
  benchmarks: 'id region data',
  analyses: 'id account data',
};
const tables = Object.keys(columns);
const version = 'wj-v1';
const pageRows = 24;
const pageBytes = 1_800_000;
const base = '/api/admin/';
const mediaId = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const utf8 = new TextEncoder();
const fromUtf8 = new TextDecoder('utf-8', { fatal: true });
const noCache = { 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  'Cross-Origin-Resource-Policy': 'same-origin' };
const json = (value, status = 200) => Response.json(value, { status, headers: noCache });
const statement = (db, sql, ...args) => args.length ? db.prepare(sql).bind(...args) : db.prepare(sql);
const count = t => '(SELECT count(*) FROM ' + t + ')';
const empty = tables.map(t => 'NOT EXISTS (SELECT 1 FROM ' + t + ')').join(' AND ');
const digest = bytes => crypto.subtle.digest('SHA-256', bytes).then(hex);
const pageMessage = (h, tab, offset, hash) => ['page', h.nonce, tab, offset, hash].join(':');
const cursorMessage = (h, tab, offset, rowid) => ['cursor', h.nonce, tab, offset, rowid].join(':');
const indexMessage = h => 'index:' + JSON.stringify(h);
function hex(value) {
  return Array.from(new Uint8Array(value), b => b.toString(16).padStart(2, '0')).join('');
}
function assert(condition, status = 400, code = 'BAD_ARCHIVE', message = '归档格式或版本无效') {
  if (!condition) throw Object.assign(new Error(message), { status, code });
}
function unchanged(ok) {
  assert(ok, 409, 'ARCHIVE_CHANGED', '导出期间数据或发布版本发生变化，请暂停写入后重新生成');
}
function large() {
  assert(false, 413, 'PAGED_EXPORT_REQUIRED', '归档较大，请使用分段下载或 node restore.mjs export 生成完整 ZIP');
}
function checkEmpty(ok) {
  assert(ok, 409, 'RESTORE_NOT_EMPTY', '目标环境已有业务数据，请恢复到单独的空环境');
}
async function mac(env, input, signature) {
  const secret = env.ARCHIVE_SECRET;
  assert(typeof secret === 'string' && secret.length >= 43, 503, 'MISSING_ARCHIVE_SECRET',
    '请为 Worker 配置专用备份签名密钥 ARCHIVE_SECRET');
  const key = await crypto.subtle.importKey('raw', utf8.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
  const bytes = utf8.encode(input);
  if (signature === undefined) return hex(await crypto.subtle.sign('HMAC', key, bytes));
  assert(typeof signature === 'string' && /^[a-f0-9]{64}$/.test(signature) &&
    await crypto.subtle.verify('HMAC', key,
      Uint8Array.from(signature.match(/../g), b => parseInt(b, 16)), bytes),
    422, 'BAD_SIGNATURE', '签名核验失败，请检查备份完整性和导出时使用的签名密钥');
}

async function readBytes(request, limit) {
  assert(request.body);
  const chunks = [];
  let size = 0;
  for await (const c of request.body) {
    size += c.byteLength;
    assert(size <= limit, 413, 'PAGE_TOO_LARGE', '上传片段超过上限');
    chunks.push(c);
  }
  const result = new Uint8Array(size);
  let i = 0;
  for (const c of chunks) { result.set(c, i); i += c.byteLength; }
  return result;
}
async function readJson(request) {
  const bytes = await readBytes(request, 32768);
  try { return JSON.parse(fromUtf8.decode(bytes)); }
  catch { assert(false); }
}

async function createJob(env, operation, sid, header, signature) {
  const id = crypto.randomUUID();
  const expires = Date.now() + (operation==='export' && header.delivery!=='paged' ? 60_000 : 2 * 3600_000);
  const db = env.DB;
  await db.batch([
    statement(db, 'DELETE FROM archive_jobs WHERE expires < ?', Date.now()),
    statement(db, 'INSERT INTO archive_jobs(id,operation,sid,expires,header,signature) VALUES(?,?,?,?,?,?)',
      id, operation, sid, expires, JSON.stringify(header), signature)
  ]);
  return { id, expires };
}
async function openJob(env, op, sid, id) {
  const row = await statement(env.DB,
    'SELECT header,signature FROM archive_jobs WHERE id=? AND operation=? AND sid=? AND expires>?',
    id, op, sid, Date.now()).first();
  assert(row, 404, 'NO_TICKET', '下载或恢复任务已过期，请使用原登录会话或重新生成');
  return { id, header: JSON.parse(row.header), signature: row.signature };
}

function releaseDir(h) { return 'releases/' + h.release + '/'; }
async function sourceInfo(env, h) {
  const dir = releaseDir(h);
  const meta = await env.BUCKET.get(dir + 'source.json');
  const info = await env.BUCKET.head(dir + 'source.zip');
  const missing = () => assert(false, 503, 'NO_RELEASE', '当前发布提交缺少有效源码包和校验清单');
  if (!meta || !info || meta.size > 8192) missing();
  try {
    const { release, size, crc32, sha256 } = JSON.parse(await meta.text());
    if (release !== h.release || size !== info.size || size < 22 || !info.etag ||
        (info.checksums?.sha256 && hex(info.checksums.sha256) !== sha256)) missing();
    // Bind the ticket to this exact object. A multipart ETag is opaque and
    // must not be interpreted as either a SHA-256 or an MD5 checksum.
    return checkFile({ path: 'project/source.zip', size, crc32, sha256, etag: info.etag });
  } catch { missing(); }
}

async function beginExport(request, env, sid) {
  const input = await readJson(request);
  const kind = input?.kind;
  assert(['data', 'full', 'source'].includes(kind), 400, 'BAD_KIND', '请选择正确的归档类型');
  const header = {
    version, kind, delivery: input.delivery==='paged'?'paged':'direct', release: env.RELEASE, exportedAt: new Date().toISOString(),
    nonce: crypto.randomUUID(), tables: {}, source: null, revision: null
  };
  assert(/^[a-zA-Z0-9._-]{1,100}$/.test(header.release || '') && !['.', '..'].includes(header.release),
    503, 'NO_RELEASE', 'Worker 缺少发布版本号');
  if (kind !== 'source') {
    const row = await env.DB.prepare('SELECT revision, ' + tables.map(t => count(t) + ' AS ' + t).join(',') +
      ' FROM archive_version WHERE id=1').first();
    header.revision = row.revision;
    let queries = 0;
    for (const t of tables) {
      header.tables[t] = row[t];
      queries += Math.ceil(row[t] / pageRows);
    }
    if (input.delivery !== 'paged' && (queries > 34 || row.media > 30)) large();
  }
  if (kind !== 'data') header.source = await sourceInfo(env, header);
  const signature = await mac(env, indexMessage(header));
  const { id, expires } = await createJob(env, 'export', sid, header, signature);
  return json({ url: base + 'exports/' + id, filename: filename(header), expiresAt: new Date(expires).toISOString(),
    header, signature }, 201);
}

const filename = h => 'wj-' + h.kind + '-' + h.exportedAt.replace(/\D/g, '').slice(0, 14) + '.zip';
function rowRef(h, part) {
  const match = /^rows\/([a-z_]+)\/(0|[1-9]\d*)$/.exec(part);
  const tab = match?.[1], offset = Number(match?.[2]);
  assert(match && Object.hasOwn(h.tables, tab) && Number.isSafeInteger(offset) &&
    offset < h.tables[tab], 400, 'BAD_PAGE', '归档分页超出范围');
  return { tab, offset };
}
async function partResponse(env, h, part, after = null) {
  unchanged(h.release === env.RELEASE);
  if (part === 'complete') {
    if (h.kind !== 'source') {
      const row = await env.DB.prepare('SELECT revision FROM archive_version WHERE id=1').first();
      unchanged(h.revision === row.revision);
    }
    return new Response(null, { status: 204, headers: noCache });
  }
  if (part === 'source' || part.startsWith('media/')) {
    let key, size;
    if (part === 'source') {
      assert(h.source);
      key = releaseDir(h) + 'source.zip';
      size = h.source.size;
    } else {
      assert(h.kind !== 'source' && mediaId.test(part.slice(6)));
      key = part;
      // Direct ZIPs request only IDs from the signed media page. For a
      // user-specified path, exclude uncommitted objects and stale revisions.
      if (h.delivery === 'paged') {
        const media = await statement(env.DB, 'SELECT size FROM media WHERE id=? AND ' +
          '(SELECT revision FROM archive_version WHERE id=1)=?', part.slice(6), h.revision).first();
        unchanged(media);
        size = media.size;
      }
    }
    const obj = await env.BUCKET.get(key);
    assert(obj && (size == null || obj.size === size) &&
      (part === 'source' || obj.size <= 4 * 1024 * 1024), 409, 'MISSING_ASSET',
      '归档文件缺失或长度不符，请检查文件存储');
    if (part === 'source') {
      unchanged(obj.etag === h.source.etag);
      if (h.delivery === 'direct') return obj;
    }
    return new Response(obj.body, { headers: { ...noCache, 'Content-Type': 'application/octet-stream' } });
  }
  assert(part.startsWith('rows/'));
  const { tab, offset } = rowRef(h, part);
  // The nonce uniquely identifies this export. Only a cursor obtained from
  // the immediately preceding signed page can replace the legacy OFFSET.
  // Keep SQLite's 64-bit rowid as a decimal string across the JS boundary.
  let previous;
  if (after !== null) {
    const cursor = /^(0|-?[1-9]\d{0,18})\.([a-f0-9]{64})$/.exec(after);
    assert(cursor && offset > 0, 400, 'BAD_CURSOR', '归档游标无效');
    previous = cursor[1];
    await mac(env, cursorMessage(h, tab, offset, previous), cursor[2]);
  }
  // Only allowlisted columns can be serialized. Bind revision in the same
  // read as its rows. Even a caller skipping "complete" can't mix revisions.
  // Limit bytes in SQLite before D1 sends its response. In particular, 24 raw
  // match records can be much larger than a single response. Include the first
  // row even when oversized to distinguish that error from a revision change.
  const names = columns[tab].split(' ');
  const fields = names.map(name => 'r.' + name).join(',');
  const pairs = names.map(name => "'" + name + "'," + name).join(',');
  const { results: records } = await statement(env.DB,
    'WITH candidates AS (SELECT rowid AS rid, 1+length(CAST(json_object(' + pairs + ') AS BLOB)) AS bytes FROM ' + tab +
    ' WHERE (SELECT revision FROM archive_version WHERE id=1)=?' +
    (previous === undefined ? ' ORDER BY rowid LIMIT ? OFFSET ?' : ' AND rowid>CAST(? AS INTEGER) ORDER BY rowid LIMIT ?') +
    '), ' +
    'paged AS (SELECT rid, row_number() OVER (ORDER BY rid) AS n, ' +
    '1+sum(bytes) OVER (ORDER BY rid) AS total FROM candidates) ' +
    'SELECT CAST(p.rid AS TEXT) AS _cursor,' + fields + ' FROM paged p JOIN ' + tab +
    ' r ON r.rowid=p.rid WHERE p.n=1 OR p.total<=? ORDER BY p.rid',
    h.revision, ...(previous === undefined ? [pageRows, offset] : [previous, pageRows]), pageBytes).all();
  const results = records.map(({ _cursor, ...row }) => row);
  unchanged(results.length);
  let bytes = utf8.encode(JSON.stringify(results));
  while (bytes.length > pageBytes && results.length > 1) {
    results.length = Math.floor(results.length / 2);
    bytes = utf8.encode(JSON.stringify(results));
  }
  assert(bytes.length <= pageBytes, 413, 'ROW_TOO_LARGE', '单条业务记录过大，请先核对该条记录');
  const hash = await digest(bytes);
  const signature = await mac(env, pageMessage(h, tab, offset, hash));
  const headers = { ...noCache, 'Content-Type': 'application/json',
    'X-WJ-Count': String(results.length), 'X-WJ-Sha256': hash, 'X-WJ-Signature': signature };
  const next = offset + results.length;
  if (h.delivery === 'paged' && next < h.tables[tab]) {
    const last = records[results.length - 1]._cursor;
    headers['X-WJ-Next-Cursor'] = last + '.' + await mac(env, cursorMessage(h, tab, next, last));
  }
  return new Response(bytes, { headers });
}

function download(env, ticket) {
  const h = ticket.header;
  let pages = 0, media = 0;
  // Keep the large, immutable release out of the Worker's JS heap and CPU
  // budget. partResponse checks size and ETag. KV also checks each part's
  // length against its upload metadata before appending it to this stream.
  const native = typeof IdentityTransformStream === 'function';
  const { readable, writable } = native ? new IdentityTransformStream() : new TransformStream();
  const pipeSource = native ? file => file.writeTo ? file.writeTo(writable) :
    file.body.pipeTo(writable, { preventClose: true }) : undefined;
  const generator = archiveChunks(ticket, async part => {
    if ((part.startsWith('rows/') && ++pages > 36) || (part.startsWith('media/') && ++media > 30)) large();
    return partResponse(env, h, part);
  }, crc32, pipeSource);
  async function writeZip() {
    for await (const chunk of generator) {
      const writer = writable.getWriter();
      try { await writer.write(chunk); }
      finally { writer.releaseLock(); }
    }
    await writable.close();
  }
  writeZip().catch(error => writable.abort(error).catch(() => {}));
  return new Response(readable, { headers: { ...noCache, 'Content-Type': 'application/zip',
    'Content-Disposition': 'attachment; filename="' + filename(h) + '"' } });
}

async function beginRestore(request, env, sid) {
  const { mode, header: h, signature } = (await readJson(request)) || {};
  assert(mode === 'empty-only', 400, 'RESTORE_MODE', '仅支持 empty-only，禁止覆盖和合并');
  assert(h?.version === version && ['data', 'full'].includes(h.kind) && h.tables &&
    Object.keys(h.tables).length === tables.length && typeof signature === 'string' &&
    tables.every(t => Number.isSafeInteger(h.tables[t]) && h.tables[t] >= 0));
  await mac(env, indexMessage(h), signature);
  checkEmpty((await env.DB.prepare('SELECT (' + empty + ') AS ok').first()).ok);
  const { id, expires } = await createJob(env, 'restore', sid, h, signature);
  return json({ url: base + 'restore/' + id, expiresAt: new Date(expires).toISOString() }, 201);
}

async function stagePage(request, env, job, part) {
  const { tab, offset } = rowRef(job.header, part);
  const bytes = await readBytes(request, pageBytes);
  await mac(env, pageMessage(job.header, tab, offset, await digest(bytes)), request.headers.get('x-wj-signature'));
  // Only the original signed JSON enters staging. Retrying a page is idempotent.
  await statement(env.DB, 'INSERT OR IGNORE INTO archive_pages(job,tab,offset,payload) VALUES(?,?,?,?)',
    job.id, tab, offset, fromUtf8.decode(bytes)).run();
  return json({ staged: true });
}

async function stageMedia(request, env, job, part, pageOffset) {
  const id = part.slice(6);
  assert(mediaId.test(id));
  // The offset is only a lookup hint. The referenced ID must still occur
  // inside an authenticated media page and match the uploaded bytes.
  const page = pageOffset === null ? null : rowRef(job.header, 'rows/media/' + pageOffset).offset;
  const entry = await statement(env.DB,
    "SELECT x.value AS item FROM archive_pages p, json_each(p.payload) x WHERE p.job=? AND p.tab='media' " +
    (page === null ? '' : 'AND p.offset=? ') +
    "AND json_extract(x.value,'$.id')=? LIMIT 1", job.id, ...(page === null ? [] : [page]), id).first();
  assert(entry, 409, 'MISSING_MEDIA_ROW', '请先提交媒体对应的数据页');
  const ref = JSON.parse(entry.item);
  const bytes = await readBytes(request, ref.size);
  const meta = await inspectImage(bytes);
  assert(['mime', 'size', 'width', 'height', 'sha256', 'crc32'].every(k => meta[k] === ref[k]),
    422, 'CORRUPT_IMAGE', '上传媒体与已签名的类型、尺寸或摘要不符');
  const result = await env.BUCKET.put(part, bytes, {
    httpMetadata: { contentType: meta.mime }, onlyIf: { etagDoesNotMatch: '*' }
  });
  if (!result) {
    const prior = await env.BUCKET.get(part);
    assert(prior && prior.size === ref.size && await digest(await prior.arrayBuffer()) === meta.sha256,
      409, 'MEDIA_CONFLICT', '目标存储存在同名不同内容的媒体，未覆盖');
  }
  await statement(env.DB, 'INSERT OR IGNORE INTO archive_files(job,media_id) VALUES(?,?)', job.id, id).run();
  return json({ staged: true });
}

async function commit(env, job) {
  const db = env.DB;
  const h = job.header;
  const guard = condition => 'INSERT INTO archive_guard(ok) SELECT CASE WHEN ' + condition + ' THEN 1 ELSE 0 END';
  const checks = tables.map(t => count(t) + '=' + h.tables[t]).join(' AND ');
  const inserts = tables.map(t => {
    const names = columns[t].split(' ');
    const fields = names.map(n => "json_extract(x.value,'$." + n + "')");
    return statement(db, 'INSERT INTO ' + t + '(' + names.join(',') + ') SELECT ' + fields.join(',') +
      ' FROM archive_pages p, json_each(p.payload) x WHERE p.job=? AND p.tab=? ORDER BY p.offset,x.key', job.id, t);
  });
  try {
    // D1 batch is one SQL transaction. CHECK, UNIQUE, composite FKs, signed
    // page contents, row counts and media coverage must all agree before commit.
    await db.batch([
      statement(db, guard(empty + ' AND EXISTS(SELECT 1 FROM archive_jobs WHERE id=?)'), job.id),
      ...inserts,
      statement(db, guard(checks + ' AND NOT EXISTS(SELECT id FROM media EXCEPT ' +
        'SELECT media_id FROM archive_files WHERE job=?)'), job.id),
      db.prepare('DELETE FROM archive_guard'),
      statement(db, 'DELETE FROM archive_jobs WHERE id=?', job.id)
    ]);
  } catch {
    checkEmpty((await db.prepare('SELECT (' + empty + ') AS ok').first()).ok);
    assert(false, 409, 'RESTORE_COMMIT_FAILED', '导入事务已回滚，请检查页数、关联、媒体、D1 空间和查询限额');
  }
  return json({ restored: h.tables, release: h.release, exportedAt: h.exportedAt });
}

// Caller authenticates the administrator session and enforces same-origin CSRF.
export async function archiveRoute(request, env, sid) {
  assert(sid, 401, 'AUTH', '请先登录管理员');
  const { pathname, searchParams } = new URL(request.url);
  const [kind, id, ...tail] = pathname.slice(base.length).split('/');
  const part = tail.join('/');
  if (kind === 'exports') {
    if (!id && request.method === 'POST') return beginExport(request, env, sid);
    if (id && request.method === 'GET') {
      const ticket = await openJob(env, 'export', sid, id);
      if (part) {
        assert(ticket.header.delivery==='paged',404,'NO_TICKET','分段下载需要独立凭证');
        const after = searchParams.getAll('after');
        assert(!after.length || (after.length === 1 && part.startsWith('rows/')),
          400, 'BAD_CURSOR', '归档游标无效');
        return partResponse(env, ticket.header, part, after[0]);
      }
      assert(ticket.header.delivery==='direct',400,'PAGED_ONLY','请使用分段下载客户端');
      const consumed = await statement(env.DB,'DELETE FROM archive_jobs WHERE id=? AND sid=? AND expires>? RETURNING id',
        id,sid,Date.now()).first();
      assert(consumed,404,'NO_TICKET','下载凭证已使用或过期');
      return download(env,ticket);
    }
  }
  if (kind === 'restore') {
    if (!id && request.method === 'POST') return beginRestore(request, env, sid);
    if (id) {
      const job = await openJob(env, 'restore', sid, id);
      if (request.method === 'DELETE' && !part) {
        await statement(env.DB, 'DELETE FROM archive_jobs WHERE id=?', job.id).run();
        return json({ cancelled: true });
      }
      if (request.method === 'POST' && part === 'commit') return commit(env, job);
      if (request.method === 'POST' && part.startsWith('rows/')) return stagePage(request, env, job, part);
      if (request.method === 'POST' && part.startsWith('media/'))
        return stageMedia(request, env, job, part, searchParams.get('offset'));
    }
  }
  assert(false, 404, 'NOT_FOUND', '归档接口不存在');
}
