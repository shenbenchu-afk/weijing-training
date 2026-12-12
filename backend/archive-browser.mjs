// Shared by Workers, a browser FileSystemWritableFileStream and the Node CLI.
// Every item has a CRC before its local header. Use STORE, never buffer source.zip.
// ZIP64 handles cumulative offsets >4 GiB and >65,534 files.
const utf8 = new TextEncoder();
const MAX32 = 0xffffffff;
const text = utf8.encode.bind(utf8);
const note = text(`未境之事
先核对 manifest.json。project/source.zip 是对应提交的可维护源码，包含独立 MCP 包。
data 和 media 由同一业务修订版本导出。请妥善保管本地备份。
在独立空环境部署兼容版本，单独设置导出时的 ARCHIVE_SECRET，初始化新管理员。
在解压源码中的 backend 目录使用 Node.js 24，保留导出 ZIP 的原始字节。
node restore.mjs verify <备份.zip>
node restore.mjs restore <备份.zip> https://新域名 <新管理员名称>
完整步骤和验证范围见 backend/archive.md。只有源码的归档不包含可恢复数据。
`);

function header(size, fields) {
  const a = new DataView(new ArrayBuffer(size));
  for (const [i, n, width = 4] of fields) {
    if (width === 8) a.setBigUint64(i, BigInt(n), true);
    else if (width === 2) a.setUint16(i, n, true);
    else a.setUint32(i, n, true);
  }
  return new Uint8Array(a.buffer);
}

const crcTable = Uint32Array.from({length: 256}, (_, x) => {
  for (let i = 0; i < 8; i++) x = x & 1 ? (x >>> 1) ^ 0xedb88320 : x >>> 1;
  return x >>> 0;
});
function checksum(a, previous = 0) {
  let x = previous ^ 0xffffffff;
  for (let i = 0; i < a.length; i++) x = crcTable[(x ^ a[i]) & 255] ^ (x >>> 8);
  return (x ^ 0xffffffff) >>> 0;
}
async function sha256Hex(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), x => x.toString(16).padStart(2, '0')).join('');
}
async function smallFile(path, bytes, crc) {
  return { path, size: bytes.length, crc32: crc(bytes), bytes, sha256: await sha256Hex(bytes) };
}

export function checkFile(f) {
  if (!/^[a-z0-9_.-]+(\/[a-z0-9_.-]+)*$/i.test(f.path) ||
      f.path.split('/').some(p => p === '.' || p === '..') ||
      !Number.isInteger(f.size) || f.size < 0 || f.size >= MAX32 ||
      !Number.isInteger(f.crc32) || f.crc32 < 0 || f.crc32 > MAX32 ||
      !/^[0-9a-f]{64}$/.test(f.sha256)) throw new Error('归档成员元数据错误');
  return f;
}

async function* members(ticket, read, crc) {
  const { header: h, signature } = ticket;
  const entries = [];
  async function* add(f) {
    const { bytes, ...info } = checkFile(f);
    entries.push(info);
    yield f;
  }
  yield* add(await smallFile('RESTORE.md', note, crc));
  if (h.source) yield* add({ ...h.source, path: 'project/source.zip' });
  for (const [table, total] of Object.entries(h.tables)) {
    let offset = 0, cursor = null;
    while (offset < total) {
      const r = await read('rows/' + table + '/' + offset + (cursor ? '?after=' + encodeURIComponent(cursor) : ''));
      const bytes = new Uint8Array(await r.arrayBuffer());
      const count = Number(r.headers.get('x-wj-count'));
      if (!Number.isInteger(count) || count < 1 || offset + count > total) throw new Error('归档分页不连续');
      if (h.delivery === 'paged' && (await sha256Hex(bytes)) !== r.headers.get('x-wj-sha256'))
        throw new Error('数据页摘要不符，请重新下载');
      yield* add({
        path: 'data/' + table + '/' + offset + '.json',
        bytes, size: bytes.length, count, crc32: crc(bytes),
        sha256: r.headers.get('x-wj-sha256'), signature: r.headers.get('x-wj-signature')
      });
      if (table === 'media') {
        for (const { id, size, sha256, crc32 } of JSON.parse(new TextDecoder().decode(bytes))) {
          const path = 'media/' + id;
          // Read only one bounded image at a time. R2 length alone does not
          // detect same-size replacements of a file referenced from D1.
          const image = new Uint8Array(await (await read(path)).arrayBuffer());
          if (image.length !== size || (await sha256Hex(image)) !== sha256)
            throw new Error('图片长度或摘要不符，请核对存储文件 ' + id);
          yield* add({ path, size, sha256, crc32, bytes: image });
        }
      }
      offset += count;
      // Older Workers omit this header and continue to support plain offsets.
      cursor = r.headers.get('x-wj-next-cursor');
    }
  }
  // Never finalize an archive spanning two revisions, even for client-side ZIPs.
  await read('complete');
  yield await smallFile('manifest.json', text(JSON.stringify({ header: h, signature, entries })), crc);
}

export async function* archiveChunks(ticket, read, crc = checksum, pipeSource) {
  const d = new Date(ticket.header.exportedAt);
  const time = (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | (d.getUTCSeconds() >> 1);
  const date = ((d.getUTCFullYear() - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate();
  const directory = [];
  let offset = 0, count = 0;
  for await (const { path, size, crc32, bytes } of members(ticket, read, crc)) {
    const name = text(path);
    const big = offset >= MAX32;
    const common = [[4, big ? 45 : 20, 2], [6, 0x800, 2], [10, time, 2], [12, date, 2],
      [14, crc32], [18, size], [22, size], [26, name.length, 2]];
    directory.push(header(46, [[0, 0x02014b50], [4, 45, 2],
      ...common.map(([i, n, w]) => [i + 2, n, w]), [30, big ? 12 : 0, 2], [42, big ? MAX32 : offset]]), name);
    if (big) directory.push(header(12, [[0, 1, 2], [2, 8, 2], [4, offset, 8]]));
    yield header(30, [[0, 0x04034b50], ...common]);
    yield name;
    if (bytes) yield bytes;
    else if (pipeSource) await pipeSource(await read('source'));
    else {
      // Safari versions without ReadableStream async iteration still support getReader().
      const reader = (await read('source')).body.getReader();
      let actual = 0, actualCrc = 0;
      try {
        for (;;) {
          const { value: chunk, done } = await reader.read();
          if (done) break;
          actual += chunk.length;
          if (actual > size) throw new Error('源码包长度超出清单，请重新下载');
          actualCrc = crc(chunk, actualCrc);
          yield chunk;
        }
      } finally {
        await reader.cancel().catch(() => {});
        reader.releaseLock();
      }
      if (actual !== size || actualCrc !== crc32) throw new Error('源码包长度或校验值不符，请重新下载');
    }
    offset += 30 + name.length + size;
    count++;
  }
  const start = offset;
  for (const chunk of directory) { yield chunk; offset += chunk.length; }
  const length = offset - start;
  if (count >= 65535 || offset >= MAX32) {
    yield header(56, [[0, 0x06064b50], [4, 44, 8], [12, 45, 2], [14, 45, 2],
      [24, count, 8], [32, count, 8], [40, length, 8], [48, start, 8]]);
    yield header(20, [[0, 0x07064b50], [8, offset, 8], [16, 1]]);
  }
  const n = Math.min(count, 65535);
  yield header(22, [[0, 0x06054b50], [8, n, 2], [10, n, 2],
    [12, Math.min(length, MAX32)], [16, Math.min(start, MAX32)]]);
}

export async function downloadArchive(kind, writable, request = fetch, progress) {
  try {
    const r = await request('/api/admin/exports', {
      method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'X-WJ-Request': '1', 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind, delivery: 'paged' })
    });
    if (!r.ok) throw new Error((await r.json()).message);
    const ticket = await r.json();
    if (!/^\/api\/admin\/exports\/[a-f0-9-]+$/.test(ticket.url) || ticket.header?.kind !== kind ||
        !/^wj-(source|data|full)-\d{14}\.zip$/.test(ticket.filename)) throw new Error('下载凭证无效');
    const read = async part => {
      const response = await request(ticket.url + '/' + part,
        { credentials: 'same-origin', redirect: 'error', cache: 'no-store' });
      if (!response.ok) throw new Error((await response.json()).message);
      return response;
    };
    let received = 0, reported = 0;
    for await (const chunk of archiveChunks(ticket, read)) {
      await writable.write(chunk);
      received += chunk.byteLength;
      if (progress && received - reported >= 1024 * 1024) {
        progress(received);
        reported = received;
      }
    }
    await writable.close();
    return ticket.filename;
  } catch (e) {
    await writable.abort(e).catch(() => {});
    throw e;
  }
}

// Browsers without a local file picker consume the same verified pages.
// Let the browser manage Blob storage. Do not publish a partial download.
export async function archiveBlob(kind, request = fetch, progress) {
  const { readable, writable } = new TransformStream();
  const [filename, blob] = await Promise.all([
    downloadArchive(kind, writable.getWriter(), request, progress),
    new Response(readable, { headers: { 'Content-Type': 'application/zip' } }).blob()
  ]);
  return { filename, blob };
}
