import test from 'node:test'
import assert from 'node:assert/strict'
import {once} from 'node:events'
import http from 'node:http'
import {Client} from '@modelcontextprotocol/sdk/client/index.js'
import {StreamableHTTPClientTransport} from '@modelcontextprotocol/sdk/client/streamableHttp.js'
import {makeEnv,admin,client} from '../testing/env.mjs'
import worker from '../worker.mjs'
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
const account='sdk-test'
test('official MCP SDK over loopback Streamable HTTP → Worker → shared D1 and media',async t=>{
  const env=await makeEnv(),request=await admin(env)
  const server=http.createServer(async (req,res)=>{
    const data=[]
    for await(const piece of req)data.push(piece)
    const r=await worker.fetch(new Request('http://127.0.0.1'+req.url,{method:req.method,headers:req.headers,body:data.length?Buffer.concat(data):undefined}),env)
    res.writeHead(r.status,Object.fromEntries(r.headers))
    res.end(Buffer.from(await r.arrayBuffer()))
  })
  server.listen(0,'127.0.0.1')
  await once(server,'listening')
  t.after(()=>{server.closeAllConnections();server.close()})
  const url=new URL('http://127.0.0.1:'+server.address().port+'/mcp')
  async function connect(scope){
    const key=await (await request('/api/admin/mcp/keys','POST',{name:'sdk',scope})).json()
    const c=new Client({name:'acceptance',version:'1'},{capabilities:{}})
    const transport=new StreamableHTTPClientTransport(url,{requestInit:{headers:{Authorization:'Bearer '+key.secret}}})
    await c.connect(transport)
    t.after(async()=>c.close())
    const call=(name,args={})=>c.callTool({name,arguments:args})
    const run=async(...args)=>{
      const result=await call(...args)
      assert.ok(!result.isError,result.content[0].text)
      return result.structuredContent
    }
    return {c,call,run,...key}
  }
  const reader=await connect('read'),writer=await connect('read_write')
  assert.equal((await reader.c.listTools()).tools.some(t=>t.name==='create_article'),false)
  assert.equal((await writer.c.listTools()).tools.some(t=>t.name==='create_article'),true)
  await assert.rejects(reader.call('upload_media',{base64:png}),/权限|无权/)
  await assert.rejects(connect('sync'))
  const result=await (await request('/api/matches','POST',{account,region:'HN1',season:'2026',queueId:420,gameId:'33',duration:1800,
    champion:'Ahri',win:false,time:'2026-02-01T02:00:00Z'})).json()
  assert.equal((await reader.run('list_matches',{account})).matches[0].id,result.id)
  const media=await writer.run('upload_media',{base64:png})
  const image=await reader.call('get_media',{id:media.id})
  assert.equal(image.content[0].data,png)
  const base={account,section:'reviews',matchIds:[result.id],title:'SDK',body:'![图]('+media.url+')'}
  const article=await writer.run('create_article',base)
  const rest=await client(env)
  const articleUrl='/api/articles/'+article.id
  assert.equal((await (await rest(articleUrl)).json()).matches[0].id,result.id)
  assert.equal(Buffer.from(await (await rest(media.url)).arrayBuffer()).toString('base64'),png)
  assert.equal((await writer.call('delete_media',{id:media.id})).isError,true)
  await writer.run('update_article',{...base,...article,title:'第二版'})
  assert.equal((await reader.run('get_article',{id:article.id})).title,'第二版')
  const duel={account,section:'matchups',champion:'Sylas',opponent:'Ahri',role:'top',title:'长线换血',body:'先看兵线。'}
  const note=await writer.run('create_article',duel)
  const byLane=role=>reader.run('list_articles',{account,section:'matchups',champion:'Sylas',role})
  assert.equal((await byLane('top')).articles[0].role,'top')
  await writer.run('update_article',{...duel,...note,role:'mid'})
  assert.equal((await byLane('top')).articles.length,0)
  assert.equal((await byLane('mid')).articles[0].id,note.id)
  await writer.run('delete_article',{id:note.id,revision:2})
  const report=await writer.run('create_analysis',{account,kind:'rank',comment:'样本不足'})
  assert.ok((await reader.run('get_analysis',{id:report.id})).evidence)
  await writer.run('delete_article',{id:article.id,revision:2})
  await writer.run('delete_media',{id:media.id})
  assert.equal((await rest(articleUrl)).status,404)
  await request('/api/admin/mcp/keys/'+writer.key.id,'DELETE')
  await assert.rejects(writer.c.listTools())
  assert.equal((await reader.run('list_accounts')).accounts.length,1)
})
