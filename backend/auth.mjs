import {all,first,run,stmt,random,fail,check,id,now,str,json,digest,encode,hex,readJSON,safeTree} from './common.mjs'
const seconds=8*3600
const cookieName='__Host-wj'
const header=value=>cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+(value?seconds:0)
function equal(a,b){
  if(typeof a!=='string'||typeof b!=='string'||a.length!==b.length)return false
  let v=0
  for(let i=0;i<a.length;i++)v|=a.charCodeAt(i)^b.charCodeAt(i)
  return v===0
}
export async function authenticate(req,env){
  const bearer=req.headers.get('Authorization')
  if(bearer!==null){
    const access=bearer.match(/^Bearer (wa_[a-f0-9]{64})$/i)?.[1]
    if(access){
      const delegated=await (await import('./oauth.mjs')).oauthActor(req,env,access)
      if(!delegated)fail(401,'invalid_token','OAuth 授权无效。')
      return delegated
    }
    const token=bearer.match(/^Bearer (wj_[a-f0-9]{64})$/i)?.[1]
    const actor=token&&await first(env,'SELECT id,scope FROM credentials WHERE hash=?',await digest(token))
    if(!actor)fail(401,'invalid_token','授权无效或已撤销。')
    return actor
  }
  const session=req.headers.get('Cookie')?.match(/(?:^|;\s*)__Host-wj=([a-f0-9]{64})(?:;|$)/)?.[1]
  if(session){
    const hash=await digest(session)
    const row=await first(env,'SELECT expires FROM sessions WHERE hash=? AND expires>?',hash,Date.now())
    if(row)return {scope:'admin',hash,expires:row.expires}
  }
  return {scope:'guest'}
}
export function allow(actor,...scopes){
  if(!scopes.includes(actor.scope))fail(actor.scope==='guest'?401:403,'forbidden','请使用具备相应权限的身份。')
}
const info=expires=>({role:'admin',username:'admin',local:false,permissions:['training:write','backup:download','mcp:manage'],expiresAt:new Date(expires).toISOString()})
const guest={role:'guest',local:false,permissions:[]}
// Workers WebCrypto caps PBKDF2 at 100,000 iterations per call. Pepper is separate from D1.
async function verifier(password,salt,iterations,pepper){
  if(!pepper||pepper.length<43)fail(503,'configuration','需先配置 PASSWORD_PEPPER。')
  const key=await crypto.subtle.importKey('raw',encode(password),'PBKDF2',false,['deriveBits'])
  const bits=await crypto.subtle.deriveBits({name:'PBKDF2',hash:'SHA-256',salt:encode(salt),iterations},key,256)
  const hmac=await crypto.subtle.importKey('raw',encode(pepper),{name:'HMAC',hash:'SHA-256'},false,['sign'])
  return hex(new Uint8Array(await crypto.subtle.sign('HMAC',hmac,bits)))
}
export async function sessionRoute(req,env,actor,path){
  // Never clear a browser cookie without invalidating that session in D1.
  // A supplied Bearer header takes precedence over the cookie in authenticate().
  allow(actor,'guest','admin')
  const setup=path==='/api/session/setup'
  if(!setup&&req.method==='GET')return json(actor.scope==='admin'?info(actor.expires):guest)
  if(!setup&&req.method==='DELETE'){
    if(actor.hash)await run(env,'DELETE FROM sessions WHERE hash=?',actor.hash)
    return json(guest,200,{'Set-Cookie':header('')})
  }
  if(req.method!=='POST')fail(405,'method','不支持该操作。')
  const {username,password}=await readJSON(req,2048)
  check(typeof password==='string'&&password.length<=128&&password.length>0,'密码长度无效。')
  const admin=await first(env,'SELECT * FROM admin')
  if(setup){
    if(admin)fail(409,'initialized','管理员已设置。')
    if(!(env.BOOTSTRAP_TOKEN?.length>=43&&equal(env.BOOTSTRAP_TOKEN,req.headers.get('X-Bootstrap-Token'))))
      fail(403,'bootstrap','需要部署时单独设置的初始化凭据。')
    check(username==='admin'&&password.trim().length>=12,'用户名为 admin，密码至少 12 位。')
  }else if(!admin)fail(409,'not_initialized','请先在部署环境初始化管理员。')
  const t=Date.now()
  const bucket=await digest((req.headers.get('CF-Connecting-IP')||'local')+':'+Math.floor(t/60000))
  const [,attempts]=await env.DB.batch([
    stmt(env,'DELETE FROM attempts WHERE expires<=?',t),
    stmt(env,'INSERT INTO attempts VALUES(?,1,?) ON CONFLICT(bucket) DO UPDATE SET count=count+1 RETURNING count',bucket,t+120000)
  ])
  if(attempts.results[0].count>8)fail(429,'login_limited','登录尝试过多，请一分钟后重试。')
  const {salt,iterations}=admin||{salt:random(),iterations:100000}
  const hash=await verifier(password,salt,iterations,env.PASSWORD_PEPPER)
  if(admin&&(!equal(hash,admin.verifier)||username!==admin.username))fail(401,'login_failed','用户名或密码错误。')
  const sid=random(),expires=t+seconds*1000
  const actions=[
    stmt(env,'DELETE FROM attempts WHERE bucket=?',bucket),
    stmt(env,'DELETE FROM sessions WHERE expires<=? OR hash=?',t,actor.hash??''),
    stmt(env,'INSERT INTO sessions VALUES(?,?)',await digest(sid),expires)
  ]
  if(setup)actions.unshift(stmt(env,'INSERT INTO admin VALUES(1,?,?,?,?)',username,salt,hash,iterations))
  await env.DB.batch(actions)
  return json(info(expires),200,{'Set-Cookie':header(sid)})
}
export async function credentialsRoute(req,env,path){
  const base='/api/admin/mcp'
  if(req.method==='GET'&&path===base){
    const keys=await all(env,`SELECT c.id,c.name,c.scope,c.suffix,c.created_at AS createdAt,
      CASE WHEN s.stage='pending' AND s.code_expires<=? THEN 'expired' ELSE s.stage END AS oauthStage,
      s.updated_at AS oauthAt FROM credentials c LEFT JOIN oauth_status s ON s.credential=c.id
      ORDER BY c.created_at DESC`,Date.now())
    return json({endpoint:env.MCP_ENDPOINT||new URL(req.url).origin+'/mcp',keys})
  }
  if(req.method==='POST'&&path===base+'/keys'){
    const {name,scope}=await readJSON(req,1024)
    check(['read','read_write','sync'].includes(scope),'scope 无效。')
    const label=str(name,'name',48)
    safeTree(label)
    const secret='wj_'+random(),key={id:id(),name:label,scope,suffix:secret.slice(-6),createdAt:now()}
    await run(env,'INSERT INTO credentials VALUES(?,?,?,?,?,?)',key.id,key.name,scope,key.suffix,key.createdAt,await digest(secret))
    return json({key,secret},201)
  }
  if(req.method==='DELETE'&&/^\/api\/admin\/mcp\/keys\/[\w-]+$/.test(path)){
    const keyId=path.split('/').pop()
    const [,removed]=await env.DB.batch([
      stmt(env,'DELETE FROM oauth_status WHERE credential=?',keyId),
      stmt(env,'DELETE FROM credentials WHERE id=?',keyId)
    ])
    if(!removed.meta.changes)fail(404,'not_found','密钥不存在。')
    return json(null,204)
  }
  fail(404,'not_found','密钥接口不存在。')
}
