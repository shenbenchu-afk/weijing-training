import {DatabaseSync} from 'node:sqlite'
import {readFileSync,readdirSync} from 'node:fs'
import {random,digest} from '../common.mjs'

export async function makeEnv(){
  const db=new DatabaseSync(':memory:')
  db.exec('PRAGMA foreign_keys=ON')
  const migrations=new URL('../migrations/',import.meta.url)
  for(const f of readdirSync(migrations).filter(f=>f.endsWith('.sql')).sort())db.exec(readFileSync(new URL(f,migrations),'utf8'))
  const DB={
    prepare(sql){
      function bound(args=[]){
        const s=db.prepare(sql)
        const execute=()=>{
          const results=s.all(...args).map(r=>({...r}))
          const meta={changes:db.prepare('SELECT changes() n').get().n}
          return {success:true,results,meta}
        }
        return {bind:(...a)=>bound(a),_exec:execute,async run(){return execute()},async all(){return execute()},
          async first(col){const v=s.get(...args);return !v?null:col?v[col]:{...v}},
          async raw(){s.setReturnArrays(true);return s.all(...args)}}
      }
      return bound()
    },
    async batch(list){
      db.exec('BEGIN')
      try{const result=list.map(q=>q._exec());db.exec('COMMIT');return result}
      catch(e){db.exec('ROLLBACK');throw e}
    },
    async exec(sql){db.exec(sql)}
  }
  const data=new Map()
  const BUCKET={
    async put(key,body,opts={}){
      if(opts.onlyIf?.etagDoesNotMatch==='*'&&data.has(key))return null
      const bytes=new Uint8Array(await new Response(body).arrayBuffer())
      const etag=await digest(bytes)
      data.set(key,{key,size:bytes.length,bytes,httpMetadata:opts.httpMetadata,customMetadata:opts.customMetadata,etag,httpEtag:'"'+etag+'"'})
      return this.head(key)
    },
    async head(key){if(!data.has(key))return null;const {bytes,...info}=data.get(key);return info},
    async get(key,options={}){
      if(!data.has(key))return null
      const info=await this.head(key)
      const {offset=0,length=info.size}=options.range??{}
      const bytes=data.get(key).bytes.slice(offset,offset+length)
      return {...info,body:new Response(bytes).body,arrayBuffer:async()=>bytes.buffer,text:async()=>new TextDecoder().decode(bytes),json:async()=>JSON.parse(new TextDecoder().decode(bytes))}
    },
    async delete(keys){for(const k of [keys].flat())data.delete(k)}
  }
  return {DB,BUCKET,RELEASE:'1'.repeat(40),BOOTSTRAP_TOKEN:random(),ARCHIVE_SECRET:random(),PASSWORD_PEPPER:random(),_db:db}
}
export const origin='https://test.example'
export async function client(env,headers={}){
  const worker=(await import('../worker.mjs')).default
  return (path,method='GET',body,extra={})=>worker.fetch(new Request(origin+path,{method,headers:{
    Origin:origin,'X-WJ-Request':'1','Content-Type':'application/json',...headers,...extra
  },body:body===undefined?undefined:body instanceof Uint8Array?body:JSON.stringify(body)}),env)
}
export const login={username:'admin',password:'test-only-example-45'}
export async function admin(env){
  const request=await client(env)
  const setup=!(await env.DB.prepare('SELECT id FROM admin').first())
  const res=await request('/api/session'+(setup?'/setup':''),'POST',login,setup?{'X-Bootstrap-Token':env.BOOTSTRAP_TOKEN}:{})
  if(!res.ok)throw new Error(await res.text())
  const cookie=res.headers.get('Set-Cookie').split(';')[0]
  return Object.assign(await client(env,{Cookie:cookie}),{cookie})
}
