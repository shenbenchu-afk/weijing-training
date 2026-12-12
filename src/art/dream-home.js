import { phone } from '../mobile/viewport.js';
import { artImage } from './scenes.js';

const node = (tag, cls) => Object.assign(document.createElement(tag), { className: cls });
const random = (min, max) => min + Math.random() * (max - min);

// The near glove is painted on opaque skirt fabric in the supplied drawing.
// Trace the two glove edges in original pixels so the card can pass between
// the fabric and the fingers without a rectangular cutout or a second body.
function portraitOnCard() {
  const plane=node('div','dream-figure-plane');
  plane.setAttribute('aria-hidden','true');
  const sizes='clamp(242px, min(26.8vw, 51svh), 704px)';
  const portrait=artImage('dream-home-restored',{className:'dream-character',alt:'',sizes});
  const fingers=artImage('dream-home-restored',{className:'dream-glove-detail',alt:'',sizes});
  const definitions = document.createElementNS('http://www.w3.org/2000/svg','svg');
  definitions.setAttribute('width','0');definitions.setAttribute('height','0');
  definitions.setAttribute('aria-hidden','true');
  definitions.innerHTML=`<defs><clipPath id="dream-home-gloves" clipPathUnits="objectBoundingBox">
    <path transform="scale(${1/887} ${1/1774})" d="
      M277 1004 Q287 990 298 978 Q311 961 328 955 L353 951
      Q383 945 396 956 Q410 966 416 984 Q420 1002 407 1005
      Q388 1012 380 1008 Q376 1006 377 1001
      Q367 1005 361 1010 Q351 1017 341 1016 Q334 1016 334 1012
      Q324 1019 316 1016 Q311 1015 310 1012 Q301 1020 294 1015
      Q290 1013 293 1007 Q283 1014 277 1009 Q274 1007 277 1004 Z
      M626 932 H820 V1021 H636 L626 997 Z"/>
  </clipPath><clipPath id="dream-above-hem" clipPathUnits="objectBoundingBox">
    <path transform="scale(${1/887} ${1/1774})" d="M0 0H887V1074H424
      L421 1041 Q410 1043 398 1038 Q374 1039 357 1027 Q343 1029 334 1019
      Q316 1021 300 1008 Q266 1024 246 1004 Q237 1002 245 990
      Q237 978 220 981 L215 997 Q206 1004 187 991
      Q168 985 157 975 Q144 975 139 967 L132 962 L132 1003 H0 Z"/>
  </clipPath></defs>`;
  const rear=node('div','dream-portrait-behind-card');
  rear.append(portrait);
  plane.append(definitions,rear,node('i','dream-card-face'),node('i','dream-card-ledge'),node('i','dream-contact-shadow'),fingers);
  return plane;
}

const scenerySet = (file, width) =>
  `/public/assets/scenery/${file}-960.webp 960w, /public/assets/scenery/${file}.webp ${width}w`;

export function gardenBackdrop(file='dream-garden', views=[]) {
  const sky = node('img', 'dream-garden-backdrop');
  let backdrop = sky;
  if (views.length) {
    // Select the composition before assigning the fallback, so a narrow
    // window never needs to fetch both paintings on first load.
    backdrop = node('picture','dream-garden-window');
    for (const option of views) {
      const view = document.createElement('source');
      view.media = option.media;
      view.sizes = '100vw';
      view.srcset = scenerySet(option.file, option.width);
      backdrop.append(view);
    }
    backdrop.append(sky);
  }
  sky.alt = '';
  sky.width = 1672;
  sky.height = 941;
  sky.decoding = 'async';
  sky.fetchPriority = 'high';
  sky.sizes = '100vw';
  sky.srcset = scenerySet(file,sky.width);
  sky.src = '/public/assets/scenery/'+file+'.webp';
  sky.decode().then(() => sky.classList.add('garden-ready'), () => {
    if (sky.complete && sky.naturalWidth) sky.classList.add('garden-ready');
    else sky.addEventListener('load', () => sky.classList.add('garden-ready'), {once:true});
  });
  return backdrop;
}

// Petals have independent descending paths and rotate around two axes. The
// notched silhouette is a cherry blossom petal, including a folded centre.
export function cherryFall(sparse = false) {
  const layer = node('div', 'cherry-fall' + (sparse ? ' cherry-fall-soft' : ''));
  layer.setAttribute('aria-hidden', 'true');
  for (let i = 0; i < (sparse ? 9 : 22); i++) {
    const fall = node('i', 'cherry-flight');
    const petal = node('i', 'cherry-petal');
    for (const [key, val] of Object.entries({
      '--left': ((i + Math.random()) / (sparse ? 9 : 22) * 103) + '%',
      '--time': random(8, 18) + 's', '--delay': -random(0, 23) + 's',
      '--drift': random(-130, 85) + 'px', '--tumble': random(2.5, 6) + 's',
      '--petal-size': random(sparse ? 5 : 8, sparse ? 10 : 17) + 'px',
      '--angle': random(-80, 150) + 'deg'
    })) fall.style.setProperty(key, val);
    fall.append(petal);
    layer.append(fall);
  }
  return layer;
}

export function renderDreamHome(ctx, heading, links) {
  const stage = node('section', 'art-home home-dream dream-garden-menu skin-dream');
  const sky = gardenBackdrop();
  const crown = node('div','dream-title-crown');
  crown.setAttribute('aria-hidden','true');
  crown.innerHTML = '<svg viewBox="0 0 340 76" fill="none" stroke="currentColor" stroke-width="1.3"><path d="M4 60c55 0 62-31 94-31 27 0 38 23 70 23S214 29 241 29c32 0 39 31 94 31M42 55c39-3 46-34 73-24 14 6 23 15 39 15m143 9c-39-3-46-34-73-24-14 6-23 15-39 15"/><path d="M170 48c-20-21-32-20-34-14-1 8 16 11 34 14 18-3 35-6 34-14-2-6-14-7-34 14Zm0 0-9 10m9-10 9 10m-9-43 2.7 8.2 8 2.8-8 2.7-2.7 8.2-2.6-8.2-8-2.7 8-2.8z"/><g fill="currentColor"><circle cx="106" cy="23" r="2"/><circle cx="234" cy="23" r="2"/><circle cx="170" cy="6" r="2"/></g></svg>';
  const hero = node('div','home-hero dream-game-title');
  hero.append(crown,heading('dream'));
  const portrait = portraitOnCard();
  const doll = node('span', 'dream-doll dream-menu-doll');
  doll.setAttribute('aria-hidden', 'true');
  for (const part of ['left','right','body']) doll.append(artImage('doll-'+part, {className:'doll-'+part,sizes:'min(10vw, 230px)',priority:'low'}));
  const menu = links(ctx,'dream');
  menu.querySelector(phone.matches ? '.entry-matches' : '.entry-heroes').append(portrait);
  menu.querySelector('.entry-training').append(doll);
  stage.append(sky, node('div','dream-garden-vignette'), cherryFall(phone.matches), hero, menu);
  return stage;
}
