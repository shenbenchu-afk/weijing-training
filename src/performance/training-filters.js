import {positions} from './service.js';
import {el,choice} from './elements.js';

const ranges=[['10','最近 10 场'],['20','最近 20 场'],['100','最近 100 场'],['season','当前赛季'],['all','全部历史']];
const byName=new Intl.Collator('zh-CN');
export function filterFields(state,options,onInput) {
  const controls=el('div','pf-filters');
  const mutate=(key,value)=>{state[key]=value;onInput();};
  const hero=choice('英雄范围',[['all','全部英雄'],['pool','个人英雄池']],state.hero,id=>mutate('hero',id));
  const select=hero.querySelector('select'),specific=el('optgroup');
  specific.label='指定英雄';
  for(const {id,name} of [...options].sort((a,b)=>byName.compare(a.name,b.name))) {
    const option=el('option','',name);option.value=id;specific.append(option);
  }
  select.append(specific);select.value=state.hero;
  controls.append(choice('统计范围',ranges,state.range,v=>mutate('range',v)),hero,
    choice('游戏位置',[['all','全部位置'],...positions.map(x=>[x,x])],state.position,v=>mutate('position',v)));
  return controls;
}
