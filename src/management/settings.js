import {el,btn,icon,tell,link} from '../ui.js';
import {modal,field,textField,copyControl} from './modal.js';

function login(ctx,owner){
  const setup=ctx.session.setupRequired;
  const view=modal({title:setup?'设置管理员密码':'管理员登录',eyebrow:'未境之事',owner});
  const username=textField('username'),password=textField('password','password');
  username.autocomplete='username';username.maxLength=80;
  username.value='admin';username.readOnly=true;
  password.autocomplete=setup?'new-password':'current-password';password.maxLength=128;
  if(setup){
    password.minLength=12;
    view.body.append(el('p','manage-lead','请为本机管理员设置密码，至少 '+password.minLength+' 个字符。'));
  }
  view.body.append(field('管理员账号',username),field(setup?'新密码':'密码',password));
  const repeat=textField('confirm','password');
  if(setup){repeat.autocomplete='new-password';view.body.append(field('确认密码',repeat));}
  view.show(setup?'设置并登录':'登录',async dialog=>{
    if(setup&&password.value!==repeat.value){repeat.focus();throw new Error('两次密码不一致。');}
    try{
      await ctx.management.login({username:username.value.trim(),password:password.value},setup);
      dialog.close();ctx.changed('session');tell('已登录管理员。');
    }catch(error){
      if(error.status===409){dialog.close();ctx.changed('session');tell(error.message);return;}
      password.focus();password.select();throw error;
    }
  },username.value?password:username);
}
export function sessionControls(ctx){
  const isAdmin=ctx.session.role==='admin';
  const controls=el('div','session-controls');
  if(location.protocol==='http:'&&!['localhost','127.0.0.1','[::1]'].includes(location.hostname)){
    controls.append(el('span','session-label','局域网访客'));
    controls.title='管理操作请使用电脑本机地址或正式 HTTPS 网址。';
  }else if(ctx.session.offline){
    controls.append(el('span','session-label','管理服务未连接'),btn('quiet-action','重新连接',()=>ctx.changed('session'),'refresh'));
  }else if(isAdmin){
    const leave=btn('quiet-action','退出登录',async()=>{
      leave.disabled=true;
      try{await ctx.management.logout();ctx.changed('session');tell('已退出，当前为访客模式。');}
      catch(error){tell(error.message);leave.disabled=false;}
    },'exit');
    controls.append(el('span','session-label active',icon('region',16),'管理员 · '+ctx.session.username),leave);
  }else{
    controls.append(el('span','session-label','访客'),btn('quiet-action','管理员登录',e=>login(ctx,e.currentTarget),'profile'));
  }
  return controls;
}

const archives=[
  ['source','完整源码下载','网站源码、全部美术资源及独立 MCP Server。','code'],
  ['data','数据导出','全部档案、训练安排、战绩、段位快照、复盘、英雄研究及关联图片。','database'],
  ['full','完整备份','将网站源码、MCP Server、业务数据和全部关联资源合并为一个 ZIP。','archive']
];
const project='https://github.com/shenbenchu-afk/weijing-training';
function publicLink(cls,path,...nodes){
  const a=link(cls,project+path,...nodes);
  a.rel='noopener noreferrer';a.target='_blank';
  return a;
}
function publicDownloads(){
  const section=el('div','archive-section',el('div','pref-title',el('h2','','项目下载'),
    el('p','','这里提供最新发布版。安装后使用自己的数据库和授权密钥。')));
  for(const [file,title,detail,symbol] of [
    ['source.zip','完整网站源码','电脑端、手机端、后端、美术资源和部署说明。','code'],
    ['weijing-mcp.zip','独立 MCP Server','通过标准 MCP 客户端连接自建训练站。','link'],
    ['WJSync.exe','Windows 战绩同步助手','适用于 Windows 10 / 11 x64。使用前请核对文件校验值。','download']
  ]){
    const download=publicLink('quiet-action','/releases/latest/download/'+file,icon('download',17),'下载');
    download.setAttribute('aria-label','下载'+title);
    section.append(el('section','archive-choice',icon(symbol,25),el('div','',el('h3','',title),el('p','',detail)),download));
  }
  section.append(el('div','pref-actions downloads-links',
    publicLink('manage-text','','GitHub 源码',icon('external',15)),
    publicLink('manage-text','/releases/latest','版本记录',icon('external',15)),
    publicLink('manage-text','/releases/latest/download/SHA256SUMS.txt','SHA-256 校验值',icon('download',15))));
  return section;
}
export function backup(ctx){
  const section=el('div','archive-section',el('div','pref-title',el('h2','','数据备份')));
  if(!ctx.can('backup:download'))return publicDownloads();
  const status=el('p','admin-notice');
  status.setAttribute('role','status');
  const buttons=[];
  const choices=[...archives,['helper','Windows 战绩同步助手','下载独立 EXE，在助手设置中填写网站地址与同步密钥。','download']];
  for(const [kind,title,detail,symbol] of choices){
    const download=btn('quiet-action','下载',async()=>{
      buttons.forEach(b=>b.disabled=true);download.setAttribute('aria-busy','true');
      status.textContent='正在整理「'+title+'」…';
      try{
        const progress=bytes=>{status.textContent='正在整理「'+title+'」… 已接收 '+(bytes/1048576).toFixed(1)+' MB';};
        const result=kind==='helper'?{filename:await ctx.management.helper()}:await ctx.management.download(kind,progress);
        status.textContent=result.saved?'已保存 '+result.filename+'。':'已请求下载 '+result.filename+'，请在浏览器下载列表中查看。';
      }catch(error){status.textContent=error.name==='AbortError'?'已取消保存。':error.message;}
      finally{buttons.forEach(b=>b.disabled=false);download.removeAttribute('aria-busy');}
    },'download');
    download.dataset.archive=kind;download.setAttribute('aria-label',title);
    buttons.push(download);
    section.append(el('section','archive-choice',icon(symbol,25),el('div','',el('h3','',title),el('p','',detail)),download));
  }
  const help=el('details','restore-help',el('summary','','如何校验与恢复备份'),
    el('p','','在完整源码的 backend 目录打开终端，先检查数据导出或完整备份文件。'),
    el('code','','node restore.mjs verify "备份文件.zip"'),
    el('p','','恢复需要一个已初始化管理员的空站点，以及原站的备份签名密钥。请先核对目标地址，具体步骤见 backend/archive.md。'),
    el('code','','node restore.mjs restore "备份文件.zip" https://目标站点'));
  section.append(el('p','admin-hint','备份不包含管理员密码、登录会话或授权密钥。'),status,help,
    publicLink('manage-text','/releases/latest','公开下载与独立 MCP Server',icon('external',15)));
  return section;
}
const scopeName=scope=>scope==='sync'?'同步':scope==='read_write'?'读写':scope==='read'?'只读':'未知';
function copyLine(value,label,caption){
  const input=textField('','text');
  input.required=false;input.readOnly=true;input.value=value;input.spellcheck=false;
  input.setAttribute('aria-label',label);input.onclick=()=>input.select();
  return el('div','manage-copy',input,copyControl(input,caption));
}
function revealKey(key,secret,owner){
  const view=modal({title:'密钥已创建',eyebrow:key.name+' · '+scopeName(key.scope),owner});
  view.body.append(el('p','manage-lead','完整密钥只显示这一次。请复制并妥善保存，关闭后只能看到末六位。'),
    copyLine(secret,'新生成的授权密钥','复制密钥'));
  view.cancel.remove();
  view.show('完成',dialog=>dialog.close());
}
function newKey(ctx,owner,created){
  const view=modal({title:'创建授权密钥',owner});
  const name=textField('keyName');
  name.maxLength=48;name.placeholder='例如，复盘助手';name.autocomplete='off';
  const rights=el('fieldset','manage-scopes',el('legend','','授权范围'));
  for(const [value,title,detail] of [
    ['read','只读','可查阅战绩、原始采集数据、文章、媒体和分析'],
    ['read_write','读写','还可增删改业务数据、媒体和训练安排'],
    ['sync','同步','仅供 Windows 助手上传战绩和段位快照']
  ]){
    const radio=textField('scope','radio');radio.value=value;radio.checked=value==='read';
    rights.append(el('label','',radio,el('span','',el('strong','',title),el('small','',detail))));
  }
  view.body.append(field('密钥名称',name),rights);
  view.show('创建密钥',async dialog=>{
    if(!name.value.trim()){name.focus();throw new Error('请填写密钥名称。');}
    const result=await ctx.management.createKey(name.value.trim(),view.form.elements.scope.value);
    if(!dialog.open)return;
    if(!result.key||!result.secret)throw new Error('未收到完整密钥，请重新读取授权列表。');
    dialog.close();
    created(result.key);
    revealKey(result.key,result.secret,owner);
  },name);
}
function revoke(ctx,key,owner,removed){
  const view=modal({title:'撤销这枚密钥？',owner});
  view.body.append(el('strong','',key.name+' · '+scopeName(key.scope)+' · •••• '+key.suffix),
    el('p','manage-lead','撤销后，使用这枚密钥的客户端将无法再访问数据。'));
  view.submit.classList.add('manage-danger');
  view.show('确认撤销',async dialog=>{
    await ctx.management.revokeKey(key.id);
    dialog.close();removed();tell('密钥已撤销。');
  },view.cancel);
}
const oauthStages={
  pending:'已发出授权码，等待客户端换取令牌',
  expired:'授权码已过期，未完成令牌交换',
  unexpected_secret:'客户端应选择 none，并清空 OAuth 客户端密钥',
  invalid_client:'客户端 ID 或认证方式不匹配',
  mixed_auth:'客户端同时提交了两种认证方式',
  duplicate:'客户端重复提交了授权参数',
  invalid_scope:'授权范围应为 mcp',
  unsupported_grant_type:'客户端提交的授权类型不受支持',
  resource:'请求的 MCP 地址与授权地址不一致',
  redirect:'客户端回调地址与授权时不一致',
  verifier:'PKCE 验证失败，请从客户端重新发起关联',
  server_error:'服务端签发令牌失败',
  token:'已签发访问令牌，等待客户端读取工具',
  tools:'客户端已请求工具列表'
};
export function mcpSettings(ctx) {
  if(!ctx.can('mcp:manage'))return null;
  const panel=el('section','mcp-settings');
  let keys=[],active=true;
  ctx.onCleanup(()=>{active=false;});
  const list=el('div','mcp-keys');
  const count=el('span','mcp-count');
  function paint(){
    count.textContent=keys.length+' 枚';
    list.replaceChildren();
    if(!keys.length)list.append(el('p','admin-hint','尚未创建密钥。'));
    for(const key of keys){
      const remove=btn('manage-text','撤销',()=>revoke(ctx,key,remove,()=>{
        keys=keys.filter(row=>row.id!==key.id);paint();ctx.changed('keys');create.focus({preventScroll:true});
      }));
      remove.setAttribute('aria-label','撤销 '+key.name);
      const stamp=new Date(key.createdAt).toLocaleDateString('zh-CN',{year:'numeric',month:'2-digit',day:'2-digit'});
      const row=el('div','mcp-key',el('strong','',key.name),el('code','','•••• '+key.suffix),
        el('span','key-scope',scopeName(key.scope)),el('time','',stamp),remove);
      if(Object.hasOwn(oauthStages,key.oauthStage)){
        const when=new Date(key.oauthAt).toLocaleString('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit',second:'2-digit'});
        row.append(el('div','key-connection','OAuth · '+when+' · '+oauthStages[key.oauthStage]));
      }
      list.append(row);
    }
  }
  const create=btn('solid-action','创建密钥',()=>newKey(ctx,create,key=>{keys.unshift(key);paint();ctx.changed('keys');}),'plus');
  let latest=0;
  async function read(){
    const token=++latest;
    panel.replaceChildren(el('p','admin-hint','正在读取授权信息…'));
    try{
      const data=await ctx.management.mcp();
      if(!active||token!==latest)return;
      keys=data.keys;
      panel.replaceChildren(el('h3','','MCP 连接地址'),copyLine(data.endpoint,'MCP 连接地址','复制地址'),
        el('h3','','同步助手网站地址'),copyLine(location.origin,'同步助手网站地址','复制地址'),
        el('div','mcp-heading',el('h3','','授权密钥'),count,btn('manage-text','刷新状态',read,'refresh'),create),list);
      paint();
    }catch(error){
      if(active&&token===latest)panel.replaceChildren(el('p','admin-hint',error.message),btn('quiet-action','重新读取',read,'refresh'));
    }
  }
  ctx.onChange('keys',read);
  ctx.waitFor(read());return panel;
}
