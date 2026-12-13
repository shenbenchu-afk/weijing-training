import { composeLibrarySpread } from './library-spread.js';
import { artwork } from './asset-map.js';
import { backgroundURL } from './delivery.js';
const node = (tag, className) => Object.assign(document.createElement(tag), {className});

// Each section's environment fills the view behind the separate figures.
const lights = {training:'#9beefa',matches:'#ffbb86',reviews:'#ebbc7e',heroes:'#f8d296'};
const rimByArt = {
  'arena-review':'#badbff',
  'arena-lane':'#d0a2ed','arena-chain-full':'#d4c6ff','arena-blade-full':'#bdcaff'
};
const settingByArt = {
  'arena-blade-full':'moonfall', 'arena-lane':'overlook',
  'arena-review':'silvercrest', 'arena-chain-full':'breach'
};
function setLandscape(ctx, workspace, art) {
  const hall = ['training','reviews','heroes'].includes(ctx.route);
  const name = settingByArt[art] || (hall ? 'stage-finals-hall' : 'stage');
  const pack = artwork['env-arena-' + name];
  let last, timer;
  function refresh() {
    const next = backgroundURL(pack,window.wjBoot?.media,innerWidth,innerHeight,devicePixelRatio);
    if (last === next) return;
    workspace.style.setProperty('--arena-landscape','url("' + next + '")');
    last = next;
  }
  const resize = () => { clearTimeout(timer); timer = setTimeout(refresh,140); };
  refresh();
  window.addEventListener('resize',resize);
  ctx.onCleanup(() => { clearTimeout(timer); window.removeEventListener('resize',resize); });
}
function keyArt(section,scene,art) {
  const stage=node('div','arena-stage arena-stage-'+section);
  stage.dataset.art=art;
  if(scene) stage.append(scene);
  return stage;
}
function frameAround(anchor,stage,content) {
  anchor.before(stage);
  stage.append(content);
}

export function composeArena(ctx,workspace,body,scene) {
  const section=ctx.section;
  if (!lights[section]) return;
  workspace.classList.add('arena-interior','arena-'+ctx.route);
  const art=scene?.dataset.art || 'arena-'+section;
  workspace.dataset.art=art;
  setLandscape(ctx,workspace,art);
  workspace.style.setProperty('--arena-accent',rimByArt[art] || lights[section]);
  // The training renderer composes its own score sheet with two independent paintings.
  if(ctx.route==='training')return;
  if(composeLibrarySpread(ctx,body,scene)) {
    if (art === 'arena-blade-full' && scene?.classList.contains('library-margin-art')) {
      const standard = node('div','arena-moon-standard');
      standard.setAttribute('aria-hidden','true');
      workspace.prepend(standard);
    }
    return;
  }
  const present=scene?.querySelector('img.paint') && !body.querySelector('.pf-match > .pf-empty,.library-page > .lib-empty');
  const target={matches:'.pf-cycle',match:'.pf-match-head',heroes:'.lib-hero-pool'}[ctx.route];
  const content=target && body.querySelector(target);
  if (!content) return;
  const stage=keyArt(section,present?scene:null,art);
  stage.dataset.painted=present?'yes':'none';
  frameAround(content,stage,content);
}
