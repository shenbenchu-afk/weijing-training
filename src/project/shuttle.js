// A shallow, autonomous transport. The centre hull, pylons and outboard
// nacelles share a local 3D model. +X is forward, +Y is up, +Z faces camera.
const hull=[
  ['#19282f',[-33,4,-6],[-5,8,-4],[61,0,0],[14,-4,-7],[-32,-4,-5]],
  ['#758991',[-33,4,-6],[-3,8,-4],[61,0,0],[13,3,8],[-32,5,8]],
  ['#53646b',[-32,5,8],[13,3,8],[61,0,0],[21,-2,10],[-36,-2,8]],
  ['#162228',[-36,-2,8],[21,-2,10],[61,0,0],[12,-6,4],[-35,-6,5]],
  ['#0b151a',[-34,-6,-5],[12,-6,-4],[29,-4,1],[15,-6,5],[-35,-6,5]],
  ['#0a1217',[-36,-2,8],[-32,5,8],[-33,4,-6],[-34,-4,-6],[-35,-6,5]],
  ['#bdc3b8',[6,4,8],[61,0,0],[41,0,5]],
  ['#26383f',[4,3,8],[7,3,8],[4,0,9],[1,0,8]]
];
function pod(side) {
  const z=side*28, f=side*21;
  return [
    ['#293c44',[11,-1,4*side],[-4,1,3*side],[-28,1,f],[-13,-1,f]],
    ['#0d1c25',[11,-1,4*side],[-13,-1,f],[-15,-5,f],[9,-4,5*side]],
    ['#bac5bd',[-42,1,f],[-31,6,f],[-25,7,z],[1,2,z],[-25,1,z+2]],
    ['#51626c',[-42,1,f],[-25,1,z+2],[1,2,z],[-4,-5,z],[-40,-5,f]],
    ['#15232a',[-43,-5,f],[-4,-5,z],[1,2,z],[-14,-8,z],[-40,-8,f]],
    ['#0e171e',[-42,1,f],[-31,6,f],[-33,-5,z],[-40,-8,f]],
    ['#13313c',[-36,-4,z],[-18,-4,z],[-22,-6,z],[-37,-6,z]]
  ];
}
const geometry=[...pod(-1),...hull,...pod(1)];
const projected=new Float32Array(2);
function vessel(g,time,x,y,size,angle,bank,yaw,power,dir) {
  const ca=Math.cos(yaw),sa=Math.sin(yaw),cb=Math.cos(bank),sb=Math.sin(bank);
  const project=(x,y,z)=>{
    const h=cb*y-sb*z,d=sb*y+cb*z;
    const perspective=235/(235+x*sa-d*ca);
    projected[0]=(ca*x+sa*d)*perspective;
    projected[1]=-h*perspective;
    return projected;
  };
  g.save();
  g.translate(x,y);
  g.scale(dir*size/100,size/100);
  g.rotate(angle);
  g.globalCompositeOperation='source-over';
  g.globalAlpha=power;
  for(const poly of geometry){
    g.beginPath();
    for(let i=1;i<poly.length;i++) {
      const p=poly[i];project(p[0],p[1],p[2]);
      g.lineTo(projected[0],projected[1]);
    }
    g.closePath();
    g.fillStyle=poly[0];g.fill();
  }
  g.globalCompositeOperation='lighter';
  // The paired exhausts project independently as the vehicle rolls.
  for(const sign of [-1,1]){
    const q=project(-40,-3,sign*24);
    const ox=q[0],oy=q[1];
    const len=65+16*Math.sin(time*12+sign);
    const line=g.createLinearGradient(ox,oy,ox-len,oy);
    line.addColorStop(0,'#9afdff');line.addColorStop(.14,'#36caffb5');line.addColorStop(1,'#2691ee00');
    g.globalAlpha=power*.89;g.fillStyle=line;
    g.beginPath();g.moveTo(ox,oy-1.6);g.lineTo(ox-len,oy-3.7);
    g.lineTo(ox-len,oy+4.3);g.lineTo(ox,oy+2);g.closePath();g.fill();
    g.fillStyle='#bcffff';g.fillRect(ox-3,oy-1.7,6,3.4);
    g.globalAlpha=power*.2;g.fillStyle='#44ccff';g.fillRect(ox-10,oy-4,16,8);
    const w=project(-24,6,29*sign);
    g.fillStyle='#ff7553';
    g.globalAlpha=power*(.46+.54*Math.max(0,Math.cos(time*4.2))**8);
    g.fillRect(w[0]-2.5,w[1]-1.1,5,2.2);
  }
  g.restore();
}

// A quadratic track in plate coordinates. Depth is interpolated in camera
// space, so approaching traffic grows and accelerates on the same curve.
export function flight(g,t,routes) {
  for(const [x0,y0,cx,cy,x1,y1,s0,s1,period,offset,life,exposure] of routes) {
    const age=(t+offset)%period/life;
    if(age>=1)continue;
    const scale=s0*s1/(s1*(1-age)+s0*age);
    const u=age*scale/s1,v=1-u;
    const x=v*v*x0+2*v*u*cx+u*u*x1;
    const y=v*v*y0+2*v*u*cy+u*u*y1;
    const dx=v*(cx-x0)+u*(x1-cx);
    const dy=v*(cy-y0)+u*(y1-cy);
    const dir=Math.sign(dx)||1;
    const angle=Math.atan2(dy,Math.abs(dx));
    const bank=.25+.36*Math.sin(3.3*u+.55*offset);
    const yaw=.49+.35*(s1<s0?u:v);
    const alpha=exposure*Math.min(1,age*9,(1-age)*8);
    vessel(g,t,x,y,scale,angle,bank,yaw,alpha,dir);
  }
}
