// Run in a clean checkout. Git archive takes bytes from the commit, never the working directory.
import {execFileSync,spawnSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {createReadStream,writeFileSync,mkdirSync,statSync,copyFileSync,existsSync} from 'node:fs'
import {createHash} from 'node:crypto'
import {crc32} from 'node:zlib'
const root=fileURLToPath(new URL('../',import.meta.url))
const git=(...args)=>execFileSync('git',args,{cwd:root,encoding:'utf8',maxBuffer:8*1024*1024}).trim()
const release=git('rev-parse','HEAD')
if(process.env.GITHUB_SHA&&process.env.GITHUB_SHA!==release)throw Error('GitHub SHA 与检出内容不一致。')
const tree=new Map(git('ls-tree','-r','-z',release).split('\0').filter(Boolean).map(row=>{
  const marker=row.indexOf('\t'),file=row.slice(marker+1)
  const [mode,type,oid]=row.slice(0,marker).split(' ')
  if(type!=='blob'||!['100644','100755'].includes(mode))throw Error('源码需要普通文件，请检查 '+file)
  return [file,oid]
}))
const names=[...tree.keys()]
for(const path of names){
  if(/(?:^|\/)(?:\.weijing-training\/|private\.json$|[^/]+\.(?:dpapi|exe)$)/i.test(path))
    throw Error('发布包不得包含本机凭据、运行数据或预编译程序，请检查 '+path)
  if(/(?:^|\/)(?:\.dev\.vars|\.env)(?:\.|$)/i.test(path)&&/\.example$/.test(path))continue
  if(/(?:^|\/)(?:\.env(?:\.|$)|\.dev\.vars|\.local\/|\.wrangler\/|node_modules\/|\.aws\/|\.codex[^/]*\/|\.git-credentials|id_rsa|id_ed25519|\.npmrc|\.netrc|secrets?\.|credentials\.|wrangler\.generated\.|.*\.(?:p12|pfx|pem|key|sqlite3?|db|log|zip)$)/i.test(path))
    throw Error('疑似私有文件，发布已停止。请审查 Git 中的 '+path)
}
for(const required of ['index.html','backend/worker.mjs','helper/Build.ps1','src/app.js','backend/pnpm-lock.yaml']){
  if(!names.includes(required))throw Error('完整源码必须在整合后的 Git 仓库生成，缺少 '+required)
}
// Inspect the exact tree being archived. Only filenames are collected, never matching lines.
const patterns=[
  '^version https://git-lfs\\.github\\.com/spec/v1',
  '-----BEGIN ([A-Z0-9]+ )*PRIVATE KEY-----',
  '(wj_|wa_|wr_)[0-9a-fA-F]{64}|gh[pousr]_[a-zA-Z0-9]{36}|github_pat_[a-zA-Z0-9_]{45,}',
  '^[[:space:]]*(BOOTSTRAP_TOKEN|PASSWORD_PEPPER|ARCHIVE_SECRET|MCP_CLIENT_SECRET|CLOUDFLARE_API_TOKEN|R2_SECRET_ACCESS_KEY)=[^[:space:]]{20,}'
]
const scan=spawnSync('git',['grep','-I','-l','-E',...patterns.flatMap(p=>['-e',p]),release,'--'],
  {cwd:root,encoding:'utf8',maxBuffer:1024*1024})
if(scan.status===0)throw Error('请先检查可能的秘密或未取回的 LFS 文件。\n'+scan.stdout)
if(scan.status!==1)throw Error('Git 发布前检查失败，停止打包。')
const out=join(root,'backend','.local','release')
mkdirSync(out,{recursive:true})
const output=name=>join(out,name)
function zip(name,paths=[],extra=[]){
  git('archive','--format=zip','-7','--output='+output(name),...extra.map(file=>'--add-file='+output(file)),release,'--',...paths)
}
async function fingerprint(name){
  const hash=createHash('sha256')
  let crc=0
  for await(const piece of createReadStream(output(name))){hash.update(piece);crc=crc32(piece,crc)}
  return {size:statSync(output(name)).size,sha256:hash.digest('hex'),crc32:crc}
}
const meta={release,format:'wj-v1',date:git('log','-1','--format=%cI')}
const descriptor=files=>writeFileSync(output('RELEASE.json'),JSON.stringify({...meta,files},null,2))
const parts=['backend','src/shared','src/library/data','src/library/media/catalog','MCP-START.md','helper/README.md','docs/自动发布.md']
descriptor(names.filter(p=>parts.some(part=>p===part||p.startsWith(part+'/'))))
zip('weijing-mcp.zip',parts,['RELEASE.json'])
// A local archive assembled after extraction uses only this signed-off file set.
const files=[...names,'weijing-mcp.zip']
const sha256={}
for(const file of files){
  const path=file==='weijing-mcp.zip'?output(file):join(root,file)
  const hash=createHash('sha256')
  // The manifest must describe exactly what git archive writes. Reject a
  // checkout with working edits, CRLF conversions or a missing tracked file.
  const object=tree.has(file)?createHash('sha1').update('blob '+statSync(path).size+'\0'):null
  for await(const chunk of createReadStream(path)){hash.update(chunk);object?.update(chunk)}
  if(object&&object.digest('hex')!==tree.get(file))throw Error('源码字节与发布提交不一致，请检查 '+file)
  sha256[file]=hash.digest('hex')
}
writeFileSync(output('RELEASE.json'),JSON.stringify({...meta,files,sha256},null,2))
zip('source.zip',[],['RELEASE.json','weijing-mcp.zip'])
const manifest={release,...await fingerprint('source.zip'),mcp:await fingerprint('weijing-mcp.zip')}
const binary=join(root,'helper/dist/WJSync.exe')
if(existsSync(binary)){
  copyFileSync(binary,output('WJSync.exe'))
  manifest.helper=await fingerprint('WJSync.exe')
}
writeFileSync(output('source.json'),JSON.stringify(manifest,null,2))
console.log(manifest)
