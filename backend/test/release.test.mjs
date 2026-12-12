import test from 'node:test'
import assert from 'node:assert/strict'
import {plan,verifyRelease} from '../publish.mjs'
import {readFileSync} from 'node:fs'
import {crc32} from 'node:zlib'
import {createHash} from 'node:crypto'

test('publication refuses changed bytes, CRCs or source descriptors before any upload',async()=>{
  const file=new URL('./release.test.mjs',import.meta.url)
  const bytes=readFileSync(file)
  const pin={sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length,crc32:crc32(bytes)}
  await verifyRelease(file,pin)
  for(const override of [{size:pin.size+1},{sha256:'0'.repeat(64)},{crc32:pin.crc32+1}])
    await assert.rejects(verifyRelease(file,{...pin,...override}),/CRC32/)
})

test('release pinning, Wrangler small uploads and large R2 multipart selection',()=>{
  const release='f'.repeat(40)
  const config={vars:{RELEASE:release},r2_buckets:[{binding:'BUCKET',bucket_name:'private-test'}]}
  assert.deepEqual(plan({release,size:280000000},config),{prefix:'private-test/releases/'+release+'/',multipart:false})
  assert.equal(plan({release,size:550000000},config).multipart,true)
  assert.throws(()=>plan({release:'a'.repeat(40),size:1000000},config))
  assert.throws(()=>plan({release,size:2**32},config))
})
