// Windows integration test. Only synthetic LCU data goes to a private, ephemeral Worker.
import {admin,makeEnv,origin} from '../backend/testing/env.mjs'
import worker from '../backend/worker.mjs'
import {spawn} from 'node:child_process'
import {createServer} from 'node:http'
import {once} from 'node:events'
import {fileURLToPath} from 'node:url'
import assert from 'node:assert/strict'

const env=await makeEnv()
const session=await admin(env)
const keyResponse=await session('/api/admin/mcp/keys','POST',{name:'helper-test',scope:'sync'})
assert.equal(keyResponse.status,201)
const {secret}=await keyResponse.json()
let dropped=false
const bridge=createServer(async (incoming,outgoing)=>{
  try {
    const body=[]
    for await (const chunk of incoming) body.push(chunk)
    const res=await worker.fetch(new Request(origin+incoming.url,{
      method:incoming.method,headers:incoming.headers,body:body.length?Buffer.concat(body):undefined
    }),env)
    const bytes=Buffer.from(await res.arrayBuffer())
    if (!res.ok && incoming.url!=='/api/sync/status') console.error('Worker rejected the synthetic request',res.status,JSON.parse(bytes).code)
    if (!dropped && res.ok && incoming.url==='/api/sync/matches') {
      dropped=true
      outgoing.destroy()
      return
    }
    outgoing.writeHead(res.status,{'content-type':'application/json','content-length':bytes.length})
    outgoing.end(bytes)
  } catch(e) {
    console.error('Bridge failed',e.name)
    outgoing.writeHead(500).end()
  }
})
bridge.listen(0,'127.0.0.1')
await once(bridge,'listening')
try {
  const test=spawn(fileURLToPath(new URL('./dist/Check.exe',import.meta.url)),['--site'],{
    windowsHide:true,stdio:['pipe','inherit','inherit'],timeout:30000
  })
  test.stdin.end('http://127.0.0.1:'+bridge.address().port+'\n'+secret+'\n')
  const [code]=await once(test,'exit')
  assert.equal(code,0)
  assert.ok(dropped)
  const records=env._db.prepare('SELECT data,raw FROM matches').all()
  assert.equal(records.length,1)
  assert.equal(JSON.parse(records[0].data).rankSettlement.deltaLP,18)
  assert.equal(JSON.parse(records[0].data).participants.length,10)
  assert.doesNotMatch(records[0].raw,/puuid|secret|token|dummy-player-test-100/i)
  assert.equal(env._db.prepare('SELECT count(*) n FROM snapshots').get().n,1)
  console.log('WinForms transport → Worker → SQLite integration passed, including response loss.')
} finally {
  bridge.close()
  env._db.close()
}
