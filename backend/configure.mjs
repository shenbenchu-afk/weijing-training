import {existsSync,readFileSync,writeFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
const base=fileURLToPath(new URL('./',import.meta.url))
process.chdir(base)
const config=JSON.parse(readFileSync('wrangler.jsonc','utf8'))
const required=(key,re=/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/)=>{
  const val=process.env[key]
  if(!val||!re.test(val))throw Error('Missing or invalid '+key)
  return val
}
config.name=required('WORKER_NAME')
config.d1_databases[0].database_id=required('D1_DATABASE_ID',/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i)
config.d1_databases[0].database_name=required('D1_DATABASE_NAME')
if(process.env.FILES_KV_ID){
  config.kv_namespaces=[{binding:'FILES',id:required('FILES_KV_ID',/^[a-f0-9]{32}$/)}]
  if(!process.env.R2_BUCKET)delete config.r2_buckets
}
if(config.r2_buckets)config.r2_buckets[0].bucket_name=required('R2_BUCKET')
if(process.env.MCP_ENDPOINT)config.vars.MCP_ENDPOINT=required('MCP_ENDPOINT',/^https:\/\/[a-z0-9.-]+\/mcp$/)
if(process.env.MCP_ONLY==='1')config.vars.MCP_ONLY='1'
config.vars.RELEASE=process.env.GITHUB_SHA??(existsSync('../.git')?execFileSync('git',['rev-parse','HEAD'],{encoding:'utf8'}).trim():JSON.parse(readFileSync('../RELEASE.json','utf8')).release)
if(!/^[\da-f]{40}$/.test(config.vars.RELEASE))throw Error('Invalid release')
const combined=existsSync('../index.html')&&config.vars.MCP_ONLY!=='1'
if(combined){
  if(!existsSync('.local/site/index.html'))throw Error('请先在项目根目录运行 node scripts/build-site.mjs。')
  config.assets={
    directory:'./.local/site',
    html_handling:'auto-trailing-slash',
    not_found_handling:'none',
    run_worker_first:['/api/*','/mcp','/mcp/*','/oauth/*','/.well-known/*']
  }
}
if(process.env.PUBLIC_HOST){
  const host=required('PUBLIC_HOST',/^[a-z0-9.-]+\.[a-z]{2,}$/)
  config.workers_dev=false
  config.routes=(combined?['/*']:['/api/*','/mcp','/.well-known/oauth-authorization-server','/.well-known/oauth-protected-resource*','/oauth/*'])
    .map(part=>({pattern:host+part,zone_name:required('ZONE_NAME',/^[a-z0-9.-]+\.[a-z]{2,}$/)}))
}
writeFileSync('wrangler.generated.json',JSON.stringify(config,null,2))
