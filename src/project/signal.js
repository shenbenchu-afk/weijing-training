// Display interference is composited between the picture and the controls.
// A few misregistered scan groups, a two-frame sync loss, then a clean lock.
// Frames are keyed to elapsed time at 30 Hz. Never queue a transition.
const envelope=[.17,.24,.40,.42,.57,.70,1,.96,.43,.35,.25,.075,.14,.04];
const width=960, height=540;
const running=new WeakMap();
const enabled=()=>!document.hidden && document.documentElement.dataset.motion==='full';

// Keep the previous scene while the next one decodes. A slow or unavailable
// decorative image must never hold the controls hostage. Initial navigation
// has its own loading screen with retry support.
export function prepareScene(...images) {
  let timer;
  const limit=new Promise(resolve=>{timer=setTimeout(resolve,3000);});
  const ready=Promise.allSettled(images.map(image=>image.decode()));
  return Promise.race([ready,limit]).finally(()=>clearTimeout(timer));
}

function plane() {
  const canvas=document.createElement('canvas');
  canvas.width=width;
  canvas.height=height;
  return canvas;
}

// Bake displaced red and blue just once, at transition size. Never read back
// pixels from the main light/weather canvas or the full-resolution screen.
function channels(image) {
  const plate=plane();
  const g=plate.getContext('2d',{willReadFrequently:true});
  if(!g) return image;
  g.drawImage(image,0,0,width,height);
  const pixels=g.getImageData(0,0,width,height);
  const data=pixels.data;
  for (let y=0;y<height;y++) {
    const distance=4*(2+((y>>3)%4));
    const start=y*width*4,end=start+4*width;
    for(let i=start;i<end-distance;i+=4) {
      data[i]=data[i+distance];
    }
    for(let i=end-2;i>=start+distance;i-=4) data[i]=data[i-distance];
  }
  g.putImageData(pixels,0,0);
  return plate;
}

function copy(g,image,x,y,w,h,dx,dy,opacity) {
  const sx=(image.naturalWidth||image.width)/width,sy=(image.naturalHeight||image.height)/height;
  g.globalAlpha=opacity;
  g.drawImage(image,x*sx,y*sy,w*sx,h*sy,x+dx,y+dy,w,h);
}

// Macroblocks persist across neighbouring frames. A correlated group of
// scanlines below each block breaks up its edge during the two peak frames.
function draw(g,frame,split,history,gain) {
  g.clearRect(0,0,width,height);
  const amount=envelope[frame]*gain;
  const tear=frame===6||frame===7;
  const early=frame<8;
  let seed=813+Math.floor(frame/3)*199;
  const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  const offset=()=>(rand()-.5)*2;
  const alpha=Math.min(1,amount*2.9);
  if(history && early) {
    // Stale compressed tiles from the previous scene, not a crossfade.
    for(let j=0;j<13;j++){
      const x=16*Math.floor(rand()*50),y=8*Math.floor(rand()*62);
      copy(g,history,x,y,64*(1+j%4),8*(1+j%6),0,0,(1-frame/9)*gain);
    }
  }
  for(let j=0;j<4+amount*12;j++){
    const y=Math.floor(rand()*height);
    const x=16*Math.floor(rand()*32);
    const w=Math.floor(110+rand()*610);
    const h=Math.ceil(2+rand()*amount*29);
    const dx=Math.round(offset()*amount*54);
    const source=history && early && j%4===1 ? history : split;
    copy(g,source,x,y,w,h,dx,0,alpha*.94);
    copy(g,split,x+17,y-4,w*.45,2,-dx,0,alpha);
    g.fillStyle=j%2?'#23ffde':'#ff155d';
    g.globalAlpha=.12*alpha;
    g.fillRect(x+dx,y,w,h);
    g.globalAlpha=.75*alpha;
    g.fillRect(x+dx,y,w*.18,1);
    for(let k=0;k<9;k++){
      const xx=x+16*Math.floor(rand()*w/16),yy=y+(k%3-1)*8;
      copy(g,split,xx,yy,8+8*(k%5),2+k%8,dx+8*Math.round(offset()),0,alpha);
    }
  }
  if(!tear) return;
  // Horizontal line loss. A stable centre remains between the moving bands.
  for(const y of [95,314,427]){
    const dx=(frame===6?1:-1)*(y===314?-1:1)*amount*58;
    const h=Math.round(29*gain);
    for(let row=0;row<h;row++){
      const drift=dx*(.5*offset()+Math.sin(row*.3));
      const x=rand()*145;
      copy(g,split,x,y+row,790,1,Math.round(drift),0,alpha*.97);
    }
    for(let i=0;i<10;i++){
      const x=rand()*width;
      copy(g,split,x,y+8,3,8+i%4,0,-8+i,alpha);
      g.globalAlpha=.77*gain;
      g.drawImage(split,x,y+5,1,4,x,y+5,Math.abs(dx)*rand()+6,4);
    }
  }
}

// Sources can be detached after a wallpaper swap. The overlay has no input
// surface and lives only as long as this particular transition.
export function transmit(host,image,previous=null,gain=1) {
  running.get(host)?.();
  if(!enabled() || !image) return;
  const surface=plane();
  const g=surface.getContext('2d');
  if(!g) return;
  surface.className='pj-signal';
  surface.setAttribute('aria-hidden','true');
  g.imageSmoothingEnabled=false;
  let raf=0,start,oldFrame=-1,split,history,observer;
  function end(){
    observer?.disconnect();
    cancelAnimationFrame(raf);
    surface.remove();
    split=history=previous=null;
    if(running.get(host)===end)running.delete(host);
  }
  running.set(host,end);
  function tick(now){
    if(!host.isConnected || !enabled() || !surface.isConnected) return end();
    start??=now;
    const frame=Math.floor((now-start)*.03);
    if(frame>=envelope.length)return end();
    if(oldFrame!==frame) {
      surface.dataset.frame=frame;
      draw(g,frame,split,history,gain);
      oldFrame=frame;
    }
    raf=requestAnimationFrame(tick);
  }
  async function begin(){
    observer?.disconnect();
    try{
      if(!image.complete || !image.naturalWidth) await image.decode();
      if(!enabled() || !host.isConnected || running.get(host)!==end || !image.naturalWidth)return end();
      split=channels(image);
      if(previous?.naturalWidth){
        history=plane();
        history.getContext('2d').drawImage(previous,0,0,width,height);
      }
      host.append(surface);
      raf=requestAnimationFrame(tick);
    }catch{end();}
  }
  if(host.isConnected)begin();
  else {
    observer=new IntersectionObserver(([entry])=>{if(entry.isIntersecting)begin();});
    observer.observe(host);
  }
  return end;
}
