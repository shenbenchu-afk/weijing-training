import { phone } from '../mobile/viewport.js';
import { artwork } from './asset-map.js';
import { assignedFigure } from './figure-assignments.js';
import { arenaTrainingSizes, chapterSizes, homeSizes, srcSet } from './delivery.js';
import { imageRows, painting } from './picture.js';

const element = (tag, className) => Object.assign(document.createElement(tag), { className });

// The node is mounted immediately to preserve layout. Its decoded image alone
// fades in, including an image that was already in the browser cache.
export function artImage(key, { className = '', alt = '', sizes = '36vw', priority = 'high' } = {}) {
  return painting(key,{className:'paint ' + className, alt, sizes, priority, ready:'paint-ready'});
}

function sceneKey(ctx) {
  const {theme,route,section}=ctx;
  if (route === 'settings') return null;
  if (theme.startsWith('minimal-')) return theme;
  if (route === 'home') return ({arena:'arena-home',dream:'dream-home-restored',star:'star-home'})[theme];
  if (theme === 'arena' || theme === 'dream') {
    return assignedFigure(ctx)?.key || null;
  }
  // Panoramas belong to a theme's environment across its business pages.
  if (theme==='star' && phone.matches) return 'star-'+section;
  const direct = theme + '-' + route;
  if (artwork[direct]) return direct;
  const key = theme + '-' + section;
  return artwork[key] ? key : null;
}

function sceneSizes(theme, key, ctx) {
  if (theme.startsWith('minimal-')) return homeSizes.minimal;
  if(key==='star-home' && phone.matches)return homeSizes['phone-home'];
  if(homeSizes[key])return homeSizes[key];
  if (key === 'arena-training') return arenaTrainingSizes;
  if(theme==='star') {
    // Match the decoded width to the full-height panorama.
    return ['star-training','star-matches','star-reviews','star-heroes'].includes(key)
      ? chapterSizes(phone.matches) : '100vw';
  }
  const paired=!!assignedFigure(ctx,'companion');
  // On a phone portraits move out of the side margins and above the page.
  // Budget for the width of that header crop, including its off-card edges.
  const mobile = key==='arena-heroes' ? 'clamp(214px,64vw,333px)'
    : ctx.section==='matches' || ctx.section==='training' ? 'min(44vw,158px)'
    : paired ? 'min(51vw,273px)' : 'min(66vw,339px)';
  return '(max-width: 899.98px) '+mobile+', '+(paired ? 'min(30vw, 600px)' : 'min(36vw, 660px)');
}

// At most one pointer-intent preload; it uses the same srcset rule as the
// destination so high-DPI and ordinary screens reuse the right cached file.
let hinted, hintGeneration=0;
export async function preloadScene(ctx) {
  const generation=++hintGeneration, initialTheme=document.documentElement.dataset.theme;
  if (ctx.route==='settings' || window.wjBoot?.media?.limited || !('imageSrcset' in HTMLLinkElement.prototype)) return;
  const opening=ctx.showOpening && ctx.theme==='arena' && ctx.route===ctx.section && !ctx.params?.length
    ? (await import('./arena-opening.js')).openingHint(ctx.section) : null;
  if (generation!==hintGeneration || document.documentElement.dataset.theme!==initialTheme) return;
  const key = opening?.key || sceneKey(ctx);
  const variants = imageRows(key);
  if (!variants?.length || hinted?.dataset.key === key) return;
  hinted?.remove();
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'image';
  link.fetchPriority = 'low';
  link.dataset.key = key;
  link.imageSrcset = srcSet(variants);
  link.imageSizes = opening?.sizes || sceneSizes(ctx.theme, key, ctx);
  link.href = variants[0].url;
  document.head.append(link);
  hinted = link;
}

// Both crops share a single responsive image on the home and section pages.
export function horizon(theme) {
  const arcs = element('div', 'horizon-lines ' + theme);
  arcs.setAttribute('aria-hidden', 'true');
  for (const side of ['far', 'near']) {
    const arc = element('div', 'horizon-' + side);
    const surface = element('div', 'horizon-surface');
    surface.append(artImage(theme, {sizes: homeSizes.minimal}));
    arc.append(surface);
    arcs.append(arc);
  }
  return arcs;
}

export function renderScene(ctx) {
  const {theme} = ctx;
  if (theme.startsWith('minimal-')) return horizon(theme);
  const layer = element('div', 'section-scene scene-' + theme);
  layer.setAttribute('aria-hidden', 'true');
  const key = sceneKey(ctx);
  layer.dataset.art = key || 'none';
  const figure=assignedFigure(ctx), companion=assignedFigure(ctx,'companion');
  if (figure?.side) layer.dataset.side=figure.side;
  if (companion) layer.dataset.companion=companion.key;
  if (!artwork[key]) return layer;
  const painting = artImage(key, { sizes: sceneSizes(theme, key, ctx) });
  if (theme === 'star') {
    // The original stays at its natural ratio. The narrow bands of sky above
    // and below it continue the colours at its edges to the viewport boundary.
    const exposure = element('div', 'star-exposure');
    exposure.append(painting);
    layer.append(exposure);
    const reflect = () => layer.style.setProperty('--scene-file', 'url("' + painting.currentSrc + '")');
    painting.addEventListener('load', reflect);
    if (painting.complete && painting.naturalWidth) reflect();
  } else layer.append(painting);
  return layer;
}

export function skyMotion() {
  const layer = element('div', 'sky-motion');
  layer.setAttribute('aria-hidden', 'true');
  // These four coloured trails stay in the composition. Only the two
  // smaller streaks below travel across the sky.
  const streams = [
    { dx:-5.8, dy:-8, tint:'#6dffdc', length:17,   angle:48, period:5.8 },
    { dx:-2.8, dy:-9, tint:'#9080ff', length:18.5, angle:54, period:6.9 },
    { dx:-1.4, dy:-5, tint:'#47b8ff', length:21,   angle:51, period:5.2 },
    { dx:0,    dy:0,  tint:'#fa62f1', length:24,   angle:49, period:7.4 }
  ];
  for (const [index, stream] of streams.entries()) {
    const tail = element('i', 'sky-tail');
    tail.style.cssText = `--dx:${stream.dx}vw;--dy:${stream.dy}cqh;--tint:${stream.tint};--length:${stream.length}vw;
      --angle:${stream.angle}deg;--period:${stream.period}s;--delay:${-index * 1.63}s`;
    tail.innerHTML = `<svg class="comet-train" aria-hidden="true" viewBox="0 0 320 20" preserveAspectRatio="none" fill="currentColor">
      <path opacity=".20" d="M0 1C78 4 113 8 173 7.8S264 8.2 320 10Q241 12 169 11.5C98 12.5 48 5.8 0 8.6Z"/>
      <path opacity=".54" d="M0 4.1C57 5.8 116 10.1 164 9S262 8.4 320 10C251 10.1 213 11.1 162 10.8S56 6.2 0 4.1Z"/>
      <path d="M12 5.2C89 6.9 111 9 156 9.2S262 8.4 303 9L320 10C277 10.5 212 11.1 155 10.4S75 7.7 12 5.2Z"/>
      <path opacity=".65" d="M0 14.8C59 14.8 106 13.6 158 13S245 11.8 283 10.3C254 12.1 211 12.8 159 13.7S49 15.2 0 14.8Z"/>
      <path fill="#fff5ff" opacity=".86" d="M189 9.8Q254 9.4 302 9.2L320 10Q270 10.4 189 9.8Z"/>
      <g fill="none" stroke-linecap="round" aria-hidden="true">
        <path class="comet-filament comet-filament-body" pathLength="100" d="M3 6C68 6.5 112 10.3 161 9.5S258 8.8 308 9.7"/>
        <path class="comet-filament comet-filament-light" pathLength="100" d="M3 6C68 6.5 112 10.3 161 9.5S258 8.8 308 9.7"/>
        <path class="comet-filament comet-filament-rim" pathLength="100" d="M8 14.7C63 14.8 109 13.8 158 13.2S244 11.8 287 10.3"/>
      </g>
    </svg>`;
    layer.append(tail);
  }
  for (let i = 0; i < 15; i++) {
    const point = element('i', 'sky-point');
    point.style.cssText = `--x:${3 + (i * 37) % 94}%;--y:${5 + (i * 19) % 67}%;--delay:${-i * .83}s`;
    layer.append(point);
  }
  const reposition = meteor => {
    // Randomise the height, never the distance. Both ends and all the
    // trailing particles clear the crop before the next flight.
    meteor.style.setProperty('--entry', (3 + Math.random() * 20) + 'cqh');
    meteor.style.setProperty('--fall', (43 + Math.random() * 26) + 'cqh');
  };
  for (let i = 0; i < 2; i++) {
    const meteor = element('i', 'sky-streak');
    reposition(meteor);
    const period = 8 + Math.random() * 6;
    meteor.style.setProperty('--duration', period + 's');
    meteor.style.setProperty('--delay', -(i * .49 * period) + 's');
    meteor.addEventListener('animationiteration', event => {
      if (event.target === meteor) reposition(meteor);
    });
    for (let j = 0; j < 5; j++) {
      const grain = element('b', 'sky-grain');
      grain.style.cssText = `left:${10 + j * 11}px;top:${(j % 3 - 1) * 1.6}px;opacity:${.9 - .12 * j}`;
      meteor.append(grain);
    }
    layer.append(meteor);
  }
  return layer;
}
