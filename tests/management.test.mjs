import test from 'node:test';
import assert from 'node:assert/strict';
import {managementClient,can} from '../src/management/api.js';
import {zipChunks} from '../scripts/zip.mjs';

test('归档拒绝不安全或重复路径',async()=>{
  async function build(names){for await(const _chunk of zipChunks(names.map(name=>({name,bytes:Buffer.from('sample')})))){}}
  for(const names of [['../invalid'],['data/../sample'],['/data'],['C:/absolute'],['a','a']]){
    await assert.rejects(build(names),/归档路径无效/);
  }
});
test('前端在离线、缺失权限、会话到期时关闭管理，已有密钥仅保留元信息',async()=>{
  let expired=0;
  const stub=(data,status=200)=>managementClient({transport:async()=>Response.json(data,{status}),onExpired:()=>expired++});
  const absent=await managementClient({transport:async()=>{throw new Error('offline');}}).session();
  assert.equal(absent.offline,true);assert.equal(can(absent,'mcp:manage'),false);
  const partial={role:'admin',username:'test',permissions:['training:write'],expiresAt:new Date(Date.now()+100_000).toISOString()};
  const allowed=await stub(partial).session();
  assert.equal(can(allowed,'training:write'),true);assert.equal(can(allowed,'mcp:manage'),false);
  assert.equal((await stub({...partial,expiresAt:new Date(0)}).session()).role,'guest');
  assert.equal((await stub({...partial,permissions:null}).session()).role,'guest');
  const data=await stub({endpoint:'https://example.org/mcp',keys:[{id:'a1',secret:'hidden',hash:'also-hidden'}]}).mcp();
  assert.ok(!('secret' in data.keys[0])&&!('hash' in data.keys[0]));
  await assert.rejects(stub({message:'已过期'},401).mcp(),/已过期/);
  assert.equal(expired,1);
});
