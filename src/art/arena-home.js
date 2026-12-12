import {artImage} from './scenes.js';

function layer(tag,cls) {
  const n=document.createElement(tag);
  n.className=cls;
  return n;
}

// A short finals salute. It has no effect on navigation or the game record.
function trophy() {
  const button=layer('button','finals-cup');
  button.type='button';
  button.setAttribute('aria-label','全球总决赛徽章，庆祝夺冠');
  const cup=layer('img','cup-silver');
  cup.alt='';
  cup.draggable=false;
  cup.src='/public/assets/relics/worlds.webp';
  button.append(cup);
  let last=-Infinity;
  button.addEventListener('click',()=>{
    if(performance.now()-last<1150) return;
    last=performance.now();
    if(document.documentElement.dataset.motion!=='full'){
      button.classList.add('cup-lit');
      setTimeout(()=>button.classList.remove('cup-lit'),900);
      return;
    }
    cup.animate([{translate:'0'},{translate:'0 -8px',offset:.34},{translate:'0'}],{duration:520,easing:'ease-out'});
    const colors=['#ffe09c','#93ffe1','#b9a2ff','#ffedbd'];
    for(let i=0;i<36;i++){
      const foil=layer('i','cup-foil');
      foil.setAttribute('aria-hidden','true');
      foil.style.background=colors[i%4];
      const dx=(i%2?1:-1)*(83+Math.random()*122),vy=43+Math.random()*102;
      const frames=Array.from({length:13},(_,k)=>{
        const t=k/12;
        const x=dx*(1-(1-t)**1.8),y=(vy+94)*t*t-vy*1.65*t;
        return {transform:'translate('+x+'px,'+y+'px) rotate('+(100+i*79+t*490)+'deg) rotateY('+(t*720)+'deg)',opacity:Math.min(1,t*10,4-4*t)};
      });
      button.append(foil);
      const shot=foil.animate(frames,{duration:835+Math.random()*300,delay:Math.random()*70});
      shot.onfinish=()=>foil.remove();
    }
  });
  return button;
}

export function renderArenaHome(ctx,heading,links) {
  const home=layer('section','art-home home-arena arena-home-stage');
  const surround=layer('div','arena-home-world');
  surround.setAttribute('aria-hidden','true');
  const environment=layer('img','arena-environment');
  environment.width=1672;environment.height=941;
  environment.alt='';environment.draggable=false;environment.decoding='async';environment.fetchPriority='high';
  environment.sizes='100vw';
  environment.srcset='/public/assets/scenery/arena-stage-finals-960.webp 960w, /public/assets/scenery/arena-stage-finals.webp 1672w';
  environment.src='/public/assets/scenery/arena-stage-finals.webp';
  environment.addEventListener('error',()=>environment.hidden=true,{once:true});
  const light=layer('div','arena-home-light');
  surround.append(environment,light);
  const athlete=artImage('arena-home',{className:'arena-home-figure',sizes:'(max-width: 899.98px) min(100vw, 560px), min(57vw, 1540px)',alt:'ShowMaker 手握阿卡丽飞镰，向前探身'});
  const controls=links(ctx,'arena');
  controls.classList.add('arena-launch');
  const trim=layer('div','arena-home-trim');trim.setAttribute('aria-hidden','true');
  const title=heading('arena');
  title.append(trophy());
  home.append(surround,athlete,title,controls,trim);
  return home;
}
