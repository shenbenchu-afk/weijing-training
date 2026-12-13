// Volume is deliberately per document. Navigations and skin switches reuse this element.
const audio = new Audio();
audio.preload = 'none';
// iOS may leave HTMLMediaElement.volume fixed at 1. Set up a gain stage
// inside the first user gesture on those devices only.
let level = .5, gain;
audio.volume = level;
const fixedVolume = audio.volume !== level && typeof AudioContext === 'function';
function prepareGain() {
  if (!fixedVolume) return;
  if (!gain) {
    try {
      const context = new AudioContext();
      const node = context.createGain();
      node.gain.value = level;
      node.connect(context.destination);
      context.createMediaElementSource(audio).connect(node);
      gain = node;
    } catch { return; }
  }
  if (gain.context.state === 'suspended') gain.context.resume().catch(() => {});
}
// Keep the original MP3 bitstreams for Chrome, Safari and installed mode.
let songKey = '', generation = 0, state = 'waiting', activeAttempt = null;
const listeners = new Set();
function publish() { for (const fn of listeners) fn(); }
function setState(value) { if (value !== state) { state = value; publish(); } }
async function start() {
  if (audio.muted || document.hidden || !songKey || window.wjBoot?.active) return;
  if (activeAttempt) return activeAttempt;
  const token = generation;
  activeAttempt = (async () => {
    try {
      await audio.play();
      if (token === generation) setState('playing');
    } catch (err) {
      if (token !== generation || err.name === 'AbortError') return;
      setState(err.name === 'NotAllowedError' ? 'blocked' : 'unavailable');
    } finally {
      if (token === generation) activeAttempt = null;
    }
  })();
  return activeAttempt;
}
audio.loop = true;
audio.addEventListener('error', () => setState('unavailable'));
audio.addEventListener('playing', () => setState('playing'));
for (const event of ['pointerup','keydown','click']) {
  document.addEventListener(event, () => {
    prepareGain();
    if (!audio.muted && audio.paused && state !== 'unavailable') start();
  }, { passive:true });
}
window.addEventListener('wj-ready',start,{once:true});
document.addEventListener('visibilitychange', () => {
  if (document.hidden) { audio.pause(); setState('waiting'); }
  else start();
});
export function setTrack(theme) {
  const key = theme.startsWith('minimal') ? 'minimal' : theme;
  if (key === songKey) return;
  ++generation;
  activeAttempt = null;
  songKey = key;
  audio.pause();
  const track=key==='project' && audio.canPlayType('audio/ogg; codecs="vorbis"') ? 'projectVorbis' : key;
  audio.src = WJ_TRACKS[track];
  setState('waiting');
  start();
}
export const music = {
  get volume() { return Math.round((fixedVolume ? level : audio.volume) * 100); },
  get muted() { return audio.muted; },
  get status() {
    if (audio.muted) return '已静音';
    if (this.volume === 0) return '音量为零';
    return ({waiting:'等待播放',blocked:'等待页面交互',unavailable:'音频暂不可用',playing:'正在播放'})[state];
  },
  mute() {
    audio.muted = !audio.muted;
    if (audio.muted) audio.pause();
    else start();
    publish();
  },
  volumeTo(value) {
    const volume = Number(value);
    if (!Number.isFinite(volume)) return;
    level = Math.max(0, Math.min(100,volume)) / 100;
    if (fixedVolume) {
      prepareGain();
      if (gain) gain.gain.value = level;
    } else audio.volume = level;
    if (!audio.muted && audio.paused) start();
    publish();
  },
  subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
};
