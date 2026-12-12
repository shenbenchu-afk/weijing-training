// GitHub Actions supplies a new, short-lived proof per job. Never trust a
// repository name, the caller's URL, or a public key supplied by the request.
const issuer='https://token.actions.githubusercontent.com'
const decode=s=>{
  if(!s||!/^[a-z0-9_-]+$/i.test(s))throw Error('Invalid token')
  return Uint8Array.from(atob(s.replaceAll('-','+').replaceAll('_','/')),c=>c.charCodeAt(0))
}
const json=s=>JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(decode(s)))
let ring
async function githubKey(kid){
  if(!ring||Date.now()>=ring.expires){
    // The pinned Workers runtime accepts manual redirects. Reject all 3xx
    // responses instead of following them to another signing-key endpoint.
    const response=await fetch(issuer+'/.well-known/jwks',{redirect:'manual',signal:AbortSignal.timeout(8000)})
    if(!response.ok)throw Error('Signing keys temporarily unavailable')
    const {keys}=await response.json()
    ring={expires:Date.now()+5*60*1000,keys}
  }
  return ring.keys.find(k=>k.kid===kid&&k.kty==='RSA'&&k.use==='sig'&&k.alg==='RS256')
}
export async function authorize(request,env,keyFor=githubKey){
  const auth=request.headers.get('authorization')||''
  if(!auth.startsWith('Bearer ')||auth.length>15000)throw Error('Missing identity')
  const parts=auth.slice(7).split('.')
  if(parts.length!==3)throw Error('Invalid proof')
  const [h,p,s]=parts
  const header=json(h)
  if(header.alg!=='RS256'||header.typ!=='JWT'||typeof header.kid!=='string'||header.crit)throw Error('Invalid proof')
  const audience=new URL(request.url).origin
  if(audience!==env.PUBLISH_ORIGIN)throw Error('Unexpected endpoint')
  const c=json(p)
  const now=Math.floor(Date.now()/1000)
  if(c.iss!==issuer||c.aud!==audience||!Number.isSafeInteger(c.exp)||!Number.isSafeInteger(c.iat)||
     !Number.isSafeInteger(c.nbf)||c.exp<=now||c.nbf>now+15||c.iat>now+15||c.iat<now-600||
     c.exp-c.iat>660||c.repository!==env.REPO||c.repository_id!==env.REPO_ID||
     c.repository_owner_id!==env.OWNER_ID||c.repository_visibility!==(env.REPO_VISIBILITY||'public')||
     c.workflow_ref!==env.REPO+'/.github/workflows/task-c.yml@refs/heads/main'||
     c.workflow_sha!==c.sha||c.ref!=='refs/heads/main'||c.environment!=='production'||
     c.runner_environment!=='github-hosted'||!['push','workflow_dispatch'].includes(c.event_name)||
     !/^[0-9a-f]{40}$/.test(c.sha)||!/^\d+$/.test(c.run_id)||!/^\d+$/.test(c.run_attempt)){
    throw Error('Unexpected workflow')
  }
  const jwk=await keyFor(header.kid)
  if(!jwk)throw Error('Missing public key')
  const key=await crypto.subtle.importKey('jwk',jwk,{name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'},false,['verify'])
  const valid=await crypto.subtle.verify('RSASSA-PKCS1-v1_5',key,decode(s),new TextEncoder().encode(h+'.'+p))
  if(!valid)throw Error('Bad signature')
  return {sha:c.sha,run:c.run_id+'.'+c.run_attempt}
}
