import {flare,highlander,interference,pavement,ripple,spot,streak,trace,traffic,width as W,height as H} from './light.js';
import {flight} from './shuttle.js';

const ice='#67eaff',white='#fffaf2',pink='#ff5b88',red='#ff4938',gold='#ffb759';
const routes={
  akali:[[678,318,796,310,pink,2.8],[711,538,605,560,ice,4.1],[708,464,629,468,red,2.6]],
  vayne:[[904,239,1180,274,white,4.5],[1498,317,1680,327,pink,3.1]],
  ashe:[[901,630,743,658,ice,3.9],[473,588,839,581,pink,4.3]],
  jhin:[[784,504,1028,477,ice,7.3],[1579,317,1417,361,pink,4.1]],
  katarina:[[612,202,886,211,pink,3.5],[604,364,820,445,gold,4.3]],
  lucian:[[859,274,1023,293,'#ff8080',4.4],[983,326,825,351,white,4.2]],
  leona:[[555,530,895,491,white,4.6],[1289,78,1528,64,gold,7.1]],
  yasuo:[[902,608,1009,610,gold,6.18],[723,481,901,465,white,7.38]],
  yi:[[1615,142,1453,161,ice,4.6],[824,216,1094,195,'#ff8368',7.5]]
};
const aircraft={
  akali:[[610,99,726,103,893,8,17,49,8.2,3.14,5.6,.81]],
  vayne:[[720,188,1109,151,1770,-35,16,94,7.7,1.72,5.1,.93]],
  ashe:[[323,441,577,481,824,427,72,18,9.1,2.59,6.81,.7]],
  mordekaiser:[[743,684,958,741,1201,655,82,28,11.4,.8,9.9,.74]],
  katarina:[[732,94,964,120,1439,-17,19,63,8.7,1.12,6.81,.81]],
  leona:[[548,435,694,375,917,333,15,31,12.5,5.9,9.7,.54]]
};

// Local light responses fall away smoothly near each illustrated feature.
function near(p,x,y,r) {
  if(!p)return 0;
  const u=Math.max(0,1-Math.hypot(p.x-x,p.y-y)/r);
  return u*u*(3-2*u);
}
function glint(g,x,y,r,c,a) {
  streak(g,x-r,y,r*2,0,1,c,a*.65);
  streak(g,x,y-r*.55,0,r*1.1,1,white,a*.72);
  spot(g,x,y,r,c,a);
}
function spray(g,t,x,y,dx,dy,heat,c,count) {
  for(let i=0;i<count;i++) {
    const p=(t*(1.13+i%5*.23)+.6179*i)%1;
    const q=p*(1-p),s=1+(i%4)*.36;
    const px=x+dx*p*s+(i*41%53)-20;
    const py=y-4*q*dy*s+6*Math.sin(i*2.1);
    const intensity=(.42+heat*.41)*(1-p);
    streak(g,px,py,-dx*.054*s,(1-2*p)*dy*.18*s,.75+.35*(i%3),c,intensity);
    if(i%4===1)spot(g,px,py,3.8,c,intensity);
  }
}
const edge=[756,553,722,591,703,634,696,671,702,708,716,741];
const monorail=[1368,304,1435,276,1504,246,1556,226];
function akali(g,t,p,img) {
  const a=near(p,715,644,292),b=near(p,1264,364,270);
  trace(g,edge,(t*.86)%2.35,pink,.79+a*.5);
  trace(g,monorail,(t*.6+.19)%2.8,ice,.85);
  spot(g,1264,363,45,red,.13+.14*Math.sin(t*1.5)**4+.32*b);
  spot(g,1131,207,14,red,.21+.18*b);
  flare(g,695,668,pink,.29+.51*a);
  interference(g,img,t+3.6,901,138,92,121,red);
  interference(g,img,t+6.8,1382,242,153,61,ice);
  // LED raindrops detach from the service ledge.
  for(let i=0;i<18;i++){
    const k=(i*.457+t*(.6+i%4*.11))%1;
    const x=766+i*89%852,y=761+.144*(x-768)+k*k*148;
    streak(g,x,y,-.8,2+k*15,.87,i%2?white:pink,.31*(1-k*k));
  }
  for(let i=0;i<13;i++) {
    const u=(t*1.13+i*.382)%1;
    const x=810+(i*157%790);
    ripple(g,x,746+.084*(x-810)-i%3*8,u*22,pink,(1-u)*.43);
  }
}
const fairing=[1170,562,1251,577,1334,608,1397,642,1466,677];
const wrist=[901,429,929,446,953,477,983,495];
function vayne(g,t,p) {
  const charge=near(p,1090,569,545);
  const rpm=1+.45*charge;
  for(let i=0;i<32;i++){
    const k=(t*(.82+i%5*.23)+i*.5418)%1;
    const x=622-k*657,y=(i%2?594:645)+(622-x)*.094+11*Math.cos(i*2.76+k*3);
    const opacity=.46*rpm*(1-k);
    streak(g,x,y,-44-i%4*15,4,1.02,'#eb93ff',opacity);
    if(i%3===0)spot(g,x,y,4.1,'#913eff',.8*(1-k),7);
  }
  spray(g,t,726,744,-151,73,charge,'#c291ff',31);
  spot(g,624,613,72,'#cc5bff',.19+.08*Math.sin(t*7)+charge*.21,1.9);
  trace(g,fairing,(t*.92)%2.3,'#bf83ff',rpm);
  trace(g,wrist,(t*.91+.9)%2.3,'#ec73ff',rpm);
  for(let i=0;i<26;i++) {
    const x=W*(1-(t*.7+i*.817)%1);
    const y=773-x*.058+i*43%225;
    streak(g,x,y,-52-i%3*30,6,1.15,i%2?'#f993ff':ice,.12+charge*.09);
  }
}
const aileron=[1312,850,1410,775,1548,665,1666,568];
const guard=[949,692,985,621,1009,561];
function ashe(g,t,p) {
  const x=944,y=478;
  const touched=near(p,x,y,337);
  const phase=t*.63;
  spot(g,x,y,118,ice,.065+.13*touched);
  for(let j=0;j<3;j++){
    const rot=(j-1)*.68+Math.sin(t*.34)*.12;
    const width=164+j*29;
    const h=58+j*9;
    g.save();g.translate(x,y);
    // Leave the painted arm and hair in front of the orbital plane.
    g.beginPath();g.moveTo(-292,-129);g.lineTo(120,-143);g.lineTo(159,-45);
    g.lineTo(59,81);g.lineTo(-239,130);g.closePath();g.clip();
    g.rotate(rot);
    const a=phase*(1+j*.45)+j*3.12;
    g.beginPath();g.ellipse(0,0,width,h,0,a-2.4,a);
    g.lineWidth=1;g.strokeStyle=ice;g.globalAlpha=.42+.37*touched;g.stroke();
    spot(g,width*Math.cos(a),h*Math.sin(a),8,ice,.85);
    g.restore();
  }
  if(touched>.02) {
    const cx=Math.max(790,Math.min(1020,p.x)),cy=Math.max(395,Math.min(539,p.y));
    streak(g,965,504,cx-965,cy-504,.95,ice,touched*.64);
    glint(g,cx,cy,13,ice,touched);
  }
  const pulse=.5+.5*Math.sin(t*2.82);
  const ping=near(p,806,154,211);
  spot(g,817,154,37,ice,.21+.18*pulse+.39*ping,1.73);
  spot(g,717,188,24,ice,.28+.13*pulse+.35*ping,1.55);
  ripple(g,815,163+12*(t*.75%1),54*(t*.75%1),ice,(1-t*.75%1)*(.5+.44*ping));
  trace(g,aileron,(t*.68)%2.6,ice,.89+.45*near(p,1481,719,351));
  trace(g,guard,(t*.89+.45)%2.44,ice,.94);
}
const armor=[[1336,298],[1312,328],[1293,357],[1282,380],[1346,375]];
function mordekaiser(g,t,p) {
  const power=near(p,1270,281,441);
  const scan=(t*.42)%1;
  spot(g,1217,36,75,red,.27+.17*Math.cos(t*2));
  for(let i=0;i<2;i++){
    const a=Math.PI*(.5+scan*.52);
    const x=1207+438*Math.cos(a),y=422-388*Math.sin(a);
    if(y<137 || x<853)glint(g,i?2414-x:x,y,13,red,.74* Math.sin(scan*Math.PI));
  }
  for(let i=0;i<armor.length;i++){
    const [x,y]=armor[i];
    const glow=Math.max(0,Math.cos(2.7*t-i*.56))**3;
    spot(g,x,y,i===0?62:27,red,.104+(.26+.26*power)*glow,1.28);
  }
  const flareUp=.32+.32*Math.sin(t*1.28)**6+power*.24;
  flare(g,1262,211,red,flareUp);
  spot(g,1263,208,31,red,flareUp*.49);
  for(let i=0;i<28;i++){
    const k=(i*.617+t*.28)%1;
    const x=i%2?777+Math.sin(k*2+i)*49:1585+Math.sin(k*2+i)*55;
    streak(g,x,712-k*546,1,11+i%4*7,1.12,red,.48*Math.sin(k*Math.PI));
  }
  pavement(g,t,857,red,red,p);
}
const blooms=[[879,606,56],[1399,109,72],[1468,424,107],[908,326,124]];
function jhin(g,t,p) {
  const cycle=t%5.25;
  for(let i=0;i<4;i++){
    const [x,y,r]=blooms[i];
    const u=(cycle-i*.79)/(i===3?2.23:1.28);
    const light=u>=0&&u<1?Math.sin(u*Math.PI)**2:0;
    const charge=near(p,x,y,173);
    const level=Math.min(1,.86*light+.8*charge);
    spot(g,x,y,r,pink,level*.45);
    flare(g,x,y,red,.1+.61*level);
    spot(g,x,775+(i%2)*53,32,pink,level*.28,1.8);
    for(let j=0;j<8;j++){
      const age=(t*.37+j*.381+i*.549)%1;
      const a=i+j*2.43+age*1.39;
      const d=(.31+age)*r;
      const sx=x+Math.cos(a)*d,sy=y+Math.sin(a)*d*.79-35*age;
      const power=(.22+level*.69)*Math.sin(age*Math.PI);
      streak(g,sx,sy,5*Math.sin(a),-4*Math.cos(a),1.9,pink,power);
      spot(g,sx,sy,3.8,red,power);
    }
  }
  const beat=Math.max(0,Math.cos((cycle-3.37)*2))**8;
  spot(g,1138,318,13,red,.21+beat*.47);
}

const current=[810,776,895,699,1100,608,1299,558,1417,556];
const prism=[718,648,608,695,479,739,348,792,169,868];
function pyke(g,t,p,img) {
  const wake=near(p,1099,643,522);
  trace(g,current,(t*.76)%2.65,gold,.85+.55*wake);
  trace(g,prism,(t+.86)%2.58,red,1.16);
  spray(g,t,932,741,133,74,wake,'#9cfdeb',27);
  spray(g,t,618,791,-123,78,wake,gold,19);
  for(let i=0;i<27;i++) {
    const k=(t*(1.07+i%3*.13)+i*.22)%1;
    const x=1517-i%9*8-84*k,y=94+176*k*k;
    streak(g,x,y,-6,17*k,1.35,white,.48*(1-k));
  }
  spot(g,1243,386,12,red,.27+.36*Math.sin(2.34*t)**2);
  interference(g,img,t+3.84,586,179,201,119,ice);
  for(let i=0;i<27;i++){
    const age=(i*.527+t*.3)%1;
    const x=1643-age*1221,y=759+(1643-x)*.093+i*29%136;
    streak(g,x,y,10+i%7*3,-2,1.5,i%4===0?gold:'#60f2da',.27*Math.sin(age*Math.PI));
  }
}
const maglev=[1039,879,934,779,788,676,675,534,594,424];
const neonA=[982,290,844,276,727,285],neonB=[1285,483,1446,537,1548,539];
function katarina(g,t,p,img) {
  const power=near(p,1430,409,350);
  trace(g,maglev,(t*.61)%1.66,pink,.85);
  trace(g,neonA,(t*.87)%2.54,'#ff34b9',1.02);
  trace(g,neonB,(t*.87+.26)%2.54,'#ff29a8',1+power*.41);
  flare(g,1494,350,pink,.19+.34*power);
  interference(g,img,t+3.65,1027,691,90,64,pink);
  for(let i=0;i<39;i++){
    const k=(i*.36+t*(.12+i%5*.031))%1;
    const a=2.9*t+3.1*i;
    const x=(i%3?1512:956)-239*k+(i*71)%313;
    const y=i%3?k*717-i%7*44:494+249*k+i*34%149;
    const r=3.4+i%11;
    const alpha=.56*Math.sin(k*Math.PI);
    g.beginPath();g.moveTo(x-r,y+r*.8);g.lineTo(x+r,y-r*.75);
    g.lineTo(x+r*Math.cos(a),y+r*.64);g.closePath();
    g.strokeStyle=i%2?pink:white;g.lineWidth=.91;g.globalAlpha=alpha;g.stroke();
    g.fillStyle='#ff67a7';g.globalAlpha=.49*alpha;g.fill();
    glint(g,x,y,8,pink,alpha*Math.max(0,Math.sin(a))**7*(1.35+power));
  }
}
const storm=[1069,0,1068,39,1056,59,1053,74,1034,101,1039,147,1044,174];
function lucian(g,t,p,img) {
  const nearby=near(p,1010,102,300);
  const charge=t%7.65;
  if(charge<.47) {
    const pulse=Math.sin(charge/.47*Math.PI)**2*(.61+.35*Math.cos(31*charge));
    spot(g,1034,77,187,ice,pulse*.36,1.5);
    trace(g,storm,charge/.47,ice,pulse);
    spot(g,954,719,123,ice,pulse*.21,.32);
  }
  const a=.31+.7*Math.cos(t*2.2)**8;
  spot(g,934,153,13,red,a);
  spot(g,981,167,12,red,a);
  const wave=t*.64%1;
  g.fillStyle=gold;
  g.globalAlpha=(1-wave)*(.047+nearby*.08);
  g.beginPath();g.moveTo(955,189);g.lineTo(916+30*wave,273);
  g.lineTo(972+30*wave,279);g.fill();
  ripple(g,944+wave*30,276,28,ice,(1-wave)*(.13+nearby*.31));
  spot(g,544,430,36,gold,.13+.082*Math.sin(4.62*t));
  spot(g,1433,490,37,pink,.25+.11*Math.cos(t*2.71),1.76);
  interference(g,img,t+2.21,1419,516,77,92,pink);
  pavement(g,t,692,gold,'#ff7394',p);
  spray(g,t,1210,862,-41,28,.51,white,11);
  spray(g,t,1322,861,38,25,.7,white,12);
  spray(g,t,1006,774,-37,18,.25,white,8);
}
const shield=[1238,303,1357,424,1361,558,1356,721];
function leona(g,t,p) {
  const level=near(p,1355,459,295);
  const burst=Math.cos(t*1.34)**6;
  spot(g,429,397,154,gold,.11+.07*burst,1.67);
  spot(g,676,159,132,gold,.14+.11*burst,2.81);
  trace(g,shield,(t*.83)%2.52,gold,.92+.44*level);
  flare(g,1353,423,gold,.54+.39*burst+.45*level);
  spot(g,1353,423,132,gold,.13+.22*level+.12*burst,1.26);
  for(let i=0;i<44;i++){
    const k=(t*(.29+.07*(i%4))+i*.3287)%1;
    const a=Math.sin(i*3.76);
    const x=1350+k*(170+i%9*27);
    const y=415+164*a*k+100*k*k;
    const s=(1-k)*(.21+level*.62+burst*.43);
    glint(g,x,y,5+i%6,gold,s);
    if(i%4===0)streak(g,x,y,-14,-8*a,1.1,white,s*.67);
  }
  pavement(g,t,791,gold,'#ffebaa',p);
}
const hit=[704,531,641,565,593,605,510,650];
function zed(g,t,p,img) {
  const energy=near(p,1400,407,416);
  const phase=t%3.25;
  const blast=phase<.48?Math.sin(phase/.48*Math.PI):0;
  for(let i=0;i<39;i++){
    const a=(t*(.8+i%5*.21)+i*.617)%1;
    const x=1218+(i*37%151)+385*a;
    const y=192+i*89%305;
    const len=(i*39%96+5)*(1+energy);
    const alpha=Math.sin(a*Math.PI)*(.26+energy*.4+.38*blast);
    streak(g,x,y,len,0,i%4===0?3.67:1.24,i%6===1?'#ffb495':red,alpha);
    if(i%4===0)streak(g,x+len*.14,y-7,len*.42,0,1.3,red,alpha*.81);
  }
  interference(g,img,t*1.6+1.84,1380,300,235,86,red);
  trace(g,hit,(t*1.22)%1.95,red,.96+energy*.46);
  flare(g,892,417,red,.22+.38*blast);
  spray(g,t,726,750,-44,39,.27,white,14);
}
function yasuo(g,t,p) {
  const sky=near(p,1049,425,415);
  spot(g,1053,413,154,'#ffb853',.044+.14*sky,1.7);
  spot(g,1237,620,17,gold,.19+.23*Math.sin(t*2.4)**4);
  flare(g,508,529,red,.18+.55*Math.sin(t*1.66)**8);
  for(let i=0;i<13;i++) {
    const k=(i*.732+t*.042)%1;
    const x=929+344*Math.cos(i)+k*317,y=440+Math.sin(i+.27*t)*106;
    streak(g,x,y,41+26*k,0,1.3,'#ffc57d',.097*Math.sin(k*Math.PI));
  }
}

const rushHalo={
  head:[1276,439],drift:[-1,.048],
  seams:[[1239,372,60],[1180,404,57],[1110,413,67],[1021,417,49],[1062,342,32],
         [1217,480,62],[1287,551,54],[1356,621,35],[1379,667,30],[1014,474,60],
         [933,514,68],[863,551,59],[746,600,65],[653,659,54],[600,704,42],
         [1177,528,56],[1209,568,51],[1122,596,55],[1052,669,63]],
  eject:[[1105,377],[1028,360],[1065,431],[989,462],[960,517],
         [953,587],[859,556],[803,606],[693,639],[1080,672],[888,477],[1086,540]],
  streams:[
    [1011,349,948,362,873,388,786,379,690,343,608,322,542,326],
    [1038,342,968,364,905,401,865,399,782,342,708,295,634,282],
    [981,314,841,287,713,255,572,226],
    [1291,394,1400,432,1453,448,1531,478],
    [975,491,939,519,869,552,794,566,706,621,633,642,582,704]
  ]
};
function rush(g,t,pointer) {
  const strength=pointer?Math.max(0,1-Math.hypot(pointer.x-1085,pointer.y-479)/523):0;
  const impact=Math.exp(-4*(pointer?t-pointer.entered:t));
  highlander(g,rushHalo,t,strength,impact);
  const flash=.5+.45*Math.sin(t*3.7);
  spot(g,1436,124,170,ice,.096*flash);
  // Spray and its moving reflection share the perspective of the train.
  for(let i=0;i<36;i++){
    const age=(t*(1.37+.32*(i%3))+i*.37591)%1;
    const x=(i%2?1054:593)-age*(232+18*(i%8));
    const y=739-.049*x;
    const energy=(.31+.42*strength)*(1-age);
    streak(g,x,y-(78+i%7*24)*age*(1-age),15+age*7,(1-2*age)*7,.88,'#ffbe44',energy);
    spot(g,x,y+9+(i%4)*7,8,'#ff9624',.52*energy,2.7);
  }
  for(let i=0;i<56;i++){
    const z=(i*5%57)/57;
    const p=(t*(.24+z*.65)+i*.6737)%1;
    const x=W*(1-p),y=(i*137+97*p)%H;
    streak(g,x,y,7+z*47,-3-z*5,1+z*z*2,'#c3e9ff',(.08+z*.17)*Math.sin(p*Math.PI));
  }
  flare(g,572,708,'#ffac33',.53+flash*.27);
  flare(g,1011,690,'#ffbc52',.43+.37*(1-flash));
}

const lighting={akali,vayne,ashe,mordekaiser,jhin,pyke,katarina,lucian,leona,zed,yasuo,yi:rush};

export function paintAccents(g,art,t,pointer,image) {
  if(!Object.hasOwn(lighting,art))return;
  if(Object.hasOwn(routes,art))traffic(g,t,routes[art]);
  if(Object.hasOwn(aircraft,art))flight(g,t,aircraft[art]);
  lighting[art](g,t,pointer,image);
}
