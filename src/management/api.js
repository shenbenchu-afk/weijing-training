// Same-origin, cookie-authenticated transport. This module deliberately
// keeps neither a stored role nor a cached credential.
import {validatePlan} from '../performance/cycle.js';

export class ManagementError extends Error {
  constructor(status,message){super(message);this.status=status;}
}
export const can=(session,permission)=>session?.role==='admin'&&Array.isArray(session.permissions)&&session.permissions.includes(permission);
export const guest=Object.freeze({role:'guest',permissions:[]});

export function managementClient({onExpired=()=>{},transport=fetch}={}) {
  async function request(path,method='GET',data){
    let response,body;
    try{
      response=await transport('/api/'+path,{
        method,credentials:'same-origin',cache:'no-store',redirect:'error',
        headers:{Accept:'application/json',...(method!=='GET'?{'Content-Type':'application/json','X-WJ-Request':'1'}:{})},
        body:data===undefined?undefined:JSON.stringify(data),
        signal:AbortSignal.timeout(path==='admin/exports'?120000:12000)
      });
      if(response.status===204)return;
      if(response.headers.get('Content-Type')?.includes('application/json'))body=await response.json();
    }catch(error){
      throw new ManagementError(0,error.name==='TimeoutError'?'服务响应超时，请稍后重试。':'连接失败，请检查本机服务是否正在运行。');
    }
    if(!response.ok){
      if((path.startsWith('admin/')||method==='PUT'||path==='training-cycle/next'||method==='DELETE')&&[401,403].includes(response.status))onExpired();
      throw new ManagementError(response.status,body?.message||'服务暂时不可用，请稍后重试。');
    }
    if(!body||typeof body!=='object')throw new ManagementError(502,'服务返回的数据不完整，请重新读取。');
    return body;
  }
  function sessionInfo(value){
    if(value.role==='admin'&&Array.isArray(value.permissions)&&Date.parse(value.expiresAt)>Date.now()){
      return {role:'admin',username:value.username,permissions:value.permissions,expiresAt:value.expiresAt};
    }
    return {...guest,setupRequired:value.setupRequired===true};
  }
  function cycle(result){
    const plan=validatePlan(result);
    if(!Array.isArray(result.slots))return plan;
    return {...plan,slots:result.slots,filled:result.filled,reviewed:result.reviewed};
  }
  return {
    async session(){
      try{return sessionInfo(await request('session'));}
      catch(error){return {...guest,offline:true};}
    },
    async login(credentials,setup){
      const result=sessionInfo(await request(setup?'session/setup':'session','POST',credentials));
      if(result.role!=='admin')throw new ManagementError(403,'此账号没有管理员权限。');
      return result;
    },
    logout:()=>request('session','DELETE'),
    readCycle:async account=>cycle(await request('training-cycle?account='+encodeURIComponent(account))),
    saveCycle:async (account,plan)=>cycle(await request('training-cycle','PUT',{account,...validatePlan(plan)})),
    nextCycle:async (account,revision)=>cycle(await request('training-cycle/next','POST',{account,revision})),
    async helper(){
      const path='/api/admin/helper';
      const response=await transport(path,{method:'HEAD',credentials:'same-origin',cache:'no-store',redirect:'error'});
      if(!response.ok){
        if([401,403].includes(response.status))onExpired();
        throw new ManagementError(response.status,'助手暂时无法下载，请检查管理员登录状态与发布版本。');
      }
      const a=document.createElement('a');a.href=path;a.download='WJSync.exe';
      document.body.append(a);a.click();a.remove();
      return a.download;
    },
    async download(kind){
      if(kind!=='source' && typeof window.showSaveFilePicker==='function'){
        const file=await window.showSaveFilePicker({suggestedName:'未境之事-'+kind+'-'+new Date().toISOString().slice(0,10)+'.zip',
          types:[{description:'ZIP 备份',accept:{'application/zip':['.zip']}}]});
        const {downloadArchive}=await import('../gateway/archive-browser.mjs');
        await downloadArchive(kind,await file.createWritable(),async(url,init)=>{
          const response=await transport(url,init);
          if([401,403].includes(response.status))onExpired();
          return response;
        });
        return {saved:true,filename:file.name};
      }
      const body=await request('admin/exports','POST',{kind});
      const target=new URL(body.url,location.origin);
      if(target.origin!==location.origin||!target.pathname.startsWith('/api/admin/exports/')||!body.filename?.endsWith('.zip')){
        throw new ManagementError(502,'下载地址无效，请重新生成。');
      }
      // Let the browser stream large ZIPs to disk without buffering them here.
      const link=document.createElement('a');
      link.href=target.href;link.download=body.filename;link.referrerPolicy='no-referrer';
      document.body.append(link);link.click();link.remove();
      return {saved:false,filename:body.filename};
    },
    saveStatistics:data=>request('stats/preferences','PUT',data),
    async mcp(){
      const {endpoint,keys}=await request('admin/mcp');
      if(!Array.isArray(keys)||typeof endpoint!=='string')throw new ManagementError(502,'无法读取授权列表。');
      return {endpoint,keys:keys.map(({id,name,scope,createdAt,suffix})=>({id,name,scope,createdAt,suffix}))};
    },
    createKey:(name,scope)=>request('admin/mcp/keys','POST',{name,scope}),
    revokeKey:id=>request('admin/mcp/keys/'+encodeURIComponent(id),'DELETE')
  };
}
