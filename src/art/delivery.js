// Keep the inline preload and the final image on the same file, even on a
// high-DPI phone. Only the browser knows which srcset candidate it will reuse.
export const portraitMedia = '(max-width: 899.98px) and (max-aspect-ratio: 2/3)';
export const homeSizes = {
  'arena-home': '(max-height: 540px) and (orientation: landscape) and (max-width: 1024px) 46vw, (max-width: 899.98px) min(109vw, 640px), clamp(40vw, calc(59vw - 194px), 47vw)',
  'dream-home-restored': '(max-width: 899.98px) min(65vw, 320px), clamp(242px, min(26.8vw, 51svh), 704px)',
  minimal: '(max-height: 540px) and (orientation: landscape) and (max-width: 1024px) 52vw, (max-width: 899.98px) 110vw, 90vw',
  'star-home': 'max(103vw, calc((100svh - 110px) * 1.82))',
  'phone-home': '100vw'
};

export const chapterSizes = small => small ? '100vw' : 'max(100vw, calc((100svh - 67px) * 1.78))';
export const arenaTrainingSizes = '(max-width: 899.98px) min(40vw, 158px), clamp(182px, 25vw, 474px)';

export function limitedConnection(connection) {
  return !!connection?.saveData || ['slow-2g','2g'].includes(connection?.effectiveType);
}

export function candidates(pack, {avif=false, limited=false}={}) {
  if (!pack) return [];
  const format = avif && pack.avif.length ? 'avif' : 'webp';
  const widths = pack[format];
  // Keep a usable lowest resolution even for the extra-wide panoramas.
  const budget = pack.stem.startsWith('mobile/') ? 960 :
    /^(scenery|star)\//.test(pack.stem) || pack.stem.endsWith('-hall') ? 1280 : 720;
  return widths.filter((w,i) => !limited || i === 0 || w <= budget).map(w => ({
    w, h:Math.round(w * pack.h / pack.w), url:'/public/assets/' + pack.stem + '-' + w + '.' + format
  }));
}

export const srcSet = rows => rows.map(r => r.url + ' ' + r.w + 'w').join(', ');

// Portrait crops follow the exact object-position of the full-size painting.
// In the reading view the mobile image is partially veiled by the article.
export function backdropSizes(pack) {
  if (pack.stem.startsWith('mobile/')) return 'max(100vw, calc((100svh - 96px) * 0.875))';
  const height = pack.stem.startsWith('openings/') ? '100svh - 67px' : '100svh';
  return 'max(100vw, min(170vw, calc((' + height + ') * ' + (pack.w/pack.h).toFixed(3) + ')))';
}

// CSS backgrounds cannot use srcset. Select one URL before applying the CSS
// variable so neither the stylesheet nor the launch screen decodes both sizes.
export function backgroundURL(pack, media, width, height, dpr) {
  const rows = candidates(pack, media);
  const pixels = Math.max(width, Math.min(1.7 * width, height * pack.w / pack.h)) * dpr;
  return (rows.find(row => row.w >= pixels) || rows.at(-1)).url;
}
