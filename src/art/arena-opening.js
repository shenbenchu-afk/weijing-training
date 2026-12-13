import { artwork } from './asset-map.js';
import { painting, portraitView } from './picture.js';

// Each effect is positioned in the painting's own coordinate system. The
// gauntlet casts an arc, the rider throws cinders, the staff emits filaments,
// and the research scene splits along the purple wing blades.
const effects = {
  training: {
    ink:'#a6e4ff', highlight:'#effbff', sizes:'min(44vw, calc(49.1vh - 33px))',
    paths:['M704 568Q1017 754 1474 322','M731 578Q1062 698 1380 380','M-243 813Q-107 649 162 548','M959 550Q1184 487 1298 365'],
    flecks:['M1090 534l50-13-39 22z','M1222 429l24-18-12 18z','M-82 733l41-28-25 26z']
  },
  matches: {
    ink:'#fa824d', highlight:'#ffd38c', sizes:'min(53vw, calc(63vh - 42px))',
    paths:['M877 856Q1231 745 1437 523','M957 857Q1240 773 1361 637','M-430 856Q-188 835 129 655','M-133 758l244-106'],
    flecks:['M-156 774l61-53-37 49z','M1050 738l42-30-30 36z','M1280 616l20-26 3 9z','M3 637l27-40-9 29z']
  },
  reviews: {
    ink:'#ffd982', highlight:'#fff1c4', sizes:'(max-aspect-ratio: 4/3) min(62vw, calc(84svh - 56.28px)), min(50vw, calc(84svh - 56.28px))',
    paths:['M188 501Q-54 425 85 230','M201 505Q47 481 30 391','M771 156Q1011 235 923 465','M842 84l41-49','M126 218l-55-25'],
    flecks:['M-6 362l7-23 7 23-7 18z','M1002 395l5-16 5 16-5 12z','M87 163l4-10 4 10-4 9z']
  },
  heroes: {
    ink:'#c783ff', highlight:'#f5d9ff', sizes:'min(52vw, calc(55.4vh - 37px))',
    paths:['M870 617Q1045 570 1286 290','M880 628Q1106 524 1192 418','M358 913Q-83 1011-265 786','M192 930Q-75 932-145 870'],
    flecks:['M1101 453l43-66-19 56z','M1137 434l49-55-24 48z','M-111 864l-48-63 38 36z','M1041 557l18-35-4 24z']
  }
};

const svgNS = 'http://www.w3.org/2000/svg';
function svgElement(tag, attributes) {
  const node = document.createElementNS(svgNS,tag);
  for (const [key,value] of Object.entries(attributes)) node.setAttribute(key,value);
  return node;
}

function energyFor(design) {
  const svg = svgElement('svg',{class:'ao-energy',viewBox:'0 0 1000 1000',preserveAspectRatio:'none',focusable:'false','aria-hidden':'true'});
  design.paths.forEach((d,i) => {
    if (i === 0) svg.append(svgElement('path',{d,fill:'none',stroke:design.ink,'stroke-width':9,opacity:.12}));
    svg.append(svgElement('path',{d,fill:'none',stroke:i === 1 ? design.highlight : design.ink,'stroke-width':i === 0 ? 2.5 : 1.4,opacity:i < 2 ? .82 : .50}));
  });
  for (const d of design.flecks) svg.append(svgElement('path',{d,fill:design.highlight,opacity:.73}));
  return svg;
}

export function openingHint(section) {
  if (!effects[section]) return null;
  const mobile = {training:'min(98vw,47svh)',matches:'min(113vw,60svh)',reviews:'min(109vw,67svh)',heroes:'min(105vw,51svh)'};
  const sizes = '(orientation: landscape) and (max-height: 540px) and (max-width: 1024px) min(47vw,68svh), ' +
    '(max-width: 899.98px) ' + mobile[section] + ', ' + effects[section].sizes;
  return {key:'arena-'+section+'-figure', sizes};
}

export function mountArenaOpening(ctx, mast) {
  const chapter = ctx.section;
  const hint = openingHint(chapter);
  if (!hint || mast.classList.contains('arena-opening')) return;
  const art = artwork[hint.key];
  const hall = 'hall-'+chapter;
  mast.classList.add('arena-opening','ao-'+chapter);
  const world = document.createElement('div');
  world.className = 'ao-world';
  world.setAttribute('aria-hidden','true');
  world.append(painting(hall,{className:'ao-environment',ready:'ao-ready',views:[portraitView(hall)]}));
  mast.prepend(world);
  // The environment also underlies the compact heading. Fetch the separate
  // figure only if this visitor actually sees the full-size opening.
  return () => {
    if (mast.querySelector('.ao-figure')) return;
    const figure = document.createElement('div');
    figure.className = 'ao-figure';
    figure.setAttribute('aria-hidden','true');
    figure.style.setProperty('--ao-ratio',art.w+' / '+art.h);
    figure.append(energyFor(effects[chapter]),painting(hint.key,{className:'ao-character',sizes:hint.sizes,ready:'ao-ready'}));
    world.after(figure);
  };
}
