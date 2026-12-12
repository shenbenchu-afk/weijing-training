// Node 24 CLI. Never extract arbitrary ZIP paths or execute SQL from an archive.
// The parser accepts only the STORE + UTF-8 subset emitted by archive-browser.
import { openSync, readSync, writeSync, closeSync, fstatSync, unlinkSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { crc32 } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { setTimeout as sleep } from 'node:timers/promises';
import { checkFile, downloadArchive } from './archive-browser.mjs';

function requireValid(ok, reason = 'ZIP 数据损坏或格式不支持') {
  if (!ok) throw new Error(reason);
}
function read(fd, offset, size) {
  const buffer = Buffer.alloc(size);
  for (let n = 0; n < size;) {
    const chunk = readSync(fd, buffer, n, size - n, offset + n);
    requireValid(chunk > 0, '备份不完整或已截断');
    n += chunk;
  }
  return buffer;
}
const u16 = (b, i) => b.readUInt16LE(i);
const u32 = (b, i) => b.readUInt32LE(i);
const u64 = (b, i) => Number(b.readBigUInt64LE(i));
const parse = (fd, item) => JSON.parse(read(fd, item.offset, item.size).toString('utf8'));
function filesInZip(fd) {
  const size = fstatSync(fd).size;
  const files = new Map();
  let pos = 0;
  while (u32(read(fd, pos, 4), 0) === 0x04034b50) {
    const h = read(fd, pos, 30);
    requireValid(u16(h, 6) === 0x800 && u16(h, 8) === 0 && !u16(h, 28));
    const length = u32(h, 18), n = u16(h, 26);
    requireValid(length === u32(h, 22) && n > 0 && n < 200);
    const path = read(fd, pos + 30, n).toString('utf8');
    const offset = pos + 30 + n;
    requireValid(!files.has(path) && offset + length <= size);
    const hash = createHash('sha256');
    let crc = 0;
    for (let i = 0; i < length; i += 1024 * 1024) {
      const part = read(fd, offset + i, Math.min(length - i, 1024 * 1024));
      hash.update(part);
      crc = crc32(part, crc);
    }
    requireValid(crc === u32(h, 14), '成员 CRC 校验失败');
    const item = { path, pos, offset, size: length, crc32: crc, sha256: hash.digest('hex') };
    files.set(path, checkFile(item));
    pos = offset + length;
  }
  const start = pos;
  for (const f of files.values()) {
    const h = read(fd, pos, 46);
    const n = u16(h, 28), extra = u16(h, 30);
    requireValid(u32(h, 0) === 0x02014b50 && u16(h, 8) === 0x800 && !u16(h, 10) &&
      f.crc32 === u32(h, 16) && f.size === u32(h, 20) && f.size === u32(h, 24) &&
      !u16(h, 32) && !u16(h, 34) && !u32(h, 38) && f.path === read(fd, pos + 46, n).toString('utf8'));
    if (f.pos >= 0xffffffff) {
      const ext = read(fd, pos + 46 + n, 12);
      requireValid(extra === 12 && u32(h, 42) === 0xffffffff &&
        u16(ext, 0) === 1 && u16(ext, 2) === 8 && f.pos === u64(ext, 4));
    } else requireValid(!extra && f.pos === u32(h, 42));
    pos += 46 + n + extra;
  }
  const length = pos - start;
  if (files.size >= 65535 || pos >= 0xffffffff) {
    const z = read(fd, pos, 76);
    requireValid(u32(z, 0) === 0x06064b50 && u64(z, 4) === 44 && u64(z, 24) === files.size &&
      u64(z, 32) === files.size && u64(z, 40) === length && u64(z, 48) === start &&
      u32(z, 56) === 0x07064b50 && u64(z, 64) === pos);
    pos += 76;
  }
  const end = read(fd, pos, 22);
  requireValid(pos + 22 === size && u32(end, 0) === 0x06054b50 && !u32(end, 4) && !u16(end, 20) &&
    u16(end, 8) === Math.min(files.size, 65535) && u16(end, 10) === u16(end, 8) &&
    u32(end, 12) === Math.min(length, 0xffffffff) && u32(end, 16) === Math.min(start, 0xffffffff));
  return files;
}

function sameFile(a, b) {
  requireValid(a && b && ['size', 'crc32', 'sha256'].every(k => a[k] === b[k]), '成员长度或 SHA-256 不符');
}
function verify(fd) {
  const files = filesInZip(fd);
  const manifest = files.get('manifest.json');
  requireValid(manifest && manifest.size < 128 * 1024 * 1024 && files.has('RESTORE.md'));
  const { header: h, signature, entries } = parse(fd, manifest);
  const signed = s => /^[a-f0-9]{64}$/.test(s);
  requireValid(h?.version === 'wj-v1' && ['data', 'full', 'source'].includes(h.kind) &&
    signed(signature) && h.release && Number.isFinite(Date.parse(h.exportedAt)) &&
    entries?.length === files.size - 1, '缺少有效的归档索引或格式版本不兼容');
  const paths = new Set();
  const offsets = new Map();
  const media = new Map();
  for (const entry of entries) {
    const path = entry.path;
    requireValid(!paths.has(path));
    paths.add(path);
    const file = files.get(path);
    sameFile(file, entry);
    if (path === 'RESTORE.md') continue;
    if (path === 'project/source.zip') { sameFile(file, h.source); continue; }
    if (path.startsWith('media/')) continue;
    const match = /^data\/([a-z_]+)\/(0|[1-9]\d*)\.json$/.exec(path);
    requireValid(match && Object.hasOwn(h.tables, match[1]) && signed(entry.signature) &&
      file.size <= 1_800_000 && (offsets.get(match[1]) || 0) === Number(match[2]));
    const rows = parse(fd, file);
    requireValid(Array.isArray(rows) && rows.length > 0 && entry.count === rows.length);
    offsets.set(match[1], Number(match[2]) + rows.length);
    if (match[1] === 'media') {
      for (const row of rows) {
        const key = 'media/' + row.id;
        requireValid(!media.has(key) && /^[a-f0-9-]{36}$/.test(row.id) && row.size <= 32 * 1024 * 1024);
        sameFile(files.get(key), row);
        media.set(key, match[2]);
      }
    }
  }
  requireValid(entries.filter(e => e.path.startsWith('media/')).length === media.size &&
    (h.kind !== 'data') === paths.has('project/source.zip') &&
    (h.kind === 'source') === (Object.keys(h.tables).length === 0));
  for (const [table, n] of Object.entries(h.tables))
    requireValid((offsets.get(table) || 0) === n, '数据表行数和清单不一致');
  return { files, header: h, signature, entries, media };
}

export function verifyArchive(path) {
  const fd = openSync(path, 'r');
  try { return verify(fd).header; }
  finally { closeSync(fd); }
}

async function checked(response) {
  if (response.ok) return response;
  const result = await response.json().catch(() => ({}));
  throw new Error('HTTP ' + response.status + ' ' + (result.message || '归档请求失败'));
}
async function retry(request, path, init) {
  for (let i = 0; ; i++) {
    try {
      const r = await request(path, init);
      if (i === 2 || ![429, 502, 503, 504].includes(r.status)) return r;
      await r.body?.cancel();
    } catch (e) { if (i === 2) throw e; }
    await sleep(1000 * 2 ** i);
  }
}

// request receives same-origin paths, never a URL from the downloaded manifest.
export async function restoreArchive(path, request) {
  const fd = openSync(path, 'r');
  const post = (data, headers = {}) => ({ method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers }, body: data });
  let job;
  try {
    const { header, signature, files, entries, media } = verify(fd);
    requireValid(header.kind !== 'source', '源码包不含业务数据');
    const start = await checked(await request('/api/admin/restore',
      post(JSON.stringify({ mode: 'empty-only', header, signature }))));
    const url = (await start.json()).url;
    requireValid(/^\/api\/admin\/restore\/[a-f0-9-]+$/.test(url), '恢复地址无效');
    job = url;
    for (const entry of entries) {
      const file = files.get(entry.path);
      if (entry.path.startsWith('data/')) {
        await checked(await retry(request, job + '/rows/' + entry.path.slice(5, -5),
          post(read(fd, file.offset, file.size), { 'X-WJ-Signature': entry.signature })));
      } else if (entry.path.startsWith('media/')) {
        await checked(await retry(request, job + '/' + entry.path + '?offset=' + media.get(entry.path),
          post(read(fd, file.offset, file.size), { 'Content-Type': 'application/octet-stream' })));
      }
    }
    // The commit can succeed even when its HTTP response is lost. No blind replay.
    const result = await checked(await request(job + '/commit', post('{}')));
    return await result.json();
  } catch (e) {
    if (job) await request(job, { method: 'DELETE' }).catch(() => {});
    throw e;
  } finally { closeSync(fd); }
}

export async function exportArchive(path, request, kind = 'full') {
  const fd = openSync(path, 'wx', 0o600);
  let closed = false;
  const close = async () => {
    if (!closed) { closed = true; closeSync(fd); }
  };
  try {
    await downloadArchive(kind, {
      async write(bytes) {
        let n = 0;
        while (n < bytes.length) {
          const actual = writeSync(fd, bytes, n, bytes.length - n);
          requireValid(actual > 0, 'ZIP 写入失败，请检查磁盘空间');
          n += actual;
        }
      }, close, abort: close
    }, (url, init) => init.method === 'POST' ? request(url, init) : retry(request, url, init));
    return verifyArchive(path);
  } catch (e) {
    await close();
    unlinkSync(path); // Only the unsuccessful, exclusively-created output.
    throw e;
  }
}

async function login(site, username) {
  const url = new URL(site);
  requireValid(!url.username && !url.password && url.pathname === '/' && !url.search && !url.hash &&
    (url.protocol === 'https:' || (url.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(url.hostname))),
    '请使用 HTTPS 站点根地址，HTTP 仅供本机验证');
  requireValid(process.stdin.isTTY, '请在交互式终端中输入管理员密码');
  const input = createInterface({ input: process.stdin, terminal: true,
    output: new Writable({ write(_, __, done) { done(); } }) });
  let password;
  process.stdout.write('管理员密码（输入隐藏） ');
  try { password = await input.question(''); }
  finally { input.close(); process.stdout.write('\n'); }
  let cookie;
  const request = (path, options) => fetch(url.origin + path, { ...options, redirect: 'error',
    headers: { 'X-WJ-Request': '1', Origin: url.origin, ...(cookie && { Cookie: cookie }), ...options.headers } });
  const r = await checked(await request('/api/session', { method: 'POST',
    headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ username, password }) }));
  cookie = r.headers.get('set-cookie')?.split(';')[0];
  requireValid(cookie, '未取得管理员会话');
  return request;
}

async function main([command, path, site, username = 'admin', kind = 'full']) {
  if (command === 'verify' && path) {
    console.log('文件摘要、目录、分页及媒体完整。签名及关系约束在目标库恢复时核验。', verifyArchive(path));
    return;
  }
  requireValid(['export', 'restore'].includes(command) && path && site,
    'node restore.mjs verify FILE | export FILE SITE admin [full|source|data] | restore FILE SITE admin');
  const request = await login(site, username);
  try {
    if (command === 'export') console.log('已导出并校验', await exportArchive(path, request, kind));
    else console.log('已恢复到空环境', await restoreArchive(path, request));
  } finally { await request('/api/session', { method: 'DELETE' }).catch(() => {}); }
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
}
