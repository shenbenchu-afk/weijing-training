// Same-origin, read-only browser transport. Keep business data out of the static cache.
export async function read(path,query={},signal){
  const params=new URLSearchParams()
  for(const [k,v] of Object.entries(query))if(v!=null && v!=='')params.set(k,v)
  const r=await fetch('/api/'+path+(params.size?'?'+params:''),{
    credentials:'same-origin',signal:signal?AbortSignal.any([signal,AbortSignal.timeout(20000)]):AbortSignal.timeout(20000),cache:'no-store',redirect:'error'})
  const data=await r.json()
  if(!r.ok)throw Object.assign(new Error(data.message),{status:r.status,code:data.code})
  return data
}
async function pages(endpoint,params,signal){
  const rows=[]
  for(let page=1;;page++){
    const v=await read(endpoint,{...params,page},signal)
    rows.push(...v[endpoint])
    if(!(v.hasMore??(v.total>rows.length)))break
  }
  if(new Set(rows.map(r=>r.id)).size!==rows.length)throw Error('翻页期间数据已更新，请刷新。')
  return rows
}
export const listAccounts=async signal=>(await read('accounts',{},signal)).accounts
export async function historyPage(account,{page=1,status='全部',champion}={},signal){
  if(!account)return {rows:[],page:1,pages:0,total:0}
  const data=await read('matches',{account,page,status,champion,view:'list'},signal)
  const count=Math.ceil(data.total/data.pageSize)
  if(page>Math.max(1,count))return historyPage(account,{page:Math.max(1,count),status,champion},signal)
  return {rows:data.matches,page:data.page,pages:count,total:data.total}
}
async function owned(account,kind,id,signal){
  if(!account||!id)return null
  try{
    const item=await read(kind+'/'+encodeURIComponent(id),{},signal)
    return item.account===account?item:null
  }catch(e){if([400,404].includes(e.status))return null;throw e}
}
export const match=(account,id,signal)=>owned(account,'matches',id,signal)
export function createLibrary(signal){
  const list=(account,section,filters={})=>account?pages('articles',{account,section,view:'list',...filters},signal):Promise.resolve([])
  return {
    listArticles:list,
    async directory(account,section,page=1){
      if(!account)return {page:1,pageSize:12,total:0,articles:[]}
      const fetchPage=page=>read('articles',{account,section,view:'directory',page},signal)
      const result=await fetchPage(page)
      const last=Math.max(1,Math.ceil(result.total/result.pageSize))
      return page>last?fetchPage(last):result
    },
    findArticle:(account,id)=>owned(account,'articles',id,signal),
    async getStudy(account,champion,section='article'){
      const hero=read('heroes/'+encodeURIComponent(champion),{},signal)
      const [base,articles,matchups,builds]=await Promise.all([hero,
        section==='article'?list(account,'heroes',{champion}):[],
        section==='lane'?list(account,'matchups',{champion}):[],
        account&&['build','lane'].includes(section)?pages('builds',{account,champion},signal):[]])
      const opponents=new Map()
      for(const note of matchups){
        if(!opponents.has(note.opponent))opponents.set(note.opponent,{key:note.opponent,articles:[]})
        opponents.get(note.opponent).articles.push(note)
      }
      return {...base,articles,opponents:[...opponents.values()],builds:builds.filter(b=>b.account===account)}
    }
  }
}
