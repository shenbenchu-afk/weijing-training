import { phone } from '../mobile/viewport.js';
import { artwork } from './asset-map.js';
import { candidates, srcSet, backdropSizes, portraitMedia } from './delivery.js';

function deviceKey(key) {
  const mobile = key?.startsWith('star-') && 'phone-' + key.slice(5);
  return phone.matches && artwork[mobile] ? mobile : key;
}

export function imageRows(key) {
  return candidates(artwork[deviceKey(key)],window.wjBoot?.media);
}

// Build <picture> sources before assigning the fallback src. Setting src on a
// detached image first can start an unnecessary full-width download on mobile.
export function painting(key, {className, sizes, alt='', priority='high', ready='', views=[]}) {
  const pack = artwork[deviceKey(key)];
  const img = document.createElement('img');
  img.className = className;
  img.alt = alt;
  img.draggable = false;
  img.decoding = 'async';
  img.fetchPriority = priority;
  if (!pack) return img;
  img.width = pack.w;
  img.height = pack.h;
  let root = img;
  if (views.length) {
    root = document.createElement('picture');
    root.style.display = 'contents';
    for (const view of views) {
      const source = document.createElement('source');
      // A source still participates in picture selection when hidden. Without
      // this it can occupy the title's grid cell through display: contents.
      source.hidden = true;
      source.media = view.media;
      source.sizes = backdropSizes(artwork[view.key]);
      source.srcset = srcSet(imageRows(view.key));
      root.append(source);
    }
    root.append(img);
  }
  const rows = imageRows(key);
  img.sizes = sizes || backdropSizes(pack);
  img.srcset = srcSet(rows);
  img.src = rows[0].url;
  if (ready) {
    // The first-screen decoder may finish before this detached picture has
    // settled on a responsive source. Both paths reveal the same element.
    img.dataset.readyClass = ready;
    const show = () => img.classList.add(ready);
    img.decode().then(show, () => {
      // Switching orientation or DPR can interrupt the original decode.
      if (img.complete && img.naturalWidth) show();
      else img.addEventListener('load', show, {once:true});
    });
  }
  return root;
}

export const portraitView = key => ({key:'portrait-' + key, media:portraitMedia});
