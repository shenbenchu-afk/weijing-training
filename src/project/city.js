import {flight} from './shuttle.js';
import {el} from '../ui.js';
import {spot,streak,trace,interference,flare,width,height} from './light.js';
import {prepareScene,transmit} from './signal.js';

const ramps=[
  [903,365,969,351,1051,348,1132,359,1201,387,1244,423],
  [1351,446,1426,412,1510,401,1569,386,1577,372,1540,356,1461,348],
  [1593,621,1461,555,1406,503,1376,464,1391,443,1482,408,1551,396],
  [1160,466,1023,499,977,526,982,550,1035,577,1167,601,1303,612],
  [1532,399,1386,425,1274,435,1150,439,1098,443]
];
const lanes=[
  [355,462,755,401,1345,226,13,43,7.2,3.4,6.9,.82],
  [1283,555,1518,522,1744,463,27,82,8.3,2.5,4.6,.85],
  [1040,540,670,582,345,492,45,16,8.6,0,6,.76]
];
const runners=[
  [678,477,750,455,797,417],
  [897,486,995,456,1118,406],
  [1091,524,1152,515,1191,497]
];
const outlets=[[701,477],[1116,520],[943,479]];
const coral='#ff6c46', frost='#85edff';
function highway(g,t,hover) {
  const power=.6+.35*hover;
  for(let i=0;i<ramps.length;i++){
    const p=(t*(.26+i*.026)+i*.139)%1;
    trace(g,ramps[i],p,i%2?'#ffb97b':coral,power);
  }
  for(let i=0;i<5;i++) {
    const x=524+i*115;
    const p=(t*.44+i*.52)%1;
    spot(g,x+75*p,443,10,coral,Math.sin(p*Math.PI)*.39,2);
  }
  flare(g,1083,440,'#ffc395',.37+.31*Math.sin(t*1.86)**6+.17*hover);
  spot(g,1227,396,132,coral,.12+.055*Math.sin(1.7*t));
}
function port(g,t,hover,img) {
  flight(g,t,lanes);
  for(let i=0;i<runners.length;i++){
    trace(g,runners[i],(t*.65+i*.34)%2,frost,.47+.52*hover);
    const [x,y]=outlets[i];
    const power=.41+.08*Math.sin(5.3*t+i)+.22*hover;
    spot(g,x,y,20,frost,power,1.97);
    for(let j=0;j<6;j++){
      const p=(t*.95+j*.164+i*.72)%1;
      const dx=p*175+6*j;
      streak(g,x-dx,y+dx*.255+Math.sin(j*5)*9,-47,12,1.6,frost,power*(1-p)*.42);
      spot(g,x-30-dx,y+9+dx*.255+Math.sin(j*2)*14,14+24*p,frost,power*(1-p)*.19,1.94);
    }
  }
  const flash=Math.pow(.5+.5*Math.cos(t*3.34),8);
  flare(g,814,382,coral,.13+.67*flash);
  flare(g,1220,467,coral,.14+.54*flash);
  interference(g,img,t+3.71,1480,407,172,38,frost);
}

// Only the visible strip is redrawn. Off-screen headings spend no frames.
export function illuminate(ctx,heading) {
  const blue=ctx.section==='reviews';
  const plate=new Image();
  plate.src='/public/assets/project/'+(blue?'harbor':'chapters')+'.webp';
  if(!window.wjBoot?.active)ctx.waitFor(prepareScene(plate));
  const canvas=el('canvas','pj-city');canvas.setAttribute('aria-hidden','true');
  heading.prepend(canvas);
  const g=canvas.getContext('2d');
  if(!g)return;
  const page=document.documentElement;
  const events=new AbortController(),{signal}=events;
  let raf=0,previous=0,t=0,hover=0,inside=false,visible=false;
  let y=0,h=0;
  function layout(){
    const w=heading.clientWidth;
    if(!w)return;
    const scale=Math.min(1,1440/w)*w/width;
    const center=-parseFloat(getComputedStyle(heading).getPropertyValue('--cut-offset'))*.01;
    h=heading.clientHeight*width/w;
    y=height*center-h*.5;
    canvas.width=Math.round(width*scale);canvas.height=Math.round(h*scale);
    g.setTransform(scale,0,0,scale,0,-y*scale);
  }
  function frame(now){
    raf=requestAnimationFrame(frame);
    if(now-previous<1000/30-1)return;
    const dt=Math.min(.08,(now-previous)*.001);
    t+=dt;previous=now;
    hover+=((inside?1:0)-hover)*dt*5.4;
    g.clearRect(0,y-1,width,h+2);
    g.globalCompositeOperation='lighter';
    if(blue)port(g,t,hover,plate);
    else highway(g,t,hover);
  }
  function sync(){
    cancelAnimationFrame(raf);
    g.clearRect(0,y-1,width,h+2);
    if(!signal.aborted && !document.hidden && visible && page.dataset.motion==='full'){
      previous=performance.now();raf=requestAnimationFrame(frame);
    }
  }
  const observer=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  const resize=new ResizeObserver(layout);
  const motion=new MutationObserver(sync);
  motion.observe(page,{attributeFilter:['data-motion']});
  observer.observe(heading);resize.observe(heading);
  document.addEventListener('visibilitychange',sync,{signal});
  heading.addEventListener('pointerenter',()=>{inside=true;},{signal});
  heading.addEventListener('pointerleave',()=>{inside=false;},{signal});
  const stop=transmit(heading,plate,null,.75);
  ctx.onCleanup(()=>{
    events.abort();observer.disconnect();resize.disconnect();motion.disconnect();sync();stop?.();
  });
}
