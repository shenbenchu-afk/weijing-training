import { composeLibrarySpread } from './library-spread.js';
import { cherryFall, gardenBackdrop } from './dream-home.js';

// The illustration belongs to the working spread. Moving the original DOM
// nodes keeps tab state, reading links and form handlers intact.
const pin = (sheet, scene, part) => {
  if (!sheet) return false;
  const stage = document.createElement('div');
  stage.className = 'dream-counter dream-sheet-' + part;
  sheet.before(stage);
  stage.append(scene,sheet);
  return true;
};

const illustrationScenes = {
  'dream-study': 'dream-starguardian',
  'dream-article': 'dream-starwings',
  'dream-lane': 'dream-wishflight',
  'dream-opponent': 'dream-heartflight',
  'dream-build': 'dream-coronation'
};
const alternateViews = {
  'dream-academy': [{file:'dream-academy-tall',width:1402,media:'(max-aspect-ratio: 8/5)'}],
  'dream-coronation': [
    {file:'dream-coronation-tall',width:1402,media:'(max-aspect-ratio: 3/2)'},
    {file:'dream-coronation-ultra',width:2003,media:'(min-aspect-ratio: 2/1)'}
  ],
  'dream-starguardian': [{file:'dream-starguardian-tall',width:1402,media:'(max-aspect-ratio: 8/5), (max-width: 1160px)'}]
};
const rooms = {
  matches: 'dream-patisserie',
  reviews: 'dream-garden-moonlight',
  heroes: 'dream-academy',
  hero: 'dream-coronation',
  training: 'dream-garden',
};

export function composeDream(ctx, workspace, body, scene) {
  workspace.classList.add('dream-interior', 'dream-route-' + ctx.route);
  if (scene?.dataset.art) workspace.dataset.print = scene.dataset.art;
  const backdrop = illustrationScenes[scene?.dataset.art] || rooms[ctx.route] || rooms[ctx.section];
  workspace.dataset.backdrop=backdrop;
  workspace.prepend(gardenBackdrop(backdrop,alternateViews[backdrop]),cherryFall(true));
  scene?.classList.add('dream-print');
  if (ctx.route === 'training') {
    const mount = body.querySelector('.dt-cover-art');
    if (mount && scene?.querySelector('img.paint')) { mount.append(scene); return; }
  }
  if (composeLibrarySpread(ctx,body,scene)) return;
  if (!scene?.querySelector('img.paint') || body.querySelector('.pf-match > .pf-empty')) return;
  if (ctx.route==='matches') pin(body.querySelector('.pf-cycle'),scene,'tickets');
  if (ctx.route==='match') pin(body.querySelector('.pf-match-head'),scene,'score');
}
