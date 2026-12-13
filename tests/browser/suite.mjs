// Every write goes to a new local workerd instance, never a running site.
import {spawn} from 'node:child_process'
import {randomBytes} from 'node:crypto'
import {mkdtemp,rm,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath} from 'node:url'
import {seed} from './seed.mjs'

const root=fileURLToPath(new URL('../../',import.meta.url))
const work=await mkdtemp(join(tmpdir(),'weijing-ui-'))
process.env.WJ_HOME=work
process.env.WRANGLER_SEND_METRICS='false'
function run(...args){
  return new Promise((resolve,reject)=>{
    const child=spawn(process.execPath,args,{cwd:root,stdio:'inherit',windowsHide:true})
    child.on('error',reject)
    child.on('exit',code=>code===0?resolve():reject(Error(args[0]+' 测试退出码 '+code)))
  })
}
let site
try{
  const {start}=await import('../../scripts/start.mjs')
  site=await start({port:0,build:!process.argv.includes('--skip-build')})
  process.env.PREVIEW_URL=site.origin
  const data=await seed(site.origin,randomBytes(24).toString('hex'),105)
  await writeFile(join(work,'data.json'),JSON.stringify(data))
  await run('scripts/verify-entry.mjs')
  await run('scripts/verify-ability-focus.mjs')
  await run('scripts/verify-mobile.mjs')
  await run('tests/browser/project.mjs')
  await run('tests/browser/music.mjs')
  await run('tests/browser/art-census.mjs',join(work,'census.json'))
  if(process.env.WJ_MEASURE)await run('tests/browser/measure.mjs',process.env.WJ_MEASURE)
  await site.close()
  site=null
  await run('tests/browser/pwa.mjs')
  await run('tests/browser/integration.mjs')
  console.log('PC、移动端、PWA 和本机数据服务检查全部通过。')
}finally{
  await site?.close()
  await rm(work,{recursive:true,force:true,maxRetries:5,retryDelay:200})
}
