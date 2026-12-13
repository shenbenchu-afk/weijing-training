export const paintings=[
  ['akali','阿卡丽','#ff365f'],['vayne','薇恩','#c380ff'],['ashe','艾希','#58cbff'],
  ['mordekaiser','莫德凯撒','#ff364c'],['jhin','烬','#fe5270'],['pyke','派克','#47e9dc'],
  ['katarina','卡特琳娜','#ff59bd'],['lucian','卢锡安','#ffb037'],['leona','蕾欧娜','#ffdb62'],
  ['zed','劫','#ff4356'],['yasuo','亚索','#ffaa53'],['yi','易','#ff9641']
];
export const prefKey='unfinished.project.wallpaper';
export const artURL=id=>'/public/assets/project/'+id+'.webp';

export function savedIndex(){
  try {
    const id=localStorage.getItem(prefKey);
    return id ? paintings.findIndex(item=>item[0]===id) : 0;
  }catch{return 0;}
}
export function sceneURL(section){
  const name={home:'overdrive',archive:'twilight',matches:'chapters',reviews:'harbor',settings:'district'}[section];
  if(section==='training')return artURL(paintings[Math.max(0,savedIndex())][0]);
  return name ? artURL(name) : '';
}
