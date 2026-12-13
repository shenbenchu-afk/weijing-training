import {renderArenaHome} from './arena-home.js';
import {renderDreamHome} from './dream-home.js';
import { phone } from '../mobile/viewport.js';
import { artImage, skyMotion } from './scenes.js';
import { emblem } from './insignia.js';
import { homeSizes } from './delivery.js';

const entries = [
  ['training', '训练首页', '段位表现、八维能力与成长趋势'],
  ['matches', '排位记录', '同步战绩，查看每一场对决'],
  ['reviews', '复盘中心', '整理实战问题，制定专项训练'],
  ['heroes', '英雄研究', '对线手册、出装天赋与运营']
];
const titles = {
  arena: ['HEAVY IS THE CROWN', '登峰造极境', '此身未至，亦不止于此'],
  dream: ['', '眼见为实', 'MAKE THEM BELIEVE'],
  star: ['ROAD TO CHALLENGER', '争者留其名', '此心不改，此志无双'],
  minimal: ['', '以我之名', 'KNOW MY NAME']
};
const node = (tag, cls, text) => {
  const n = document.createElement(tag);
  n.className = cls;
  if (text) n.textContent = text;
  return n;
};
const arrow = '<svg class="entry-arrow" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 12h15m-6-6 6 6-6 6"/></svg>';

function heading(kind) {
  const [over, title, under] = titles[kind];
  const head = node('div', 'home-words');
  const kicker = node('p', 'home-kicker', over);
  if (!over) kicker.setAttribute('aria-hidden', 'true');
  head.append(kicker, node('h1', 'home-title', title), node('p', 'home-subtitle', under));
  return head;
}

function links(ctx, kind) {
  const nav = node('nav', 'home-links');
  nav.setAttribute('aria-label', '训练站栏目');
  for (const [i, [route, text, description]] of entries.entries()) {
    const a = node('a', 'home-entry entry-' + route);
    a.href = '#/' + route;
    // Reserve the curl beside Gwen. Wrap on the clause boundary, including
    // on wide but short displays where the hand is farther to the right.
    const copy=phone.matches && kind!=='minimal' ? description.replace(/([，、])/, '$1<br>') :
      kind==='dream' && (route==='matches'||route==='heroes')
      ? description.replace(/([，、])(.+)$/, '$1<wbr><span class="entry-clause">$2</span>')
      : description;
    a.innerHTML = '<span class="entry-art">' + emblem(kind, i) + '</span>' +
      '<span class="entry-copy"><strong>' + text + '</strong><span>' + copy + '</span></span>' + arrow;
    // Native open-in-new-tab/window still originates at this home card.
    // Keep the ordinary link canonical for copying and sharing.
    const nativeEntry = () => {
      if (!['arena','star'].includes(kind)) return;
      const original=a.getAttribute('href'), target=new URL(a.href);
      target.searchParams.set('homeEntry',route);
      a.href=target.href;
      setTimeout(()=>{a.setAttribute('href',original);},0);
    };
    a.addEventListener('click', e => {
      if (e.defaultPrevented || e.altKey || e.button !== 0) return;
      if (e.metaKey || e.ctrlKey || e.shiftKey) {nativeEntry();return;}
      e.preventDefault();
      ctx.enterFromHome(route);
    });
    a.addEventListener('auxclick', e => {if (!e.defaultPrevented && e.button===1) nativeEntry();});
    nav.append(a);
  }
  return nav;
}

function star(stage, ctx) {
  const sky = artImage('star-home', { className: 'star-wallpaper', sizes:homeSizes[phone.matches?'phone-home':'star-home'] });
  const iw = sky.width, ih = sky.height;
  stage.append(sky, skyMotion());
  // Match the painted rim to the diagonal of the actual visible stage.
  // Project its four corners into the rotated image so it can never expose a gap.
  const framing = new ResizeObserver(() => {
    const w = stage.clientWidth, h = stage.clientHeight;
    if (!w || !h) return;
    const angle = Math.atan2(ih, iw) - Math.atan2(h, w);
    const c = Math.cos(angle), s = Math.abs(Math.sin(angle));
    const scale = Math.max((w*c + h*s + 2)/iw, (h*c + w*s + 2)/ih);
    sky.style.width = iw*scale + 'px';
    sky.style.height = ih*scale + 'px';
    sky.style.transform = 'translate(-50%, -50%) rotate(' + angle + 'rad)';
  });
  if (!phone.matches) framing.observe(stage);
  ctx.onCleanup(() => framing.disconnect());
  const hero = node('div', 'home-hero star-heading');
  hero.append(heading('star'));
  stage.append(hero, links(ctx, 'star'));
}

function minimal(stage, ctx) {
  const hero = node('div', 'home-hero minimal-horizon');
  const arcs = node('div', 'horizon-lines');
  arcs.setAttribute('aria-hidden', 'true');
  // Share one responsive download across the two differently framed horizons.
  for (const side of ['far', 'near']) {
    const arc = node('div', 'horizon-' + side);
    const surface = node('div', 'horizon-surface');
    surface.append(artImage(ctx.theme, {sizes: homeSizes.minimal}));
    arc.append(surface);
    arcs.append(arc);
  }
  hero.append(arcs, heading('minimal'));
  stage.append(hero, links(ctx, 'minimal'));
}

export async function renderHome(ctx) {
  const kind = ctx.theme.startsWith('minimal') ? 'minimal' : ctx.theme;
  if (kind === 'arena' || kind === 'dream') {
    await ctx.loadStyle('/src/art/'+kind+'-home.css','interior');
    return (kind === 'arena' ? renderArenaHome : renderDreamHome)(ctx, heading, links);
  }
  if (kind === 'star') await ctx.loadStyle('/src/art/star.css', 'interior');
  const stage = node('section', 'art-home home-' + kind + ' skin-' + ctx.theme);
  (kind === 'star' ? star : minimal)(stage, ctx);
  return stage;
}
