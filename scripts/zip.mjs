// Small, dependency-free ZIP writer for the local release. Keep only the
// current file and central directory in memory, not a second copy of the site.
import * as zlib from 'node:zlib';
import {readFile} from 'node:fs/promises';
import {promisify} from 'node:util';
const compress=promisify(zlib.deflateRaw);
const {crc32}=zlib;
export async function* zipChunks(entries,date=new Date()){
  const items=[],names=new Set();
  let offset=0;
  for await(const entry of entries){
    const name=Buffer.from(entry.name);
    if(names.has(entry.name)||name.length>65535||entry.name.split('/').some(s=>!s||s==='..'||s==='.')||/[\\:\0]/.test(entry.name)){
      throw new Error('归档路径无效');
    }
    names.add(entry.name);
    const bytes=entry.bytes??await readFile(entry.file);
    const method=/\.(?:js|mjs|css|json|py|md|html|svg|txt)$/i.test(entry.name)?8:0;
    const payload=method?await compress(bytes):bytes;
    const header=Buffer.alloc(30);
    header.writeUInt32LE(0x04034b50);
    header.writeUInt16LE(20,4);header.writeUInt16LE(0x800,6);header.writeUInt16LE(method,8);
    header.writeUInt16LE((date.getHours()<<11)|(date.getMinutes()<<5)|(date.getSeconds()>>1),10);
    header.writeUInt16LE(((date.getFullYear()-1980)<<9)|((date.getMonth()+1)<<5)|date.getDate(),12);
    header.writeUInt32LE(crc32(bytes),14);header.writeUInt32LE(payload.length,18);
    header.writeUInt32LE(bytes.length,22);header.writeUInt16LE(name.length,26);
    const index=Buffer.alloc(46);
    index.writeUInt32LE(0x02014b50);index.writeUInt16LE(20,4);
    header.copy(index,6,4);index.writeUInt32LE(offset,42);
    items.push(index,name);
    yield Buffer.concat([header,name]);yield payload;
    offset+=header.length+name.length+payload.length;
  }
  const directory=Buffer.concat(items);
  const end=Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50);
  end.writeUInt16LE(names.size,8);end.writeUInt16LE(names.size,10);
  end.writeUInt32LE(directory.length,12);end.writeUInt32LE(offset,16);
  yield directory;yield end;
}
