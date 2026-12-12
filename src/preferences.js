import { themes } from './ui.js';

const KEY = 'unfinished.v3.preferences';
const base = () => ({theme:'arena',reduceMotion:false});
function normalise(raw) {
  const state = base();
  if (!raw || typeof raw !== 'object') return state;
  if (themes.some(t => t.id === raw.theme)) state.theme = raw.theme;
  state.reduceMotion = raw.reduceMotion === true;
  return state;
}
export function readPreferences() {
  try { return normalise(JSON.parse(localStorage.getItem(KEY))); }
  catch { return base(); }
}
export function savePreferences(changes) {
  const next = normalise({ ...readPreferences(), ...changes });
  localStorage.setItem(KEY,JSON.stringify(next));
  return next;
}
export function preferenceKey(event) { return event.key === KEY || event.key === null; }
