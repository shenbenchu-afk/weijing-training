export const stmt=(env,sql,...args)=>args.length?env.DB.prepare(sql).bind(...args):env.DB.prepare(sql)
export const first=(...args)=>stmt(...args).first()
export const all=async(...args)=>(await stmt(...args).all()).results
export const run=(...args)=>stmt(...args).run()
export const id=()=>crypto.randomUUID()
export const now=()=>new Date().toISOString()
export const encode=s=>new TextEncoder().encode(s)
export const hex=bytes=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('')
export const digest=async x=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',typeof x==='string'?encode(x):x)))
export const random=()=>hex(crypto.getRandomValues(new Uint8Array(32)))
export function fail(status,code,message){throw Object.assign(new Error(message),{status,code})}
export function check(ok,message='请核对字段类型和取值。',code='invalid_input'){if(!ok)fail(400,code,message)}
export function exists(row){if(!row)fail(404,'not_found','没有这条记录。');return row}
export function changed(r){if(!r.meta.changes)fail(409,'revision_conflict','记录已变更，请重新读取并核对。')}
export const guard=env=>[stmt(env,'INSERT INTO write_guard(ok) VALUES(changes()=1)'),stmt(env,'DELETE FROM write_guard')]
export function plain(v){return v!==null&&typeof v==='object'&&!Array.isArray(v)}
export function fields(obj,allowed){
  check(plain(obj)&&Object.keys(obj).every(k=>allowed.includes(k)),'包含不支持的字段或格式。')
}
export function str(x,name,max=128,re){
  check(typeof x==='string'&&!!x.trim()&&x.length<=max&&!/[\x00-\x1f<>]/.test(x)&&(!re||re.test(x)),name+' 无效。')
  return x.trim()
}
export const key=(x,name='id')=>str(x,name,128,/^[a-zA-Z0-9_-]+$/)
export function int(x,name,min=0,max=2147483647){
  check(Number.isSafeInteger(x)&&x>=min&&x<=max,name+' 应为 '+min+' 至 '+max+' 的整数。');return x
}
export function page(input){return int(Number(input.page??1),'page',1,1000000)}
export function time(x){
  check(typeof x==='string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(x)&&Number.isFinite(Date.parse(x))&&Date.parse(x)>0&&Date.parse(x)<=Date.now()+300000,'time 须为带时区的实际 ISO 对局时间。')
  check(new Date(x.slice(0,10)+'T00:00:00Z').toISOString().slice(0,10)===x.slice(0,10)&&Number(x.slice(11,13))<24,'请核对日期和小时。')
  return new Date(x).toISOString()
}
export function safeTree(value,depth=0){
  check(depth<=20,'对象嵌套过深。')
  if(typeof value==='string'){
    check(!/(?:-----BEGIN [^-\n]*PRIVATE KEY|(?:Bearer|Basic)\s+[a-z0-9_+./=-]{16,}|w[jar]_[a-f0-9]{64}\b|(?:gh[pousr]_|github_pat_)[a-z0-9_]{30,})/i.test(value),'不能保存凭据。')
  }else if(value&&typeof value==='object'){
    for(const [k,v] of Object.entries(value)){
      check(!/(__proto__|^constructor$|^prototype$|password|secret|api.?key|cookie|authorization|token|private.?key|puuid|account.?id|summoner.?id)/i.test(k),'不能保存凭据、客户端标识或保留字段。')
      safeTree(v,depth+1)
    }
  }
}
export function json(value,status=200,headers={}){
  return new Response(status===204?null:JSON.stringify(value),{status,headers:{'Content-Type':'application/json; charset=utf-8',...headers}})
}
export async function readJSON(req,limit=1024*1024){
  if(!req.body && req.method==='DELETE')return {}
  if(!/^application\/json(?:;|$)/i.test(req.headers.get('Content-Type')||''))fail(415,'json_required','请求须为 application/json。')
  const reader=req.body?.getReader()
  if(!reader)fail(400,'invalid_json','缺少 JSON。')
  const chunks=[]
  let n=0
  for(;;){
    const {done,value}=await reader.read()
    if(done)break
    n+=value.length
    if(n>limit){await reader.cancel();fail(413,'too_large','请求过大。')}
    chunks.push(value)
  }
  let data
  try{data=JSON.parse(await new Blob(chunks).text())}catch{fail(400,'invalid_json','JSON 解析失败。')}
  check(plain(data),'请提交 JSON 对象。')
  return data
}
export function asError(e){
  if(Number.isInteger(e.status)&&e.status>=400&&e.status<=599)return e
  if(/media deletion pending/i.test(String(e.message)))return Object.assign(new Error('需先完成媒体清理。'),{status:409,code:'cleanup_pending'})
  if(/uncertain_game|inconsistent_game/i.test(String(e.message)))return Object.assign(new Error('存在冲突对局，请核对时间和标识。'),{status:409,code:'ambiguous_match'})
  if(/constraint failed|SQLITE_CONSTRAINT/i.test(String(e.message)))return Object.assign(new Error('记录已更改、存在重复或仍有关联，请刷新后核对。'),{status:409,code:'conflict'})
  return Object.assign(new Error('服务暂时不可用，请稍后重试。'),{status:500,code:'internal'})
}
