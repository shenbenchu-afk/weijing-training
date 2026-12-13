import {group,svg} from './elements.js';
import {artImage} from '../art/scenes.js';

const path=(d,attrs={})=>svg('path',{d,...attrs});

// A stitched rosette and a pair of tailor's shears echo the actual costume.
function crest() {
  const mark=svg('svg',{class:'dt-crest',viewBox:'0 0 96 116',fill:'none','aria-hidden':'true'});
  mark.append(path('M7 0h82v87l-41 25L7 87Z',{fill:'#552942',stroke:'#dab891'}),
    path('M12 0v84l36 22 36-22V0',{stroke:'#a57978','stroke-dasharray':'2 3'}));
  const medallion=svg('g',{transform:'translate(48 54)'});
  for(let i=0;i<8;i++)medallion.append(path('M0-34C4-28 14-27 13-20C6-18 3-24 0-26C-4-22-9-21-13-20C-13-28-4-28 0-34Z',{transform:'rotate('+i*45+')',stroke:'#d7b79e','stroke-width':'.85'}));
  medallion.append(svg('circle',{r:23,fill:'#63324e',stroke:'#bd9282'}),path('M-10-14L8 9M10-15L-6 8M-11-15l7 14m15-15L4-1',{stroke:'#fff1d9','stroke-width':'1.7','stroke-linecap':'round'}));
  for(const [x,y] of [[-8,11],[10,12]])medallion.append(svg('ellipse',{cx:x,cy:y,rx:4,ry:5,stroke:'#efd5b3','stroke-width':'1.6'}));
  medallion.append(svg('circle',{r:1.9,fill:'#f4c4b6'}));mark.append(medallion);
  return mark;
}
export function decorateDreamTraining({cover,spread}){
  cover.querySelector('.dt-emblem').replaceWith(crest());
  const sizes='(max-width: 899.98px) 92px, clamp(224px,25.5vw,450px)';
  const bladeDancer=artImage('dream-profile',{alt:'',className:'dt-wing-portrait',sizes}),
    singer=artImage('dream-insights',{alt:'',className:'dt-margin-art',sizes});
  const cast=group('dt-stage-cast',bladeDancer,singer);
  cast.setAttribute('aria-hidden','true');spread.append(cast);
}
