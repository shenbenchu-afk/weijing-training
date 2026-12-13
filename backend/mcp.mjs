import {json,asError,readJSON,check,plain} from './common.mjs'
import {ROLE_NAMES} from '../src/shared/definitions.mjs'

const s={type:'string'},n={type:'integer'},bool={type:'boolean'}
const text=description=>({...s,description})
const list=items=>({type:'array',items})
const choice=(...values)=>({...s,enum:values})
const obj=(properties,required=[])=>({type:'object',properties,required,additionalProperties:false})
const account=text('稳定档案 ID，取自 list_accounts 的 accounts[].id')
const id=text('记录 UUID，取自对应列表')
const revision={...n,minimum:0,description:'上次读取的 revision，若冲突请刷新，不要强行覆盖'}
const page={...n,minimum:1,description:'从 1 开始'}
const region=text('国服平台代码，如 HN1'),season=text('赛季名称'),champion=text('英文英雄 ID，如 Sylas')
const role=choice('上路','打野','中路','下路','辅助')
const hero=text('英文英雄 ID、pool 或 all'),position=choice('all',...role.enum),range=choice('10','20','100','season','all')
const historyStart={...n,minimum:1,maximum:100},historyEnd=historyStart
const filter={range,hero,position,historyStart,historyEnd}
const kind=choice('stats','rank')
const fields={account,season,page}
const patch={role,season,win:bool,kills:n,deaths:n,assists:n,damage:n,cs:n,gold:n,teamDamage:n,
  patch:text('实际客户端版本'),autofill:bool,selfTeam:choice('blue','red'),
  participants:list({type:'object',description:'每人含 champion、team、isSelf，须有唯一本人席位。可附 KDA、装备和 rankAtMatch。'}),
  rankSettlement:obj({deltaLP:n,source:text('仅实际单局结算，不能填写快照差值'),kind:choice('regular','special'),rank:s,division:s,lp:n},['deltaLP','source'])}
const matchIds=list(s)
const lane=choice(...Object.keys(ROLE_NAMES))
const article={account,section:choice('reviews','insights','heroes','matchups'),title:s,summary:s,
  body:text('Markdown 或纯文本。图片用上传返回的 /api/media/{id}，禁用任意 HTML。'),
  format:choice('text','markdown'),matchIds,mediaIds:list(s),champion,opponent:s,
  role:{...lane,description:'仅 matchups 使用。填写己方分路 top 上路，jungle 打野，mid 中路，bot 下路，support 辅助。'},source:s,version:s}
const build={account,champion,role:lane,system:text('配置短 ID'),variant:text('默认 standard'),
  name:s,version:s,skills:list(choice('Q','W','E')),primary:list(n),secondary:list(n),shards:list(n),
  spellSets:list(obj({spells:list(s),condition:s},['spells','condition'])),starters:list(n),items:list(n),
  alternatives:list({type:'array',description:'[装备数字 ID, 适用条件]',items:{anyOf:[n,s]}}),vs:s,comp:s,note:s,source:s}
const metricMap=obj(Object.fromEntries(['kda','dpm','cspm','gpm','share','conversion','survival','ka'].map(k=>[k,{type:['number','null']}])) )
const bench={region,season,version:s,rank:choice('铂金','翡翠','钻石','超凡大师','傲世宗师','最强王者'),date:text('YYYY-MM-DD 采样日期'),
  source:text('公开可核对的 HTTPS 来源'),scope:text('采样口径和适用范围'),hero,position,range,values:metricMap,counts:metricMap,sampleCount:n,kind:choice('strict','external-reference'),queueId:{type:['integer','null'],enum:[420,null]},aggregation:choice('per-game-mean','source-aggregate'),queueScope:s,rankMethod:s,metricMethods:obj(Object.fromEntries(['kda','dpm','cspm','gpm','share','conversion','survival','ka'].map(k=>[k,{type:['string','null']}])))}
const registry=new Map()
function tool(name,description,method,route,properties={},required=[]){
  registry.set(name,{name,description,inputSchema:obj(properties,required),
    annotations:{readOnlyHint:method==='GET',destructiveHint:['DELETE','PUT','PATCH'].includes(method),openWorldHint:false},method,route})
}
const get=(name,description,route,props,required)=>tool(name,description,'GET',route,props,required)
get('list_accounts','列出已同步的账号、大区、赛季和版本。','accounts')
get('list_matches','按开局时间倒序每页 8 场，from/to 为带时区 ISO 时间，含两端。返回总数及复盘状态。','matches',
  {...fields,champion,role,region,gameId:s,status:choice('全部','已复盘','待复盘'),from:s,to:s},['account'])
get('get_match','单局表现、阵容和复盘 ID。raw=true 额外读取脱敏采集数据。','matches/:id',{id,raw:bool},['id'])
get('list_snapshots','段位观测，每页 100 条。不得用观测差值代替结算。','snapshots',fields,['account'])
tool('correct_match','按修订号核对后修改实际表现，身份与时间不可改。','PATCH','matches/:id',{id,revision,...patch},['id','revision'])
tool('delete_match','删除无训练、文章引用的对局。','DELETE','matches/:id',{id,revision},['id','revision'])
tool('delete_snapshot','删除确认错误的观测记录。','DELETE','snapshots/:id',{id},['id'])
get('get_training_cycle','获取当前轮、位置、已复盘数及修订号。','training-cycle',{account},['account'])
get('list_training_cycles','按页读取历史训练安排。','training-cycle/history',{account,page},['account'])
tool('save_training_cycle','自选、排序或替换三场。空位传 null，三场须不同。','PUT','training-cycle',
  {account,revision,round:{...n,minimum:1,maximum:999999},matchIds:{...list({type:['string','null']}),minItems:3,maxItems:3}},
  ['account','revision','round','matchIds'])
tool('next_training_cycle','经用户明确要求后归档当前轮，开始空白新轮。','POST','training-cycle/next',{account,revision},['account','revision'])
get('get_stats','八维均值、有效数、尺度及趋势。先筛英雄与位置，历史区间最近第 1 至 100 场，闭区间。趋势每页 100 场。','stats',{...fields,...filter},['account'])
get('get_rank','账号真实积分、逐场结算与隐藏分估计证据。每页 100 场。','rank',fields,['account'])
get('get_preferences','读取账号的当前窗口及独立历史窗口。','stats/preferences',{account},['account'])
tool('set_preferences','只改所传筛选字段，历史终点须配合起点传入。','PUT','stats/preferences',{account,...filter},['account'])
get('list_heroes','读取英雄池与技能资料。','heroes')
get('search_catalog','查询 Data Dragon 16.24.1 英雄、技能、装备、符文或召唤师技能，20 条一页。','catalog',{kind:choice('champion','skill','item','rune','spell'),q:s,page},['kind'])
get('list_articles','文章与攻略，每页 20 篇。reviews 对局复盘、insights 游戏理解、heroes 英雄理解、matchups 对线博弈。','articles',
  {account,section:article.section,champion,opponent:s,role:article.role,matchId:s,q:s,page},['account'])
get('list_builds','每页 40 套完整出装与符文，可按分路和配置过滤。','builds',{account,champion,role:build.role,system:s,variant:s,page},['account'])
get('list_analyses','查看保存的分析结论和当时证据，每页 20 条。','analyses',{...fields,kind},['account'])
get('list_benchmarks','查询有来源的段位参考，每页 20 条。','benchmarks',{region,rank:bench.rank,page})
for(const [name,table,label,props,required] of [
  ['article','articles','文章。复盘需 matchIds，英雄文章需 champion，对位还需 opponent 和己方分路 role',article,['account','section','title','body']],
  ['build','builds','整套配置。依次给出 4 主、2 副、3 碎片，多套技能，QWE 优先级及有序六件装备',build,['account','champion','role','system','version','name','skills','primary','secondary','shards','spellSets','starters','items','note']],
  ['analysis','analyses','分析。保存服务端实时计算的依据，仅允许后续编辑点评',{account,season,kind,comment:s,...filter},['account','kind']],
  ['benchmark','benchmarks','段位基准。支持 420 逐场均值及有来源的 external-reference 聚合参考',bench,['region','version','rank','date','source','scope','hero','position','values']]
]){
  get('get_'+name,'按 ID 读取'+label+'。',table+'/:id',{id},['id'])
  tool('create_'+name,'新增'+label+'。','POST',table,props,required)
  const analysis=name==='analysis'
  tool('update_'+name,'更新'+label+'。除点评外按完整记录提交，遗漏的关联会移除。','PUT',table+'/:id',
    {id,revision,...(analysis?{comment:s}:props)},['id','revision',...(analysis?['comment']:required)])
  tool('delete_'+name,'删除已核对 ID 及修订号的记录。','DELETE',table+'/:id',{id,revision},['id','revision'])
}
get('list_media','图片清单，每页 32 张。','media',{page})
get('get_media','读取实际 PNG 或 JPEG 图片。','media/:id',{id},['id'])
tool('upload_media','上传供文章使用的静态 PNG 或 JPEG，至多 4 MiB，返回相对 URL。','POST','media',{base64:text('原始 Base64，不含 data URL 前缀')},['base64'])
tool('delete_media','删除未被引用的图片。','DELETE','media/:id',{id},['id'])
const versions=['2025-11-25','2025-06-18','2025-03-26']
// Keep the accepted wire types aligned with the small JSON Schema subset
// above, including optional fields. HTTP queries may coerce strings, MCP
// sends typed JSON; e.g. null may otherwise clear a known match statistic.
function parameterError(schema,value,path='arguments'){
  if(schema.anyOf)return schema.anyOf.some(s=>!parameterError(s,value,path))?null:path+' 类型错误。'
  const types=Array.isArray(schema.type)?schema.type:[schema.type]
  const matches=type=>type==='null'?value===null:
    type==='array'?Array.isArray(value):
    type==='object'?plain(value):
    type==='integer'?Number.isSafeInteger(value):
    type==='number'?Number.isFinite(value):typeof value===type
  if(!types.some(matches))return path+' 应为 '+types.join(' / ')+'。'
  if(schema.enum&&!schema.enum.includes(value))return path+' 应为 '+schema.enum.join(' / ')+'。'
  if(typeof value==='number'&&(value<schema.minimum||value>schema.maximum))return path+' 超出允许范围。'
  if(schema.properties){
    for(const key of schema.required)if(!Object.hasOwn(value,key))return path+' 缺少 '+key+'。'
    for(const key of Object.keys(value)){
      if(!Object.hasOwn(schema.properties,key))return path+' 含未知字段。'
      const error=parameterError(schema.properties[key],value[key],path+'.'+key)
      if(error)return error
    }
  }
  if(schema.items){
    if(value.length<schema.minItems||value.length>schema.maxItems)return path+' 长度无效。'
    for(let i=0;i<value.length;i++){
      const error=parameterError(schema.items,value[i],path+'['+i+']')
      if(error)return error
    }
  }
  return null
}
export async function handleMcp(req,env,actor,business){
  if(req.method!=='POST')return new Response(null,{status:405,headers:{Allow:'POST'}})
  const version=req.headers.get('MCP-Protocol-Version')
  if(version&&!versions.includes(version))return json({message:'Unsupported MCP protocol version'},400)
  let id=null
  const error=(code,message,status=200)=>json({jsonrpc:'2.0',id,error:{code,message}},status)
  const success=result=>json({jsonrpc:'2.0',id,result})
  let msg
  try{msg=await readJSON(req,6*1024*1024)}catch(e){return error(e.code==='invalid_json'?-32700:-32600,e.message,e.status||400)}
  if(msg.jsonrpc!=='2.0'||typeof msg.method!=='string'||(msg.params!==undefined&&!plain(msg.params)))return error(-32600,'Invalid Request',400)
  if(msg.id===undefined)return new Response(null,{status:202})
  if(typeof msg.id!=='string'&&!Number.isSafeInteger(msg.id))return error(-32600,'Invalid ID',400)
  id=msg.id
  const {method,params={}}=msg
  if(method==='initialize')return success({protocolVersion:versions.includes(params?.protocolVersion)?params.protocolVersion:versions[0],
    serverInfo:{name:'weijing-training',version:'1.0.0'},capabilities:{tools:{listChanged:false}}})
  if(method==='ping')return success({})
  const allowed=t=>t&&(t.method==='GET'||actor.scope==='read_write')
  if(method==='tools/list'){
    if(actor.oauth)await env.DB.prepare("UPDATE oauth_status SET stage='tools',updated_at=? WHERE credential=? AND stage='token'")
      .bind(Date.now(),actor.id).run()
    return success({tools:[...registry.values()].filter(allowed).map(({method,route,...entry})=>entry)})
  }
  if(method!=='tools/call')return error(-32601,'Method not found')
  const t=registry.get(params.name),args=params.arguments===undefined?{}:params.arguments
  if(!allowed(t))return error(-32602,'无此工具或密钥无权调用。')
  const invalid=parameterError(t.inputSchema,args)
  if(invalid)return error(-32602,invalid)
  try{
    const {id:ref,...input}=args
    if(t.route.includes(':id'))check(typeof ref==='string'&&/^[\w-]+$/.test(ref),'id 无效。')
    if(t.name==='get_media')input.base64='1'
    const result=await business(env,t.method,'/api/'+t.route.replace(':id',ref),input,actor)
    if(t.name==='get_media')return success({content:[{type:'image',mimeType:result.mime,data:result.base64}]})
    return success({content:[{type:'text',text:JSON.stringify(result)}],structuredContent:result})
  }catch(err){
    const e=asError(err)
    return success({isError:true,content:[{type:'text',text:JSON.stringify({status:e.status,code:e.code,message:e.message})}]})
  }
}
