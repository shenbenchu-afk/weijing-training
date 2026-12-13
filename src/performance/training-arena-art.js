import {artImage} from '../art/scenes.js';
import {arenaTrainingSizes} from '../art/delivery.js';
import {assignedFigure} from '../art/figure-assignments.js';

const ns='http://www.w3.org/2000/svg';
function mark(viewBox,paths){
  const svg=document.createElementNS(ns,'svg');
  svg.setAttribute('viewBox',viewBox);svg.setAttribute('focusable','false');svg.setAttribute('aria-hidden','true');
  for(const [d,attrs] of paths){
    const p=document.createElementNS(ns,'path');p.setAttribute('d',d);
    for(const [k,v] of Object.entries(attrs))p.setAttribute(k,v);
    svg.append(p);
  }
  return svg;
}
// The two athletes share a standing height and floor. The blue marks follow
// Deft's gauntlet, while the violet orbit follows Rookie's elevated camera.
const gauntlet=[
  ['M-36 298 120 186 47 204 242 94 164 172 248 146 36 270 104 214Z',{fill:'#57bdea',opacity:'.21'}],
  ['M-8 315 122 223 72 240 203 167M-10 326 68 278',{stroke:'#91daed',fill:'none','stroke-width':'1.3',opacity:'.74'}],
  ['M30 344 126 300 102 323 222 272 115 348Z',{fill:'#63e1ff',opacity:'.20'}]
];
const orbit=[
  ['M8 147C18 232 223 200 233 83M34 184C95 213 213 164 224 124',{fill:'none',stroke:'#b182ed','stroke-width':'1.4',opacity:'.55'}]
];
function player(key,cls,paths,viewBox,sizes){
  const f=document.createElement('div');f.className='at-player '+cls;
  const back=mark(viewBox,paths);back.classList.add('at-player-ink');
  const im=artImage(key,{className:'at-player-paint',sizes,priority:'auto'});
  // Preserve the proportions of each independent cutout at the shared
  // standing height, even before the browser decodes a responsive variant.
  if(im.width&&im.height)f.style.aspectRatio=im.width+' / '+im.height;
  f.append(back,im);return f;
}
export function decorateArenaTraining({root,cover,spread}){
  if(!root||!cover||!spread||spread.querySelector('.at-cast'))return;
  const emblem=cover.querySelector('.dt-emblem');
  if(emblem){
    emblem.setAttribute('aria-hidden','true');
    emblem.append(mark('0 0 78 78',[
      ['M8 18 30 6H69V48L46 70H8Z',{fill:'#1a3857',stroke:'#5e92a8','stroke-width':'1'}],
      ['M16 24 34 14H60V41L43 59H16Z',{fill:'none',stroke:'#6d829b','stroke-width':'1'}],
      ['M21 44 42 22h9L30 44Z M29 48l18-19h9L38 48Z',{fill:'#a6edfa'}],
      ['M16 63H33l-5 4H16Z',{fill:'#edc084'}]
    ]));
  }
  const end=cover.querySelector('.dt-cover-art');
  if(end){
    const tiers=mark('0 0 300 160',[
      ['M341 45C265 47 246 70 224 89C195 115 161 120 94 120M343 55C276 57 256 74 234 93C202 121 165 130 86 130M344 68C289 67 265 83 242 103C209 132 171 139 79 139',{stroke:'#d8bcff',fill:'none','stroke-width':'1.5'}],
      ['M341 31C253 34 232 62 209 78C179 101 146 107 89 105L77 111C144 115 182 111 216 86C240 67 260 41 341 38Z',{fill:'#b49de9'}],
      ['m160 107 4-12 4-2-4 12m27-21 5-11 3-2-4 11m33-29 6-8 4-2-5 9',{fill:'#dbc297'}]
    ]);
    tiers.classList.add('at-cover-tier');end.append(tiers);
  }
  const cast=document.createElement('div');cast.className='at-cast';cast.setAttribute('aria-hidden','true');
  const view={theme:'arena',route:'training'};
  cast.append(player(assignedFigure(view,'training-left').key,'at-deft',gauntlet,'0 0 240 384',arenaTrainingSizes),
    player(assignedFigure(view,'training-right').key,'at-rookie',orbit,'0 0 240 264','(max-width: 899.98px) 92px, clamp(220px, 29vw, 560px)'));
  spread.prepend(cast);
}
