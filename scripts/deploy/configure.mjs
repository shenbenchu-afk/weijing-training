// Generate only non-secret binding settings locally. The publishing token must
// be installed as a Worker secret and scoped to the two existing application Workers.
import {fileURLToPath} from 'node:url'
import {mkdir,writeFile} from 'node:fs/promises'
const env=process.env
const read=(key,re=/^[a-z0-9-]{3,60}$/)=>{
  const value=env[key]
  if(!value||!re.test(value))throw Error('Missing or invalid '+key)
  return value
}
const id=/^[a-f0-9]{32}$/
const uuid=/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/
const origin=/^https:\/\/[a-z0-9.-]+$/
const destination=fileURLToPath(new URL('../../backend/.local/',import.meta.url))
const vars={
  ACCOUNT:read('CLOUDFLARE_ACCOUNT_ID',id),SITE:read('WORKER_NAME'),MCP:read('MCP_WORKER_NAME'),
  REPO:read('REPO',/^[\w.-]+\/[\w.-]+$/),REPO_ID:read('REPO_ID',/^\d+$/),OWNER_ID:read('OWNER_ID',/^\d+$/),
  REPO_VISIBILITY:read('REPO_VISIBILITY',/^(?:public|private)$/),
  NAMESPACE_ID:read('FILES_KV_ID',id),DATABASE_ID:read('D1_DATABASE_ID',uuid),
  PUBLISH_ORIGIN:read('PUBLISH_ORIGIN',origin),MCP_ORIGIN:read('MCP_ORIGIN',origin)
}
if(env.R2_BUCKET)vars.R2_BUCKET=read('R2_BUCKET')
const config={
  name:read('PUBLISH_WORKER_NAME'),main:'../../scripts/deploy/gateway.mjs',
  compatibility_date:'2026-05-01',workers_dev:true,preview_urls:false,observability:{enabled:false},
  vars,d1_databases:[{binding:'DB',database_id:vars.DATABASE_ID,database_name:read('D1_DATABASE_NAME')}],
  kv_namespaces:[{binding:'FILES',id:vars.NAMESPACE_ID}]
}
if(new Set([vars.SITE,vars.MCP,config.name]).size!==3)throw Error('Use three distinct Workers')
await mkdir(destination,{recursive:true})
await writeFile(destination+'publisher.json',JSON.stringify(config,null,2))
