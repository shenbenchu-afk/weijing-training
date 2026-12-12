const simple = [
  '<path d="m3 16 5-5 4 3 8-10m-6 0h6v6"/><path d="M3 20h18"/>',
  '<path d="m3 3 4 1 13 14-2 2L4 7zm18 0-4 1-6 7M7 14l-4 4 3 3 4-5m5 3 5-5M4 13l5 5"/>',
  '<path d="M3 4.5c3.5-1 6.2-.3 9 2 2.8-2.3 5.5-3 9-2v14c-3.3-.8-6 .1-9 2.5-3-2.4-5.7-3.3-9-2.5zm9 2v14"/>',
  '<path d="m12 2 3.3 6.6L22 12l-6.7 3.4L12 22l-3.3-6.6L2 12l6.7-3.4z"/><path d="m12 7 2 5-2 5-2-5z"/>'
];
const leagueMarks = ['rank-challenger','mastery-ruby','unsealed-spellbook','mastery-seven'];
const props = ['atlas','monkey','z-drive','firelight'];

export function emblem(theme, i) {
  if (theme === 'arena') {
    return '<img class="entry-emblem" alt="" width="64" height="64" draggable="false" src="/public/assets/relics/'+leagueMarks[i]+'.webp">';
  }
  if (theme === 'dream') {
    const route=['training','matches','reviews','heroes'][i];
    return '<img class="entry-emblem" alt="" width="240" height="240" draggable="false" src="/public/assets/scenery/'+theme+'-'+route+'-emblem.webp">';
  }
  if (theme === 'star') {
    return '<img class="entry-emblem emblem-star" alt="" width="224" height="224" draggable="false" src="/public/assets/scenery/star-'+props[i]+'.webp">';
  }
  return '<svg class="entry-emblem emblem-line" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+simple[i]+'</svg>';
}
