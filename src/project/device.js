// Register the theme on desktop browsers only. A saved desktop choice is
// ignored on other devices, including tablets with external pointing devices.
const nav=globalThis.navigator;
const handheld=nav?.userAgentData?.mobile ||
  (nav?.platform==='MacIntel' && nav.maxTouchPoints>1) ||
  /Android|iPhone|iPad|iPod|Mobile/i.test(nav?.userAgent||'');
export const projectScreen=handheld ? null :
  globalThis.matchMedia?.('(min-width: 900px) and (pointer: fine) and (hover: hover)');
export function projectAvailable() {
  return !!projectScreen?.matches;
}
export function supportedTheme(saved,preview=false) {
  if(!projectAvailable())return saved==='project'?'arena':saved;
  return preview?'project':saved;
}
