// One element for the lifetime of the page. A fresh profile has no opt-in
// and does not even assign a media URL until a music control is activated.
const audio = new Audio();
audio.preload = 'none';
audio.loop = false;
audio.volume = .5;
const fixedVolume = audio.volume !== .5 && typeof AudioContext === 'function';
const vorbis = !!audio.canPlayType('audio/ogg; codecs="vorbis"');
const library = WJ_TRACKS;
const key = 'unfinished.v4.music';
const listeners = new Set();

function preferences() {
  let raw;
  try { raw = JSON.parse(localStorage.getItem(key)); } catch {}
  const lines = {};
  for (const theme of Object.keys(library)) {
    if (raw?.lines?.[theme] === 'B') lines[theme] = 'B';
  }
  const volume = Number.isInteger(raw?.volume) ? Math.max(0, Math.min(100, raw.volume)) : 50;
  return { enabled:raw?.enabled === true, volume, lines };
}
let prefs = preferences();
function save() {
  try { localStorage.setItem(key, JSON.stringify(prefs)); } catch { /* usable in memory */ }
}
function publish() { for (const fn of listeners) fn(); }
let theme, line = 'A', source, gain, revision = 0, pending = false;
let state = prefs.enabled ? 'waiting' : 'paused';
const selected = () => prefs.lines[theme] || 'A';
const current = () => library[theme][line];
const optedIn = () => prefs.enabled && state !== 'blocked' && state !== 'unavailable';

function syncLevel() {
  const level = prefs.volume / 100 * (theme ? current().gain : 1);
  audio.muted = !prefs.enabled;
  if (fixedVolume) {
    if (gain) gain.gain.value = level;
  } else audio.volume = level;
}
syncLevel();

// On iOS the element's volume may be read-only. Create the graph only from
// a gesture, and keep it attached across both lines and all theme changes.
function unlockVolume() {
  if (!fixedVolume) return;
  if (!gain) {
    try {
      const context = new AudioContext();
      const node = context.createGain();
      node.connect(context.destination);
      context.createMediaElementSource(audio).connect(node);
      gain = node;
      syncLevel();
    } catch { return; }
  }
  if (gain.context.state === 'suspended') gain.context.resume().catch(() => {});
}
function interrupt() {
  ++revision;
  pending = false;
  audio.pause();
}
function failure() {
  interrupt();
  if (source !== current().mp3) {
    source = current().mp3;
    start();
    return;
  }
  state = 'unavailable';
  publish();
}
async function start() {
  if (!theme || !prefs.enabled || document.hidden || window.wjBoot?.active || pending) return;
  if (fixedVolume && !gain) {
    state = 'blocked';
    publish();
    return;
  }
  const id = ++revision;
  pending = true;
  state = 'loading';
  publish();
  try {
    if (audio.getAttribute('src') !== source || audio.error) audio.src = source;
    await audio.play();
    if (id !== revision) return;
    state = 'playing';
    publish();
  } catch (error) {
    if (id !== revision) return;
    if (error.name === 'NotAllowedError') {
      state = 'blocked';
      publish();
    } else failure();
  } finally {
    if (id === revision) pending = false;
  }
}
function load(next) {
  interrupt();
  line = next;
  const track = current();
  source = vorbis && track.ogg || track.mp3;
  // Stop an obsolete transfer on a theme switch, even when music is paused.
  if (audio.hasAttribute('src') && audio.getAttribute('src') !== source) {
    audio.removeAttribute('src');
    audio.load();
  }
  syncLevel();
  state = prefs.enabled ? 'waiting' : 'paused';
  publish();
  if (prefs.enabled) start();
}
function pause() {
  interrupt();
  prefs.enabled = false;
  save();
  syncLevel();
  state = 'paused';
  publish();
}
function toggle() {
  if (optedIn()) return pause();
  unlockVolume();
  prefs.enabled = true;
  save();
  syncLevel();
  start();
}
function choose(next) {
  if (next === line && selected() === line) return toggle();
  unlockVolume();
  if (next === 'B') prefs.lines[theme] = 'B';
  else delete prefs.lines[theme];
  prefs.enabled = true;
  save();
  if (next !== line) load(next);
  else {
    syncLevel();
    if (state !== 'playing') start();
    else publish();
  }
}

audio.addEventListener('error', () => {
  if (prefs.enabled && audio.error && audio.getAttribute('src') === source && state !== 'unavailable') failure();
});
audio.addEventListener('ended', () => {
  // An automatic hand-off never modifies the listener's choice.
  if (prefs.enabled && audio.ended && audio.getAttribute('src') === source) load(line === 'A' ? 'B' : 'A');
});
window.addEventListener('wj-ready', () => start(), {once:true});
document.addEventListener('visibilitychange', () => {
  if (!prefs.enabled || state === 'unavailable') return;
  if (document.hidden) {
    interrupt();
    state = 'waiting';
    publish();
  } else start();
});
// If a browser refused a previously enabled track, retry on a real gesture.
// Ordinary clicks must never turn music on for new or paused listeners.
for (const event of ['click','keydown']) document.addEventListener(event, e => {
  if (!prefs.enabled || !e.isTrusted || e.target.closest?.('[data-music]')) return;
  if (fixedVolume) unlockVolume();
  if (state === 'blocked') start();
}, {passive:true});
window.addEventListener('storage', e => {
  if (e.key !== key && e.key !== null) return;
  const previous = selected(), enabled = prefs.enabled;
  prefs = preferences();
  // A second tab can stop playback. It must not start another copy.
  prefs.enabled = prefs.enabled && enabled;
  if (!prefs.enabled) { interrupt(); state = 'paused'; }
  if (theme && selected() !== previous) load(selected());
  else { syncLevel(); publish(); }
});

export function setTrack(next) {
  if (next === theme) return;
  theme = next;
  load(selected());
}
export const music = {
  get volume() { return prefs.volume; },
  get line() { return line; },
  get saved() { return selected(); },
  get active() { return optedIn(); },
  get playing() { return state === 'playing'; },
  get status() {
    if (!prefs.enabled) return '已暂停';
    if (!prefs.volume) return '音量为零';
    return ({waiting:'等待播放', loading:'加载中', blocked:'点击播放', unavailable:'点击重试', playing:'正在播放'})[state];
  },
  toggle, pause, choose,
  cycle() { choose(line === 'A' ? 'B' : 'A'); },
  reset() {
    prefs.lines = {};
    save();
    if (line === 'B') load('A');
    else publish();
  },
  volumeTo(value) {
    const volume = Number(value);
    if (!Number.isFinite(volume)) return;
    prefs.volume = Math.max(0, Math.min(100, Math.round(volume)));
    save();
    syncLevel();
    publish();
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
};
