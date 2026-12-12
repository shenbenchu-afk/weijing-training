import {listAccounts,createLibrary,historyPage,match,read} from './gateway/client.mjs';
const accountKey='weijing.account';
const regions={HN1:'艾欧尼亚',HN2:'祖安',HN3:'诺克萨斯',HN4:'班德尔城',HN5:'皮尔特沃夫',HN6:'战争学院',
  HN7:'巨神峰',HN8:'雷瑟守备',HN9:'裁决之地',HN10:'黑色玫瑰',HN11:'暗影岛',HN12:'钢铁烈阳',HN13:'水晶之痕',
  HN14:'均衡教派',HN15:'影流',HN16:'守望之海',HN17:'征服之海',HN18:'卡拉曼达',HN19:'皮城警备',
  WT1:'比尔吉沃特',WT2:'德玛西亚',WT3:'弗雷尔卓德',WT4:'无畏先锋',WT5:'恕瑞玛',WT6:'扭曲丛林',WT7:'巨龙之巢'};
let active='';
try{ active=localStorage.getItem(accountKey)||''; }catch{}
const noProfile={gameName:'尚未同步游戏档案',region:'',regionLabel:'国服',season:'—',version:''};
function selectProfile(id){
  active=id;
  try{localStorage.setItem(accountKey,id);}catch{}
}
export async function connect(ctx,refresh){
  const controller=new AbortController(),signal=controller.signal;
  ctx.onCleanup(()=>controller.abort());
  ctx.signal=signal;
  const entries=(await listAccounts(signal)).map(p=>({...p,gameName:p.displayName||'未命名档案',regionLabel:regions[p.region]||p.region}));
  const profile=entries.find(p=>p.id===active)||entries[0]||noProfile;
  if(profile.id&&active!==profile.id) selectProfile(profile.id);
  Object.assign(ctx,{
    account:profile.id||null,profile,accounts:entries,library:createLibrary(signal),
    selectAccount(id){if(entries.some(p=>p.id===id)) {selectProfile(id);refresh();}},
    refresh,api:{
      read:(path,params)=>read(path,params,signal),
      history:filters=>historyPage(profile.id,filters,signal),
      match:id=>match(profile.id,id,signal)
    }
  });
  const changed=event=>{
    if(event.key===accountKey&&event.newValue!==active){active=event.newValue||'';refresh();}
  };
  window.addEventListener('storage',changed);
  ctx.onCleanup(()=>window.removeEventListener('storage',changed));
}
