import { artImage } from './scenes.js';

function mountPrint(library,scene,side) {
  const im=scene.querySelector('img.paint');
  if(!im?.width||!im.height||!['left','right'].includes(side))return false;
  scene.classList.add('library-margin-art','margin-'+side);
  scene.dataset.side=side;
  scene.style.setProperty('--image-aspect',String(im.width/im.height));
  // Source art stays proportional. Its allocated width includes the shoulder,
  // instrument and clothing, all of which may extend beyond the paper edge.
  library.append(scene);return true;
}
function rosterColumns(library) {
  const list=library.querySelector('.lib-roster');if(!list)return;
  const links=[...list.querySelectorAll(':scope > .lib-hero-link')];
  if(!links.length)return;
  const halves=[document.createElement('div'),document.createElement('div')],half=Math.ceil(links.length/2);
  for(const col of halves)col.className='dream-roster-column';
  links.forEach((a,i)=>halves[Number(i>=half)].append(a));
  list.replaceChildren(...halves);
}

// A drawing and its companion are allocated to a functional view by the art
// register. An unillustrated record uses the document's full reading measure.
export function composeLibrarySpread(ctx,body,scene){
  const isRoster=ctx.theme==='dream'&&ctx.route==='heroes';
  if(!isRoster&&!['reviews','review','hero'].includes(ctx.route))return false;
  const library=body.querySelector('.library-page');if(!library)return false;
  library.classList.add('illustrated-library');library.dataset.view=ctx.route;
  library.dataset.painted='none';
  if(ctx.route==='hero')library.dataset.detail=ctx.params[1]||'article';
  if(isRoster)rosterColumns(library);
  // Empty catalogues still have a stage. A missing detail does not.
  const catalogue=library.querySelector('.lib-review-index,.lib-hero-detail');
  if(!scene||scene.dataset.art==='none'||(!catalogue&&library.querySelector('.lib-empty')))return true;
  const side=scene.dataset.side;
  if(!mountPrint(library,scene,side))return true;
  library.dataset.painted=side;
  if(scene.dataset.companion){
    const other=document.createElement('div');
    other.dataset.art=scene.dataset.companion;other.setAttribute('aria-hidden','true');
    const mobileWidth=other.dataset.art==='arena-training-knight-full'?'min(41vw,198px)':'min(51vw,273px)';
    other.append(artImage(other.dataset.art,{sizes:'(max-width: 899.98px) '+mobileWidth+', min(32vw, 580px)'}));
    if(mountPrint(library,other,side==='left'?'right':'left'))library.dataset.painted='both';
  }
  return true;
}
