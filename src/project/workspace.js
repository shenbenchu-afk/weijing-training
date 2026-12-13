import {el, icon, link, sections} from '../ui.js';
import {illuminate} from './city.js';

export async function projectWorkspace(ctx) {
  const fragment = el('div', 'workspace workspace-' + ctx.section + ' pj-console');
  fragment.dataset.skin = 'project';
  if (ctx.section === 'training') {
    const [{trainingWall},{mountRadar}] = await Promise.all([import('./wallpaper.js'),import('./radar.js')]);
    const body = el('div','pj-training-body');
    trainingWall(ctx,fragment,body);
    return {fragment,body,afterRender:()=>mountRadar(ctx,body.querySelector('.dt-work'))};
  }
  const body = el('div', 'workspace-body');
  const heading = el('div','section-mast pj-mast');
  const detail = ctx.route !== ctx.section;
  const back = link('pj-crumb','#/archive',icon('back',16),'战斗档案');
  const title = el(detail ? 'p' : 'h1','pj-section-title',sections[ctx.section][0]);
  const identity = el('span','pj-identity',ctx.profile.regionLabel||ctx.profile.region,' · ',ctx.profile.gameName);
  const label = el('div','pj-meta',back,identity);
  heading.append(el('div','pj-mast-copy',label,title));
  illuminate(ctx,heading);
  fragment.append(heading,body);
  if(ctx.route==='review'){
    const {mountContents}=await import('./contents.js');
    return {fragment,body,afterRender:()=>mountContents(ctx,body)};
  }
  return {fragment,body};
}
