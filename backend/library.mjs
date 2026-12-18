import MarkdownIt from 'markdown-it'
import heroes from '../src/library/data/heroes.json' with {type:'json'}
import champion from '../src/library/data/champion.json' with {type:'json'}
import item from '../src/library/data/item.json' with {type:'json'}
import rune from '../src/library/data/rune.json' with {type:'json'}
import spell from '../src/library/data/spell.json' with {type:'json'}
import {check,fields,int,key,str,page,exists,fail,now,encode,stmt,guard,all,first,run,changed,id} from './common.mjs'
import {selection,matchView} from './matches.mjs'
import {iconPath as icon,CATALOG_VERSION as version,CATALOG_SOURCE as source} from '../src/shared/catalog.mjs'
import {HERO_IDS as pool, ROLE_NAMES} from '../src/shared/definitions.mjs'
const catalog={champion,item,rune,spell,skill:pool.flatMap(hero=>Object.values(heroes[hero].skills).map(s=>({...s,champion:hero})))}
const lookup={};
function official(kind, value) {
  if (typeof value !== 'string' && !Number.isSafeInteger(value)) return undefined
  lookup[kind]??=new Map(catalog[kind].map(entry=>[String(entry.id),entry]))
  return lookup[kind].get(String(value))
}
const sections=['reviews','insights','heroes','matchups']
const parser=new MarkdownIt({html:true,linkify:false,breaks:false})
// Inspect even schemes markdown-it would otherwise leave as literal text.
parser.validateLink=()=>true
const embedded=/^\/api\/media\/([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/
const svgElements = new Set('svg g path text tspan circle rect line polyline polygon ellipse title desc'.split(' '))
const svgAttributes = new Set(
  ('xmlns width height viewBox preserveAspectRatio x x1 x2 y y1 y2 dx dy cx cy rx ry r points d transform ' +
   'fill stroke stroke-width stroke-linejoin stroke-linecap stroke-dasharray fill-rule opacity fill-opacity ' +
   'stroke-opacity font-family font-size font-weight text-anchor dominant-baseline').split(' ')
)

// Match the PC reader's static image subset. No styles, event handlers, links,
// user-defined namespaces, external resources or XML processing instructions.
function validateSvg(source) {
  const invalid = 'SVG 只支持静态基本图形和文本。'
  const stack = []
  let root = false
  const tokens = /<\/?[a-zA-Z]+[^<>]*>|[^<]+/gy
  const attr = /\s+([a-zA-Z-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/gy
  let cursor = 0
  while (cursor < source.length) {
    const match = tokens.exec(source)
    check(match, invalid)
    cursor = tokens.lastIndex
    const tag = match[0]
    if (!tag.startsWith('<')) {
      check(stack.length || !tag.trim(), invalid)
      continue
    }
    const name = /^<\/?([a-zA-Z]+)/.exec(tag)[1]
    check(svgElements.has(name), invalid)
    if (tag.startsWith('</')) {
      check(stack.pop() === name && tag.slice(name.length + 2, -1).trim() === '', invalid)
      continue
    }
    if (!stack.length) {
      check(!root && name === 'svg', invalid)
      root = true
    }
    const single = tag.endsWith('/>')
    const attributes = tag.slice(name.length + 1, single ? -2 : -1).trimEnd()
    const seen = new Set()
    attr.lastIndex = 0
    while (attr.lastIndex < attributes.length) {
      const part = attr.exec(attributes)
      check(part && svgAttributes.has(part[1]) && !seen.has(part[1]), invalid)
      const value = part[2] ?? part[3]
      seen.add(part[1])
      if (part[1] === 'xmlns') check(name === 'svg' && value === 'http://www.w3.org/2000/svg', invalid)
      else check(!/[\\&:<>]|url\s*\(|@import/i.test(value), invalid)
    }
    if (!single) stack.push(name)
    check(stack.length <= 64, invalid)
  }
  check(root && !stack.length, invalid)
}

function validateDiagram(token) {
  // markdown-it decodes entities and uses only the first word of fence info.
  const lang = parser.utils.unescapeAll(token.info).trim().split(/\s+/, 1)[0].toLowerCase()
  if (!['svg', 'mermaid', 'dot', 'graphviz'].includes(lang)) return
  const source = token.content
  check(source.length <= (lang === 'svg' ? 30000 : 16000), '图示超过阅读器的大小限制。')
  if (lang === 'svg') return validateSvg(source)
  const active = /%%\s*\{|^\s*---|\b(?:click|callback|href|hrefTarget|image|shapefile|URL|target|stylesheet|src|style)\s*[=:\s]|\/\/|url\s*\(|@import|<[a-z/!?]|&#|\\u[0-9a-f]{4}/im
  check(!active.test(source), '图示不可启用交互、脚本、HTML、远程资源或外部配置。')
}

function validateBody(text,format){
  check(typeof text==='string'&&text.trim()&&encode(text).length<=180*1024,'正文限 180 KiB。')
  check(!/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text), '正文包含非法控制字符。')
  const compact=text.replace(/[\u0000-\u0020\\]/g,'')
  check(!/(?:javascript|vbscript|data|file):|<\s*(?:script|iframe|object|embed|foreignobject)\b|\bon[a-z]+\s*=/i.test(compact),'正文包含不安全的标记或协议。')
  const media=new Set()
  if(format==='text'){check(!/<[a-z!/]/i.test(text),'纯文本不能含 HTML。');return media}
  const inspect=tokens=>{
    for(const t of tokens){
      check(!['html_block','html_inline'].includes(t.type),'正文禁用 HTML，请使用 Markdown 或安全图示围栏。')
      if(t.type==='image'||t.type==='link_open'){
        const url=t.attrGet(t.type==='image'?'src':'href')||''
        const ref=embedded.exec(url)
        if(ref)media.add(ref[1])
        else{
          check(t.type!=='image','图片请先上传，再引用 /api/media/{id}。')
          let safe=false
          try{
            const link=new URL(url)
            safe=link.protocol==='https:'&&!link.username&&!link.password
          }catch{safe=/^#[\w-]+$/.test(url)}
          check(safe,'仅允许 HTTPS 链接或页内锚点。')
        }
      }
      if(t.type==='fence')validateDiagram(t)
      if(t.children)inspect(t.children)
    }
  }
  inspect(parser.parse(text,{}))
  return media
}
function ids(values,max){
  check(Array.isArray(values)&&values.length<=max&&new Set(values).size===values.length,'关联数量超限或重复。')
  return values.map(v=>key(v))
}
const articleDate=t=>new Date(Date.parse(t)+28800000).toISOString().slice(0,10)
// Resolve pre-role notes only on read. Match title labels, never prose about
// ganks or roaming. The two old solo-lane sets also have unlabelled top notes.
const matchupRole=`CASE WHEN section='matchups' THEN COALESCE(role,CASE
  WHEN title LIKE '中路%' OR title LIKE '中单%' OR title LIKE '%中路对线%' THEN 'mid'
  WHEN title LIKE '上路%' OR title LIKE '上单%' OR title LIKE '%上路对线%' THEN 'top'
  WHEN title LIKE '打野%' OR title LIKE '%打野博弈%' THEN 'jungle'
  WHEN title LIKE '下路%' OR title LIKE 'ADC%' THEN 'bot'
  WHEN title LIKE '辅助%' THEN 'support'
  WHEN champion IN ('Akali','Yone') AND opponent IN
    ('Aatrox','Camille','Darius','Fiora','Garen','Irelia','Jax','Malphite','Mordekaiser','Renekton','Rumble','Sett') THEN 'top'
  ELSE 'mid' END) END`
function article(row){
  const {created_at,updated_at,match_ids,media_ids,lane_role,...a}=row
  if(lane_role)a.role=lane_role
  else delete a.role
  return {...a,createdAt:created_at,updatedAt:updated_at,date:articleDate(created_at),
    status:'completed',matchIds:JSON.parse(match_ids),mediaIds:JSON.parse(media_ids)}
}
const articleFields="a.*,"+matchupRole+" AS lane_role,(SELECT json_group_array(match_id) FROM (SELECT match_id FROM article_matches WHERE article_id=a.id ORDER BY position)) match_ids,(SELECT json_group_array(media_id) FROM article_media WHERE article_id=a.id) media_ids"
function checkRole(input){
  if(input.role===undefined)return
  check((!input.section||input.section==='matchups')&&typeof input.role==='string'&&Object.hasOwn(ROLE_NAMES,input.role),'对位分路无效。')
}
async function articles(env,method,aid,input){
  if(method==='DELETE'&&aid){
    changed(await run(env,'DELETE FROM articles WHERE id=? AND revision=?',aid,int(input.revision,'revision',1)))
    return {id:aid,deleted:true}
  }
  if(method==='GET'&&aid){
    const [entries, matches] = await env.DB.batch([
      stmt(env,'SELECT '+articleFields+' FROM articles a WHERE a.id=?',aid),
      stmt(env,'SELECT '+selection+' FROM matches m JOIN article_matches am ON m.id=am.match_id WHERE am.article_id=? ORDER BY position',aid)
    ])
    const entry = article(exists(entries.results[0]))
    return {...entry,matches:matches.results.map(matchView)}
  }
  if(method==='GET'){
    const p=page(input),args=[key(input.account)],where=['account=?']
    for(const k of ['section','champion','opponent'])if(input[k]){where.push(k+'=?');args.push(key(input[k]))}
    checkRole(input)
    if(input.role){where.push('('+matchupRole+')=?');args.push(input.role)}
    if(input.matchId){where.push('EXISTS(SELECT 1 FROM article_matches WHERE article_id=a.id AND match_id=?)');args.push(key(input.matchId))}
    if(input.q){where.push("instr(lower(title||' '||summary||' '||body),lower(?))>0");args.push(str(input.q,'q'))}
    if(input.view==='lane'){
      check(input.section==='matchups'&&Object.hasOwn(heroes,input.champion))
      const rows=await all(env,'SELECT id,title,opponent,'+matchupRole+' AS role FROM articles a WHERE '+
        where.join(' AND ')+' ORDER BY created_at DESC,id DESC LIMIT 101 OFFSET ?',...args,(p-1)*100)
      return {page:p,hasMore:rows.length>100,articles:rows.slice(0,100)}
    }
    if(input.view==='directory'){
      const size=12
      const filter=' FROM articles a WHERE '+where.join(' AND ')
      const fields='SELECT id,title,created_at,summary,(SELECT count(*) FROM article_matches WHERE article_id=a.id) AS matchCount'
      // Rows and total must come from one snapshot even during a new import.
      const [list,count]=await env.DB.batch([
        stmt(env,fields+filter+' ORDER BY created_at DESC,id DESC LIMIT ? OFFSET ?',...args,size,(p-1)*size),
        stmt(env,'SELECT count(*) AS total'+filter,...args)
      ])
      const total=count.results[0].total
      return {page:p,pageSize:size,total,hasMore:p*size<total,
        articles:list.results.map(({created_at,...note})=>({...note,date:articleDate(created_at)}))}
    }
    const columns=input.view==='list'?articleFields.replace('a.*','a.id,a.account,a.section,a.title,a.champion,a.opponent,a.summary,a.created_at,a.updated_at,a.revision'):articleFields
    const rows=await all(env,'SELECT '+columns+' FROM articles a WHERE '+where.join(' AND ')+' ORDER BY '+(input.section==='heroes'?"CASE WHEN title LIKE '%完整攻略%' THEN 0 WHEN title LIKE '%八维参考%' THEN 1 ELSE 2 END,created_at DESC,id DESC":'created_at DESC,id DESC')+' LIMIT 21 OFFSET ?',...args,(p-1)*20)
    return {page:p,hasMore:rows.length>20,articles:rows.slice(0,20).map(article)}
  }
  if(method!==(aid?'PUT':'POST'))fail(405,'method','请按接口规范提交。')
  fields(input,['account','section','champion','opponent','role','title','body','summary','format','version','source','matchIds','mediaIds','revision'])
  checkRole(input)
  const {section,champion:hero=null,opponent=null,body,format='markdown'}=input
  const account=key(input.account)
  check(sections.includes(section)&&['markdown','text'].includes(format))
  check(['heroes','matchups'].includes(section)?pool.includes(hero):hero===null,'栏目与英雄不匹配。')
  check(section==='matchups'?!!official('champion',opponent)&&opponent!==hero:opponent===null,'对位英雄不匹配。')
  const matchIds=ids(input.matchIds??[],12)
  check(section!=='reviews'||matchIds.length>0,'对局复盘须关联战绩。')
  const media=validateBody(body,format)
  for(const mid of ids(input.mediaIds??[],24))media.add(mid)
  check(media.size<=24,'每篇至多 24 张图片。')
  const values=[section,hero,opponent,str(input.title,'title',160),body,input.summary?str(input.summary,'summary',1024):'',format,
    input.version?str(input.version,'version',48):null,input.source?str(input.source,'source',256):null]
  const ref=aid||id(),t=now()
  const revision=aid?int(input.revision,'revision',1):0
  const writes=aid?[
    stmt(env,`UPDATE articles SET section=?,champion=?,opponent=?,title=?,body=?,summary=?,format=?,version=?,source=?,
      role=CASE WHEN ?='matchups' THEN COALESCE(?,${matchupRole},'mid') END,updated_at=?,revision=revision+1
      WHERE id=? AND account=? AND revision=?`,...values,section,input.role??null,t,ref,account,revision),
    ...guard(env),stmt(env,'DELETE FROM article_matches WHERE article_id=?',ref),stmt(env,'DELETE FROM article_media WHERE article_id=?',ref)
  ]:[stmt(env,`INSERT INTO articles(id,account,section,champion,opponent,title,body,summary,format,version,source,created_at,updated_at,revision,role)
    VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,1,?)`,ref,account,...values,t,t,section==='matchups'?input.role??'mid':null)]
  for(const [i,mid] of matchIds.entries())writes.push(stmt(env,'INSERT INTO article_matches VALUES(?,?,?,?)',ref,mid,account,i))
  for(const mid of media)writes.push(stmt(env,'INSERT INTO article_media VALUES(?,?)',ref,mid))
  await env.DB.batch(writes)
  return {id:ref,revision:revision+1,mediaIds:[...media],matchIds}
}
function buildData(input){
  fields(input,['account','champion','role','system','variant','version','source','name','skills','primary','secondary','shards','spellSets','starters','items','alternatives','vs','comp','note','revision'])
  const {account,champion,role,system,variant='standard',skills,primary,secondary,shards,spellSets,starters,items,alternatives=[]}=input
  key(account);key(system);key(variant)
  check(pool.includes(champion)&&typeof role==='string'&&Object.hasOwn(ROLE_NAMES,role),'英雄或分路无效。')
  check(Array.isArray(skills) && skills.length===3 && new Set(skills).size===3 &&
    skills.every(skill=>['Q','W','E'].includes(skill)), '加点优先级为 Q、W、E 的排列。')
  const refs=(list,kind,n,max=n)=>check(Array.isArray(list)&&list.length>=n&&list.length<=max&&list.every(v=>!!official(kind,v)),'请核对 '+kind+' 数量及 16.24.1 资料 ID。')
  refs(primary,'rune',4);refs(secondary,'rune',2);refs(shards,'rune',3)
  const tree=row=>official('rune',row).details?.符文系
  check(tree(primary[0])&&tree(secondary[0])&&tree(primary[0])!==tree(secondary[0])&&
    primary.every(v=>tree(v)===tree(primary[0]))&&secondary.every(v=>tree(v)===tree(secondary[0]))&&
    new Set([...primary,...secondary].map(String)).size===6&&shards.every(v=>official('rune',v).details?.类型==='属性碎片'),'请核对主副系和属性碎片。')
  refs(items,'item',6);refs(starters,'item',1,8)
  check(Array.isArray(spellSets)&&spellSets.length>=1&&spellSets.length<=10,'需要 1 至 10 套召唤师技能。')
  for(const s of spellSets){
    fields(s,['spells','condition']);refs(s.spells,'spell',2)
    check(String(s.spells[0])!==String(s.spells[1]));str(s.condition,'condition',512)
  }
  check(Array.isArray(alternatives)&&alternatives.length<=24)
  for(const pair of alternatives){
    check(Array.isArray(pair)&&pair.length===2&&!!official('item',pair[0]))
    str(pair[1],'condition',512)
  }
  const name=str(input.name,'name',80)
  return {account,champion,role,system,variant,name,systemName:name,skills,primary,secondary,shards,spellSets,spells:spellSets[0].spells,
    spellCondition:spellSets[0].condition,starters,items,featuredItem:items[0],alternatives,
    version:str(input.version,'version',48),note:str(input.note,'note',4000),source:input.source?str(input.source,'source',256):'个人研究',
    comp:input.comp?str(input.comp,'comp',512):'',vs:input.vs?str(input.vs,'vs',512):''}
}
const plan=row=>({id:row.id,...JSON.parse(row.data),revision:row.revision})
async function builds(env,method,bid,input){
  if(method==='GET'&&bid)return plan(exists(await first(env,'SELECT * FROM builds WHERE id=?',bid)))
  if(method==='GET'){
    const args=[key(input.account)],p=page(input)
    const where=['account=?']
    for(const k of ['champion','role','system','variant'])if(input[k]){where.push(k+'=?');args.push(key(input[k]))}
    const rows=await all(env,'SELECT * FROM builds WHERE '+where.join(' AND ')+' ORDER BY champion,role,system,variant LIMIT 41 OFFSET ?',...args,(p-1)*40)
    return {page:p,hasMore:rows.length>40,builds:rows.slice(0,40).map(plan)}
  }
  if(method==='DELETE'&&bid){
    changed(await run(env,'DELETE FROM builds WHERE id=? AND revision=?',bid,int(input.revision,'revision',1)))
    return {deleted:true,id:bid}
  }
  if(method!==(bid?'PUT':'POST'))fail(405,'method','请按接口规范提交。')
  const data=buildData(input)
  const {account,champion,role,system,variant}=data
  const rev=bid?int(input.revision,'revision',1):0,ref=bid||id()
  const args=[champion,role,system,variant,JSON.stringify(data)]
  if(bid)changed(await run(env,'UPDATE builds SET champion=?,role=?,system=?,variant=?,data=?,revision=revision+1 WHERE id=? AND account=? AND revision=?',...args,ref,account,rev))
  else await run(env,'INSERT INTO builds VALUES(?,?,?,?,?,?,?,1)',ref,account,...args)
  return {id:ref,revision:rev+1}
}
export async function libraryRoute(env,method,path,input){
  const route=path.match(/^\/api\/(heroes|catalog|builds|articles)(?:\/([\w-]+))?$/)
  if(!route)fail(404,'not_found','没有此接口。')
  const [,table,ref]=route
  if(table==='articles')return articles(env,method,ref,input)
  if(table==='builds')return builds(env,method,ref,input)
  if(method!=='GET')fail(405,'method','官方资料只读。')
  if(table==='heroes'){
    const view=k=>({id:k,...heroes[k],icon:icon('champion',k),version,source})
    if(!ref)return {heroes:pool.map(view)}
    // Keep previous study links readable when the active pool changes.
    check(Object.hasOwn(heroes,ref),'英雄不在研究范围内。')
    return view(ref)
  }
  const kind=ref??input.kind
  check(Object.hasOwn(catalog,kind),'未知资料类型。')
  const p=page(input),q=String(input.q??'').toLowerCase()
  const rows=catalog[kind].filter(r=>[r.id,r.key,r.name,r.champion].some(k=>k!=null&&String(k).toLowerCase().includes(q)))
  return {version,source,page:p,total:rows.length,entries:rows.slice((p-1)*20,p*20).map(r=>({...r,icon:icon(kind,r.id)}))}
}
