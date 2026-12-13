import {flight} from './shuttle.js';
import {el} from '../ui.js';

// The plates and the light maps share this space. Only optical effects and
// weather are redrawn. The illustration stays at the native CSS resolution.
export const width=1672, height=941;
const cyan='#76e0e9', rose='#ff615f', white='#fff9ee', gold='#ffac59';
const tau=2*Math.PI;
const lights=new Map();

export function spot(ctx,x,y,radius,color,opacity,stretch=1) {
  if(opacity<.008) return;
  let tile=lights.get(color);
  if(!tile) {
    tile=document.createElement('canvas');
    tile.width=tile.height=64;
    const brush=tile.getContext('2d');
    const g=brush.createRadialGradient(32,32,0,32,32,32);
    g.addColorStop(0,white);
    g.addColorStop(.13,color);
    g.addColorStop(.45,color+'44');
    g.addColorStop(1,color+'00');
    brush.fillStyle=g;
    brush.fillRect(0,0,64,64);
    lights.set(color,tile);
  }
  ctx.globalAlpha=Math.min(1,opacity);
  const rx=stretch*radius;
  ctx.drawImage(tile,x-rx,y-radius,rx*2,radius*2);
}

export function streak(g,x,y,dx,dy,size,color,alpha) {
  if(alpha<=.005)return;
  g.globalAlpha=Math.min(1,alpha);
  g.lineWidth=size;g.strokeStyle=color;
  g.beginPath();g.moveTo(x,y);g.lineTo(x+dx,y+dy);g.stroke();
}

// Tiny paired running lights. These follow a perspective route through the
// distance, their short, softer tails disappearing into the haze.
export function traffic(g,t,routes) {
  for(const [x,y,toX,toY,color,period,length=8] of routes) {
    const p=(t/period+period)%1;
    const dx=toX-x,dy=toY-y,dir=Math.sign(dx);
    const px=x+p*dx,py=y+p*dy;
    const power=Math.min(1,Math.sin(Math.PI*p)*2);
    const k=length/Math.hypot(dx,dy);
    streak(g,px,py,-dx*k*3,-dy*k*3,2.8,color,power*.17);
    streak(g,px,py,-dx*k,-dy*k,1.15,color,power*.85);
    spot(g,px,py,6,color,power*.83,1.9);
    spot(g,px-dir*length*1.45,py-dy*k,3,rose,power*.75);
  }
}

export function interference(g,img,t,x,y,w,h,color) {
  if(!img?.naturalWidth)return;
  const f=t%8.4;
  if(f>.25||(f>.085&&f<.18))return;
  const k=Math.floor(f*30);
  g.save();g.globalCompositeOperation='source-over';
  for(let i=0;i<6;i++) {
    const line=y+(37*i+k*11)%(h-8);
    const offset=Math.sin(k*1.8+i)*11;
    g.globalAlpha=.74;
    g.drawImage(img,x,line,w,3+i%4,x+offset,line,w,3+i%4);
    streak(g,x+offset,line,w*.55,0,1.25,color,.36);
  }
  g.restore();
}

// Several depths moving at different velocities. Nearby out-of-focus drops
// are faint. Each shower follows the wind with its own momentum.
export function weather(soft=false) {
  const drops=Array.from({length:soft?146:228},()=>({
    x:Math.random()*width,y:Math.random()*height,z:Math.random(),tilt:Math.random()*.04
  }));
  return (g,t,dt,wind,split=false)=>{
    const slope=.145+.035*Math.sin(t*.76)+wind*.14;
    for(const p of drops) {
      const z=p.z*p.z;
      const distance=(420+920*z)*dt;
      p.y=(p.y+distance)%height;
      p.x=(p.x+width-distance*(slope+p.tilt))%width;
      if(split && p.y < height-p.x*.562)continue;
      const len=7+35*z;
      streak(g,p.x,p.y,-(slope+p.tilt)*len,len,.55+z*.85,'#d8eeff',(.05+z*.17)*(soft?.7:1));
    }
  };
}

export function ripple(g,x,y,r,color,a) {
  if(a<.01)return;
  g.globalAlpha=a;
  g.lineWidth=.9;g.strokeStyle=color;
  g.beginPath();g.ellipse(x,y,r,r*.126,0,0,tau);g.stroke();
}
export function pavement(g,t,start,leftColor,rightColor,cursor=null) {
  for(let i=0;i<41;i++){
    const u=(t*(.91+i%4*.14)+i*.3263)%1;
    const z=(i*19%41)/41;
    const x=(i*293+107)%width,y=start+z*(height-start);
    const color=x<835?leftColor:rightColor;
    ripple(g,x,y,(7+z*34)*Math.sqrt(u),color,z*(1-u)*.39);
    if(u<.16)spot(g,x,y,3,color,(.16-u)*3.4,1.35);
  }
  if(cursor && cursor.y>start) {
    const u=t*1.15%1;
    ripple(g,cursor.x,cursor.y,7+60*Math.sqrt(u),white,(1-u)*.55);
    ripple(g,cursor.x,cursor.y,2+40*u,white,(1-u)*.35);
  }
}

// Drifting warm ash or tiny defocused airborne dust. Keeping the same particles
// across frames avoids flicker when a user rests on an entrance.
export function dust(g,t,color,wind,level=1,leftOnly=false) {
  for(let i=0;i<44;i++) {
    const d=(i*127%43)/43;
    const p=(i*.3571+t*(.03+.12*d))%1;
    const x=((i*419+24+p*(wind+1)*167)%width)+Math.sin(t*1.13+i)*22*d;
    const y=height*(1-p);
    if(leftOnly && y>height-x*.56)continue;
    const a=level*d*Math.sin(p*Math.PI)*(.47+.23*Math.sin(t*1.7+i));
    spot(g,x,y,i%6===0?8+10*d:1.1+3*d,color,i%6===0?a*.43:a);
    if(i%3===0)streak(g,x,y,-2*d,d*6,.9,white,a);
  }
}

// A compact, optically stretched highlight. No glow is attached to the UI.
export function flare(g,x,y,color,a) {
  spot(g,x,y,22,color,a*.5);
  spot(g,x,y,2.8,color,a*.53,21);
  spot(g,x,y,4,white,a);
}

const cityTraffic=[
  [401,405,548,421,gold,4.6],[597,274,789,249,'#ffd2ac',4.1],
  [1028,455,702,419,white,6.4],[1668,452,1443,472,rose,4.9],
  [775,358,614,375,cyan,5.8],[1452,490,1640,481,cyan,7.9,14]
];
const nightTraffic=[
  [1597,291,1225,359,cyan,8.8],[1340,349,1553,307,white,4.7],
  [1680,394,1280,465,rose,6.6],[987,392,1329,339,'#ffbf94',7.1],
  [290,624,650,587,rose,6.8],[128,588,365,558,'#ffae82',5.6]
];
const harborRoutes=[
  [1730,339,1304,349,697,220,104,22,11.6,2.73,8.2,.88],
  [680,437,968,419,1781,48,17,128,14.6,5.5,8.7,.84],
  [605,241,751,179,967,31,19,38,8.7,3.3,6.9,.74],
  [1667,511,1612,488,1526,456,16,35,6,0,4.7,.72]
];
const vaultRoutes=[
  [921,227,1260,51,1756,58,21,103,11.8,6.6,9.4,.89],
  [1711,386,1410,362,1125,248,79,26,13.6,2.8,10,.79],
  [375,388,455,347,697,308,21,9,8.6,2.1,6.7,.59]
];
const beacons=[[569,317],[608,235],[575,369],[847,530],[1610,329],[534,484],[377,391]];
const visor=[1042,149,1058,200,1119,157,1168,130];
const docking=[[1369,292],[1519,301]];
function harbor(g,img,t,cursor,lit) {
  traffic(g,t,cityTraffic);
  for(let i=0;i<beacons.length;i++) {
    const [x,y]=beacons[i];
    spot(g,x,y,9,rose,Math.max(0,Math.sin(t*3.2+i))**8*.84,1.3);
  }
  // Rows of the giant facade refresh in sequence. The visor reflects the
  // cursor as a thin moving highlight. The face itself stays in register.
  const breath=.5+.5*Math.cos(t*1.68);
  const boost=.44*lit;
  spot(g,1104,139,22,rose,.11+breath*.14+boost*.69);
  spot(g,1032,112,151,rose,.067*breath+boost*.24,.63);
  spot(g,1185,206,185,rose,.041+.061*breath+boost*.17,1.13);
  trace(g,visor,(t*.6)%2.32,rose,.6+.5*lit);
  if(lit>.02&&cursor) {
    const x=Math.min(1162,Math.max(1058,cursor.x));
    flare(g,x,201-.681*(x-1058),rose,lit*.63);
  }
  for(let i=0;i<16;i++){
    const p=(t*.17+i*.0613)%1;
    const x=981+271*p;
    const y=291-p*192;
    streak(g,x,y-42,0,17+i%5,.92,rose,(.09+.14*lit)*Math.sin(p*3.14));
  }
  // Low-flying shuttle engines and the streams of traffic crossing its wake.
  for(let i=0;i<2;i++){
    const [x,y]=docking[i];
    const power=.51+.31*Math.cos(t*4.5+i);
    spot(g,x,y,9,cyan,power,2.7);
    spot(g,x,y+5,30,cyan,.12*power);
  }
  spot(g,1414,251,14,rose,.19+.71*Math.max(0,Math.cos(t*3.2))**6);
  flare(g,874,352,gold,.15+.34*breath);
  for(let i=0;i<29;i++){
    const y=673+(i*127)%264;
    const x=1018+146*Math.sin(i*4.54)+37*Math.sin(i+t*.71);
    streak(g,x,y,10+Math.sin(i)*7,.4,1.5,rose,(.11+boost)*(.5+.5*Math.sin(i+4*t)));
  }
  spot(g,1015,811,113,rose,.04+.055*breath+boost*.2,1.73);
  interference(g,img,t+2.3,981,76,208,88,rose);
  interference(g,img,t+2.36,987,260,189,53,rose);
  flight(g,t,harborRoutes);
  pavement(g,t,666,'#a4d2d6','#ffac91',cursor);
}

function vault(g,img,t,side,cursor) {
  traffic(g,t,nightTraffic);
  flight(g,t,vaultRoutes);
  const a=.52+.45*Math.sin(2.47*t);
  const cool=.43-Math.min(0,side)*.5,warm=.43+Math.max(0,side)*.5;
  // Wet windows on the elevated train and the far orbit in the harbour.
  for(let i=0;i<6;i++){
    const p=(.17*t+i*.171)%1;
    const x=397+274*p,y=139+121*p*p+7*p;
    spot(g,x,y,8,gold,warm*Math.sin(Math.PI*p),1.45);
  }
  for(let i=0;i<3;i++){
    const p=(.14*t+i/3)%1;
    const x=1074+510*p,y=226-122*Math.sqrt(p);
    if(x>1164&&x<1207||x>1245&&x<1283||x>1354&&x<1403)continue;
    spot(g,x,y,12,cyan,cool*Math.sin(Math.PI*p),2.1);
    streak(g,x,y,-21,2.65/Math.sqrt(p+.01),1.2,cyan,cool*.45);
  }
  spot(g,334,114,106,rose,warm*(.12+.17*a));
  spot(g,230,445,34,gold,.19+warm*.2);
  spot(g,145,387,20,rose,.17+a*.21);
  spot(g,1313,230,180,cyan,.11*cool*(1.2-a));
  interference(g,img,t+1,304,76,60,124,rose);
  interference(g,img,t+4.2,1300,137,190,65,cyan);
  const p=t%3.2/3.2,y=height*p;
  if(p<.17 || p>.86)streak(g,839,y,0,-44,1.2,white,.65);
  spot(g,838,817,21,side>0?rose:cyan,.21+a*.2,4);
  pavement(g,t,619,'#ff948f','#86d8ed',cursor);
}

// Highlander. Lit seams stay anchored to the painted armor while thin cells
// break free in the slipstream. All coordinates are in the source plate.
const clashHalo={
  head:[606,290], drift:[-1,-.22],
  seams:[[579,248,54],[541,285,57],[449,269,43],[372,272,24],
         [663,248,36],[639,321,56],[552,338,60],[512,383,64],
         [646,393,54],[577,451,61],[516,484,46],[427,429,72],
         [337,467,66],[238,516,61],[153,566,45]],
  eject:[[553,243],[518,276],[465,269],[502,323],[483,386],
         [438,409],[355,437],[308,471],[267,504],[185,545],[408,480],[545,464]],
  streams:[
    [582,234,510,169,417,236,342,160,267,139,245,167],
    [576,232,524,164,441,206,395,168,318,127,243,120],
    [627,208,537,142,425,61],
    [706,270,780,334,868,444],
    [489,448,375,489,326,489,246,523,195,559,125,591]
  ]
};

const shards=Array.from({length:112},(_,i)=>({
  offset:Math.random(), speed:.54+Math.random()*.83,
  size:2.7+Math.random()**2*(i%9?9:21), scatter:Math.random()*2-1,
  phase:Math.random()*tau, source:i*7, stretch:.27+Math.random()*.54
}));
let cellAtlas;
function cells() {
  if(cellAtlas)return cellAtlas;
  const tile=document.createElement('canvas');
  tile.width=320;tile.height=80;
  const brush=tile.getContext('2d');
  for(let j=0;j<4;j++){
    brush.save();brush.translate(40+j*80,40);
    brush.beginPath();
    for(let i=0;i<6;i++)brush.lineTo(29*Math.cos(i*tau/6),29*Math.sin(i*tau/6));
    brush.closePath();
    brush.lineWidth=j%2?2.2:3.7;
    brush.strokeStyle=j%2?'#ffaf47':'#ffe293';
    brush.shadowColor='#ff7b07';brush.shadowBlur=6;
    brush.stroke();
    const grad=brush.createLinearGradient(-15,-22,15,22);
    grad.addColorStop(0,j===2?'#ffd475b3':'#ffba4128');
    grad.addColorStop(.64,'#ff8c1110');
    grad.addColorStop(1,j===3?'#ffc64172':'#ff860b41');
    brush.fillStyle=grad;brush.fill();
    brush.restore();
  }
  cellAtlas=tile;
  return tile;
}

export function trace(g,pts,p,color,gain) {
  if(p>=1 || p<0 || gain<.01)return;
  const length=pts.length-2;
  const progress=p*length, index=2*Math.floor(progress*.5), step=(progress-index)*.5;
  const x=pts[index]+(pts[index+2]-pts[index])*step;
  const y=pts[index+1]+(pts[index+3]-pts[index+1])*step;
  const light=Math.sin(Math.PI*p)*gain;
  let j=Math.max(0,index-2);
  g.beginPath();
  if(index>0){
    g.moveTo(pts[j]+(pts[j+2]-pts[j])*step,pts[j+1]+(pts[j+3]-pts[j+1])*step);
    g.lineTo(pts[index],pts[index+1]);
  }else g.moveTo(pts[0],pts[1]);
  g.lineTo(x,y);
  g.lineWidth=4;g.strokeStyle=color;g.globalAlpha=.28*light;g.stroke();
  g.lineWidth=1.15;g.strokeStyle=white;g.globalAlpha=.73*light;g.stroke();
  spot(g,x,y,15,color,.67*light,1.3);
}

export function highlander(g,plate,t,charge,impact) {
  const {head,drift,seams,eject,streams}=plate;
  const [dx,dy]=drift, hot='#ff9a24', amber='#ffcd59';
  const beat=Math.sin(2.4*t)**4;
  const burst=Math.exp(-((t+.13)%3.75)*3.3);
  const intensity=.65+.42*charge+.43*impact+.26*burst;
  const texture=cells();
  for(let i=0;i<seams.length;i++) {
    const [x,y,r]=seams[i];
    const wave=.5+.5*Math.cos(t*4.2-i*.69);
    spot(g,x,y,r*(1+.11*beat),hot,(.105+.14*wave)*intensity,1.16);
    spot(g,x,y,r*.38,amber,(.09+.21*wave)*intensity,1.5);
  }
  flare(g,head[0],head[1],amber,(.27+beat*.32)*intensity);
  for(let i=0;i<streams.length;i++){
    const speed=i<2?.9:1.59;
    const phase=(speed*t+(i===3?.36:i*.18))%1.6;
    trace(g,streams[i],phase,amber,intensity);
  }
  // Perspective: some large slow foil pieces, many fine, fast hexagonal
  // particles and tiny short-lived sparks. No per-frame geometry allocation.
  for(let i=0;i<shards.length;i++){
    const s=shards[i];
    const p=(t*s.speed+s.offset)%1;
    const [ox,oy]=eject[s.source%eject.length];
    const dist=(.19*p+.81*p*p)*(206+223*s.speed);
    const spin=t*(1.1+s.speed)+s.phase;
    const cross=s.scatter*(9+118*p)+Math.sin(spin)*17*p;
    const x=ox+dx*dist-dy*cross, y=oy+dy*dist+dx*cross;
    if(x<0||x>width||y<0||y>height)continue;
    const a=Math.sin(p*Math.PI)**.75*intensity;
    if(i%4!==0) {
      const r=s.size*(.58+.85*p);
      g.save();g.translate(x,y);
      g.rotate(dy/dx+.12*Math.sin(spin)+s.scatter*.15);
      const h=r*s.stretch*(.67+.52*Math.cos(spin));
      g.globalAlpha=Math.min(.93,a*(.55+.26*Math.sin(spin)));
      g.drawImage(texture,((i>>1)%4)*80,0,80,80,-1.7*r,-h,3.4*r,2*h);
      g.restore();
    }
    if(i%3!==1){
      const len=(5+16*p)*s.speed*(1+charge*.8);
      streak(g,x,y,dx*len,dy*len,.95,amber,a*.54);
      spot(g,x,y,2.1+s.size*.24,hot,a*.92);
    }
  }
}

const sparks=Array.from({length:62},(_,i)=>{
  const a=(i%2 ? Math.PI : 0)-.51+(Math.random()-.5)*(i%3 ? 1.02 : 3.5);
  const v=144+Math.random()**2*653;
  return {dx:Math.cos(a)*v,dy:Math.sin(a)*v,offset:Math.random(),life:.35+Math.random()*.67};
});

function duel(g,t,side,impact) {
  highlander(g,clashHalo,t,Math.max(0,side),impact);
  const beat=Math.exp(-(t%3.4)*6);
  const x=868,y=444;
  for(const sign of [-1,1]){
    const color=sign<0?gold:rose;
    const dx=sign<0?-868:804,dy=sign<0?497:-444;
    const k=(t*.39+(sign>0?.09:0))%1;
    const q=1-k, glow=Math.sin(Math.PI*k)*(.36+sign*side*.25);
    const ox=x+dx*q,oy=y+dy*q;
    streak(g,ox,oy,dx*.105,dy*.105,3.5,color,glow*.53);
    streak(g,ox,oy,dx*.076,dy*.076,1.1,white,glow);
    spot(g,ox,oy,18,color,glow,1.4);
  }
  for(const {dx,dy,offset,life} of sparks) {
    const age=(t*.75+offset*life)%life;
    const u=age*(1-.32*age);
    const sx=x+dx*u,sy=y+dy*u+203*age*age;
    const alpha=(1-age/life)**1.45*(.65+.4*beat);
    const len=.025+.027*impact;
    const color=sy>y-.56*(sx-x)?rose:gold;
    streak(g,sx,sy,-dx*len,-(dy+406*age)*len,1.45,color,alpha);
    if(offset<.33)spot(g,sx,sy,5,color,.8*alpha);
  }
  spot(g,x,y,96+93*impact,gold,.13+.17*beat+.28*impact,1.17);
  spot(g,x,y,47,rose,.25+.4*beat,2);
  spot(g,x,y,6+impact*3,white,.59+.36*impact,13+5*beat);
  spot(g,841,243,48,gold,.16+.13*Math.sin(5*t));
  spot(g,324,610,90,gold,.14+.058*Math.sin(t*3));
  spot(g,1611,244,10,rose,.22+.58*Math.max(0,Math.sin(t*2.1))**6);
}

export function attachAtmosphere(stage,scene,inVault,signal) {
  const canvas=el('canvas','pj-optics');canvas.setAttribute('aria-hidden','true');
  scene.append(canvas);
  const g=canvas.getContext('2d');
  if(!g || signal.aborted)return;
  const img=scene.querySelector('img'), root=document.documentElement;
  const shower=weather(false);
  let raf=0,time=0,last=0,side=0,wind=0,lit=0;
  let cursor=null,pending=null,flash=-10,opened=-1,strike=-10;

  function resize() {
    const w=Math.min(1366,Math.round(scene.clientWidth*devicePixelRatio));
    if(!w)return;
    canvas.width=w;canvas.height=Math.round(w*height/width);
    g.setTransform(w/width,0,0,canvas.height/height,0,0);
  }
  function move(e){pending=e;}
  function sample(){
    const rect=scene.getBoundingClientRect();
    const e=pending;pending=null;
    if(!rect.width||!rect.height)return;
    const x=(e.clientX-rect.left)*width/rect.width;
    const y=(e.clientY-rect.top)*height/rect.height;
    const zone=e.target.closest('.pj-zone');
    const half=!zone?0:zone.matches('.pj-matches,.pj-training')?1:-1;
    const overSign=x>945 && x<1284 && y<334 && y>25;
    if(cursor?.half && half!==cursor.half && time-strike>.65)strike=time;
    cursor={x,y,half,overSign};
  }
  function leave(){cursor=pending=null;}
  let keyboardSide=0;
  stage.addEventListener('focusin',event=>{
    const zone=event.target.closest('.pj-zone');
    keyboardSide=!zone?0:zone.matches('.pj-matches,.pj-training')?1:-1;
    if(keyboardSide && zone.matches(':focus-visible')) {
      leave();
      strike=time;
    }
  },{signal});
  stage.addEventListener('focusout',()=>{keyboardSide=0;},{signal});
  const observer=new ResizeObserver(resize);
  observer.observe(scene);
  stage.addEventListener('pointermove',move,{signal,passive:true});
  stage.addEventListener('pointerleave',leave,{signal});
  stage.addEventListener('pointerdown',event=>{move(event);flash=time;},{signal});
  window.addEventListener('blur',leave,{signal});

  function frame(now) {
    raf=requestAnimationFrame(frame);
    if(now-last<1000/60-1)return;
    const dt=Math.min((now-last)/1000,.05);
    last=now;time+=dt;
    if(pending)sample();
    const clash=stage.dataset.open==='true';
    const activeSide=cursor?.half||keyboardSide;
    wind+=((cursor?cursor.x/width-.5:0)-wind)*dt*2.9;
    side+=(activeSide-side)*dt*6.5;
    lit+=((cursor?.overSign?1:0)-lit)*dt*5.6;
    g.clearRect(0,0,width,height);g.globalCompositeOperation='lighter';
    if(clash){
      if(opened<0)opened=strike=time;
      duel(g,time-opened,side,Math.exp((strike-time)*4.4));
      dust(g,time,gold,wind,1.15,true);
    }else if(inVault)vault(g,img,time,side,cursor);
    else {
      opened=-1;
      harbor(g,img,time,cursor,lit);
    }
    shower(g,time,dt,wind,clash);
    if(cursor) {
      const tone=clash && cursor.half>0?gold:inVault && cursor.half<0?cyan:rose;
      const {x,y}=cursor;
      spot(g,x,y,68,tone,.075);
      const u=(time-flash)/.44;
      if(u<1)ripple(g,x,y,10+u*82,white,.82*(1-u));
    }
  }
  function synchronize(){
    cancelAnimationFrame(raf);
    g.clearRect(0,0,width,height);
    if(!signal.aborted && !document.hidden && root.dataset.motion==='full'){
      last=performance.now();
      raf=requestAnimationFrame(frame);
    }
  }
  const motion=new MutationObserver(synchronize);
  motion.observe(root,{attributeFilter:['data-motion']});
  document.addEventListener('visibilitychange',synchronize,{signal});
  signal.addEventListener('abort',()=>{
    cancelAnimationFrame(raf);motion.disconnect();observer.disconnect();
  },{once:true});
  synchronize();
}
