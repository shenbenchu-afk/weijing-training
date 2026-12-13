// Project the tapered rotor sections on a slanted axle. Sizes are plate
// pixels. Each tower has a different gearing and the gust has inertia.
const towers=[
  [324,429,57,.51,2],[525,429,34,.63,3],[717,381,56,.51,4],
  [745,434,19,.62,4],[775,418,40,.58,4],[927,429,45,.49,4],
  [994,449,29,.71,5],[1295,344,38,.57,4],[1428,353,28,.43,5],
  [439,392,92,.41,1],[851,326,110,.43,2],
  [1424,158,159,.38,2],[679,91,296,.305,0]
];
const tones=[
  ['#3e231a','#733d24','#ed9555'],['#673925','#965334','#f3a160'],
  ['#864529','#b6683b','#ffab67'],['#a55834','#ce7340','#ffb567'],
  ['#ac5d3b','#e4874f','#ffbc6a'],['#bf6e3b','#e78540','#ffbf6e']
];
const edge=[[.028,-.029],[.15,-.041],[.26,-.067],[.71,-.024],[1,0],[.99,.008],[.35,.056],[.22,.059],[.11,.02],[.027,.023]];
const facet=[[.069,-.022],[.22,-.054],[1,0],[.28,-.012]];

function rotor(g,x,y,r,angle,depth) {
  const [dark,shade,glint]=tones[depth];
  const ca=Math.cos(angle),sa=Math.sin(angle);
  function section(poly) {
    g.beginPath();
    for(let k=0;k<poly.length;k++){
      const [u,v]=poly[k];
      const px=ca*u-sa*v,py=sa*u+ca*v;
      const scale=r/(1+.099*px);
      g.lineTo(x+scale*(.87*px-.178*py),y+scale*(py+.026*px));
    }
  }
  section(edge);
  g.closePath();
  g.fillStyle=dark;g.globalAlpha=1;g.fill();
  if(r<60)return;
  g.strokeStyle=glint;
  g.lineWidth=Math.max(.6,r*.0033);
  g.globalAlpha=.22+.46*Math.max(0,ca+sa*.3);g.stroke();
  section(facet);
  g.fillStyle=shade;g.globalAlpha=.64+.23*sa;g.fill();
}

export function windFarm(scene,canvas) {
  let field=null,angle=0,speed=1;
  function draw(g,dt,gust) {
    if(!field) {
      field=new Image();
      field.className='pj-wind';
      field.draggable=false;field.alt='';
      field.src='/public/assets/project/windfield.webp';
    }
    if(!field.complete || !field.naturalWidth)return;
    if(field.parentNode!==scene)scene.insertBefore(field,canvas);
    speed+=(1+.65*gust-speed)*(1-Math.exp(-1.35*dt));
    angle+=speed*dt;
    g.save();g.globalCompositeOperation='source-over';
    for(let k=0;k<towers.length;k++) {
      const [x,y,r,rpm,depth]=towers[k];
      const a=angle*rpm+k*1.476;
      for(let j=0;j<3;j++)rotor(g,x,y,r,a+j*Math.PI*2/3,depth);
      g.beginPath();g.ellipse(x,y,r*.039,r*.048,-.23,0,Math.PI*2);
      g.fillStyle=tones[depth][0];g.globalAlpha=1;g.fill();
      g.strokeStyle=tones[depth][2];g.lineWidth=Math.max(.5,r*.0041);g.globalAlpha=.71;g.stroke();
    }
    g.restore();
  }
  function hide(){field?.remove();}
  return {draw,hide};
}
