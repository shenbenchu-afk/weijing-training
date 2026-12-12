import {el,btn,icon,tell} from '../ui.js';
import {field,modal,textField} from './modal.js';
import {MAX_ROUND,validatePlan,trainingCycle} from '../performance/cycle.js';
import {champions,matchState} from '../performance/service.js';
import {stamp,imageIcon} from '../performance/elements.js';
import {catalogIcon} from '../library/catalog.js';

const hero=match=>champions[match.champion]||match.champion||'英雄未知';
const portrait=match=>imageIcon(catalogIcon('champion',match.champion),hero(match),36,'pf-portrait');
function iconButton(symbol,title,handler){
  const action=btn('plan-icon','',handler,symbol);
  action.title=title;action.setAttribute('aria-label',title);
  return action;
}
function filter(label,choices,update){
  const select=el('select');
  select.setAttribute('aria-label',label);
  for(const [id,name] of choices){
    const option=el('option','',name);option.value=id;select.append(option);
  }
  select.onchange=()=>update(select.value);
  return select;
}
function nextRound(ctx,cycle,owner,saved,reload){
  const dialog=modal({title:'开始第 '+(cycle.round+1)+' 轮训练？',eyebrow:ctx.profile.gameName,owner});
  dialog.body.append(el('p','manage-lead','本轮已复盘 '+cycle.reviewed+' / 3 场。当前安排将归档，新一轮由你重新选场。历史战绩和复盘文章都会保留。'));
  dialog.show('开启下一轮',async node=>{
    try{
      const plan=await ctx.management.nextCycle(ctx.account,cycle.revision);
      node.close();saved(plan);tell('已开启第 '+plan.round+' 轮训练。');
    }catch(err){
      if(err.status!==409)throw err;
      node.close();await reload();tell(err.message);
    }
  },dialog.cancel);
}
function editCycle(ctx,{cycle,matches},owner,saved,reload){
  let observer;
  const dialog=modal({title:'编辑训练',eyebrow:(ctx.profile.regionLabel||ctx.profile.region)+' · '+ctx.profile.gameName,kind:'plan-editor',owner,
    cleanup:()=>observer?.disconnect()});
  const draft=validatePlan(cycle),ids=draft.matchIds;
  const byId=new Map(matches.map(m=>[m.id,m]));
  let index=Math.max(ids.indexOf(null),0),status='全部',champion='',page=1;
  const round=textField('round','number');
  round.value=cycle.round;round.min=1;round.max=MAX_ROUND;round.step=1;
  round.setAttribute('aria-label','训练轮次');
  const progress=el('span','plan-summary');
  const clear=btn('manage-text','清空选择',()=>{ids.fill(null);index=0;update();});
  const slots=el('ol','plan-slots');
  const hint=el('p','plan-hint');
  hint.setAttribute('role','status');
  const list=el('div','plan-list');
  const pages=el('nav','plan-page');pages.setAttribute('aria-label','选场分页');
  const statusSelect=filter('筛选复盘进度',[['全部','全部状态'],['待复盘','待复盘'],['已复盘','已复盘']],value=>{status=value;page=1;paintList();});
  const heroes=Object.entries(champions).sort((a,b)=>a[1].localeCompare(b[1],'zh-CN'));
  const heroSelect=filter('筛选英雄',[['','全部英雄'],...heroes],value=>{champion=value;page=1;paintList();});
  function move(i,j){
    if(j<0||j>=ids.length)return;
    [ids[i],ids[j]]=[ids[j],ids[i]];
    index=j;update();slots.children[j].querySelector('.plan-pick').focus({preventScroll:true});
  }
  function paintSlots(){
    const current=trainingCycle(matches,draft);
    progress.textContent='已选 '+current.filled+' / 3　已复盘 '+current.reviewed+' / 3';
    clear.disabled=!ids.some(Boolean);
    slots.replaceChildren();
    ids.forEach((id,i)=>{
      const match=byId.get(id),position='第 '+(i+1)+' 场';
      const tile=el('li','plan-slot');tile.dataset.active=String(index===i);
      const pick=btn('plan-pick','',()=>{index=i;update();slots.children[i].querySelector('.plan-pick').focus({preventScroll:true});});
      pick.setAttribute('aria-pressed',String(index===i));
      pick.setAttribute('aria-label',position+(match?'，'+hero(match)+'，点击替换':'，选择对局'));
      const caption=match?stamp(match.time,true)+'\n'+matchState(match):id?'请重新选择':'从下方选入';
      const face=match?portrait(match):el('span','plan-add',icon('plus'));
      if(match)pick.title=stamp(match.time)+' · '+(match.role||'位置未知')+' · '+matchState(match);
      pick.replaceChildren(face,el('span','',el('strong','',match?hero(match):id?'对局不可用':'待选对局'),el('small','',caption)));
      const bar=el('div','plan-slot-tools',el('span','',position));
      if(id){
        const prev=iconButton('back',position+' 前移',()=>move(i,i-1));prev.disabled=i===0;
        const next=iconButton('arrow',position+' 后移',()=>move(i,i+1));next.disabled=i===ids.length-1;
        const remove=iconButton('close','移除'+position,()=>{ids[i]=null;index=i;update();slots.children[i].querySelector('.plan-pick').focus();});
        bar.append(prev,next,remove);
      }
      tile.append(bar,pick);slots.append(tile);
    });
    hint.textContent=ids[index]?'下方选场将替换第 '+(index+1)+' 场':'请选择第 '+(index+1)+' 场对局';
  }
  function selectGame(match){
    if(ids.includes(match.id))return;
    ids[index]=match.id;
    const next=ids.indexOf(null);
    if(next>=0)index=next;
    update(true);
    slots.children[index].querySelector('.plan-pick').focus({preventScroll:true});
  }
  let sequence=0,previousKey='',previousResult;
  async function paintList(keep=false){
    const top=keep?list.scrollTop:0;
    const id=++sequence,key=JSON.stringify([page,status,champion]);
    let subset;
    try{
      subset=previousKey===key?previousResult:await ctx.api.history({page,status,champion});
    }catch(error){
      if(id===sequence&&!ctx.signal?.aborted)list.replaceChildren(el('p','plan-empty','读取失败。'),btn('manage-text','重新读取',()=>paintList()));
      return;
    }
    if(sequence!==id||ctx.signal?.aborted)return;
    previousKey=key;previousResult=subset;
    for(const m of subset.rows)if(!byId.has(m.id)){byId.set(m.id,m);matches.push(m);}
    page=subset.page;
    const fragment=document.createDocumentFragment();
    for(const match of subset.rows){
      const position=ids.indexOf(match.id);
      const item=btn('plan-option','',()=>selectGame(match));
      item.disabled=position>=0;item.dataset.match=match.id;
      const score=[match.kills,match.deaths,match.assists].map(n=>n??'—').join(' / ');
      item.replaceChildren(portrait(match),el('span','plan-who',el('strong','',hero(match)),el('small','',match.role||'位置未知')),
        el('time','',stamp(match.time)),el('span',match.win?'is-win':'is-loss',match.win===true?'胜利':match.win===false?'失败':'—'),
        el('span','plan-score',score),el('span','',matchState(match)),el('span','plan-assign',position>=0?'第 '+(position+1)+' 场':'选入',icon(position>=0?'check':'plus',15)));
      fragment.append(item);
    }
    if(!subset.rows.length)fragment.append(el('p','plan-empty',matches.length?'当前筛选下没有对局。':'暂无正式战绩，可先保存轮次。'));
    list.replaceChildren(fragment);list.scrollTop=top;
    const prev=iconButton('back','选场上一页',()=>{page--;paintList();});
    const next=iconButton('arrow','选场下一页',()=>{page++;paintList();});
    prev.disabled=page===1;next.disabled=page>=subset.pages;
    pages.replaceChildren(el('span','',subset.total+' 场'),prev,el('span','',page+' / '+Math.max(1,subset.pages)),next);
  }
  function update(keep=true){paintSlots();paintList(keep);}
  dialog.body.append(el('div','plan-top',field('训练轮次',round),progress,clear),slots,
    el('div','plan-tools',el('h3','','历史战绩'),hint,heroSelect,statusSelect),list);
  dialog.controls.prepend(pages);
  update(false);
  dialog.show('保存训练',async node=>{
    draft.round=round.valueAsNumber;
    const plan=validatePlan(draft,byId);
    try{
      const fresh=await ctx.management.saveCycle(ctx.account,plan);
      node.close();saved(fresh);tell('第 '+plan.round+' 轮训练已保存。');
    }catch(error){
      if(error.status!==409)throw error;
      node.close();await reload();tell(error.message);
    }
  },round);
  // Adapt the picker to the available height. The history behind it keeps
  // its own filter and eight-row pagination.
  observer=new ResizeObserver(([{contentRect}])=>{
    if(!dialog.node.open||contentRect.height<1)return;
    const rows=Math.min(8,Math.max(1,Math.floor(contentRect.height/48)));
    list.style.setProperty('--picker-row',Math.min(59,Math.floor(contentRect.height/rows))+'px');
  });
  observer.observe(list);
}
export function cycleTools(ctx,data,saved,reload){
  const edit=btn('cycle-edit','编辑训练',e=>editCycle(ctx,data,e.currentTarget,saved,reload),'edit');
  const next=btn('cycle-next','开启下一轮',e=>nextRound(ctx,data.cycle,e.currentTarget,saved,reload),'arrow');
  next.disabled=data.cycle.round>=MAX_ROUND||data.cycle.filled!==3;
  if(data.cycle.filled!==3)next.title='请先选满本轮三场对局';
  return el('div','cycle-tools',edit,next);
}
