import {spot,streak,weather,width as W,height as H} from './light.js';
import {paintAccents} from './scenes.js';
import {windFarm} from './wind.js';

const ice='#7ee8ff',white='#fffaf3',TAU=2*Math.PI;
const profiles={
  akali:       ['#ff2049',ice,       'rain', -1],
  vayne:       ['#b25aff','#ff56e8','rain',  1],
  ashe:        ['#348dff',ice,       'rain', -1],
  mordekaiser: ['#ff153e','#ff7045','ember', 1],
  jhin:        ['#ff8997','#ff5e62','stage',-1],
  pyke:        ['#1ee8d8','#ff7627','rain',  1],
  katarina:    ['#ff1776','#cc5bff','shard', 1],
  lucian:      ['#ffbf29','#fff7b3','storm',-1],
  leona:       ['#ffac29','#ffec92','sun',   1],
  zed:         ['#ff301e','#eb5774','ember',-1],
  yasuo:       ['#ffac67','#ffd59d','sun',   1],
  yi:          ['#ffad48','#ffeea4','train',-1]
};
const fallback=[ice,'#ff5989','mist',1];
function motes() {
  return Array.from({length:46},(_,i)=>({
    x:Math.random()*W,y:Math.random()*H,depth:.2+Math.random()**2*.8,phase:i*2.399
  }));
}
function drift(g,particles,profile,t,dt,wind,lift) {
  const [tone,accent,kind,sign]=profile;
  const fire=kind==='ember',swift=kind==='shard'||kind==='storm';
  for(const p of particles) {
    const d=p.depth;
    p.x=(W+p.x+dt*sign*(swift?157:28)*d)%W;
    p.y=(H+p.y-dt*(fire?167:57)*d)%H;
    const x=p.x+d*(wind*67+Math.sin(t+p.phase)*13),y=p.y+lift*d*42;
    const power=(.12+.62*Math.sin(p.phase+t*(.83+d))**2)*d;
    const color=p.phase%3<1?tone:accent;
    spot(g,x,y,1.8+d*3.5,color,power);
    if(fire || swift) streak(g,x,y,-sign*d*(swift?18:3),d*(fire?13:6),1.3,color,power);
    if(kind==='sun' && d>.65) streak(g,x-6,y,12,0,1.1,white,power*.78);
  }
}

// Sample the cursor once per rendered frame. The delayed points form a
// pressure trail. Re-entering the exposed area never connects across a card.
function wake(g,trail,pointer,t,dt,color,accent) {
  const {x,y,entered}=pointer;
  if(!trail.length) for(let i=0;i<12;i++) trail.push({x,y});
  let px=x,py=y;
  const follow=1-Math.exp(-dt*37);
  for(let i=0;i<trail.length;i++) {
    const p=trail[i],s=1-i/trail.length;
    p.x+=(px-p.x)*follow;p.y+=(py-p.y)*follow;
    streak(g,px,py,p.x-px,p.y-py,3*s,color,.25*s);
    streak(g,px,py,p.x-px,p.y-py,1.4*s,white,.77*s);
    if(i%3===2) spot(g,p.x,p.y,7*s,accent,.48*s);
    px=p.x;py=p.y;
  }
  const age=t-entered;
  spot(g,x,y,38,color,.12);
  if(age<.65) {
    const fade=1-age/.65;
    g.lineWidth=1.1;g.strokeStyle=accent;g.globalAlpha=.51*fade;
    for(let i=0;i<3;i++){
      const a=.85*age+TAU*i/3;
      g.beginPath();g.arc(x,y,6+29*Math.sqrt(age/.65),a,a+1.25);g.stroke();
    }
  }
}

export function attachWeather(ctx,scene,canvas) {
  const g=canvas.getContext('2d');
  if(!g) return;
  const root=document.documentElement, controller=new AbortController();
  const {signal}=controller;
  const wall=scene.closest('.pj-wall');
  const particles=motes(),rain=weather(true),trail=[];
  const turbines=windFarm(scene,canvas);
  let image=null;
  let art='',profile=fallback,frameId=0,last=0,t=0,visible=true,running=false;
  let wind=0,lift=0,pointer=null,pending=null;

  function resize() {
    const w=Math.round(Math.min(1366,scene.clientWidth*devicePixelRatio));
    if(!w) return;
    const h=Math.round(w*H/W);
    if(canvas.width!==w || canvas.height!==h) {
      canvas.width=w;canvas.height=h;
    }
    g.setTransform(w/W,0,0,canvas.height/H,0,0);
  }
  function leave() {pointer=pending=null;trail.length=0;}
  function move(e) {
    if(!running || !e.target.closest?.('.pj-wall-hit')) return leave();
    pending=e;
  }
  function samplePointer() {
    const e=pending;
    pending=null;
    const r=scene.getBoundingClientRect();
    if(!r.width || !r.height) return leave();
    const x=(e.clientX-r.left)*W/r.width,y=(e.clientY-r.top)*H/r.height;
    if(!pointer) pointer={x,y,entered:t};
    pointer.x=x;pointer.y=y;
    if(e.type==='pointerdown') pointer.entered=t;
  }
  function frame(now) {
    frameId=requestAnimationFrame(frame);
    const elapsed=now-last;
    if(elapsed<1000/60-1) return;
    const dt=Math.min(.05,elapsed/1000);
    last=now;t+=dt;
    if(pending) samplePointer();
    const [tone,accent,kind]=profile;
    wind+=((pointer?pointer.x/W-.5:0)-wind)*dt*4;
    lift+=((pointer?pointer.y/H-.5:0)-lift)*dt*4;
    g.clearRect(0,0,W,H);
    g.globalCompositeOperation='lighter';
    if(art==='yasuo') turbines.draw(g,dt,pointer?Math.max(0,1-Math.hypot(pointer.x-761,pointer.y-218)/658):0);
    if(kind==='rain'||kind==='storm'||art==='zed'||art==='leona')rain(g,t,dt,wind);
    drift(g,particles,profile,t,dt,wind,lift);
    paintAccents(g,art,t,pointer,image);
    if(pointer) wake(g,trail,pointer,t,dt,tone,accent);
  }
  function sync() {
    const next=(scene.dataset.art || '').toLowerCase();
    if(art!==next) {
      turbines.hide();
      image=scene.querySelector('.pj-wall-art');
      art=next;
      profile=Object.hasOwn(profiles,art)?profiles[art]:fallback;
      t=wind=lift=0;leave();
      g.clearRect(0,0,W,H);
    }
    // Full-screen backdrops would re-blur the canvas every frame. Keep the
    // small filter popover interactive without interrupting the weather.
    const covered=wall?.querySelector(':is(dialog[open],.pj-wall-album:popover-open)');
    const active=visible && !covered && !document.hidden && root.dataset.motion==='full' && !signal.aborted;
    if(running===active) return;
    running=active;
    if(running) {
      resize();last=performance.now();frameId=requestAnimationFrame(frame);
    } else {
      cancelAnimationFrame(frameId);leave();turbines.hide();g.clearRect(0,0,W,H);
    }
  }
  const size=new ResizeObserver(resize);
  size.observe(scene);
  const screen=new IntersectionObserver(([entry])=>{visible=entry.isIntersecting;sync();});
  screen.observe(scene);
  const changes=new MutationObserver(sync);
  changes.observe(root,{attributes:true,attributeFilter:['data-motion']});
  changes.observe(scene,{attributes:true,attributeFilter:['data-art']});
  if(wall) {
    changes.observe(wall,{subtree:true,attributeFilter:['open']});
    wall.querySelector('.pj-wall-album')?.addEventListener('toggle',sync,{signal});
  }
  document.addEventListener('visibilitychange',sync,{signal});
  for(const event of ['pointermove','pointerdown']) window.addEventListener(event,move,{signal,passive:true});
  window.addEventListener('blur',leave,{signal});
  document.addEventListener('pointerleave',leave,{signal});
  ctx.onCleanup(()=>{
    controller.abort();size.disconnect();screen.disconnect();changes.disconnect();sync();
  });
  sync();
}
