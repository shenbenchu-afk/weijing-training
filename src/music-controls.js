import {music} from './audio.js';
import {btn, el, icon, tell} from './ui.js';

// The disc and cassette marks stay legible at toolbar size without a title.
function mark(line) {
  const art = icon('sound', 21);
  art.classList.add('music-mark');
  art.firstElementChild.setAttribute('d', line === 'A'
    ? 'M21.8 12a9.8 9.8 0 1 1-19.6 0 9.8 9.8 0 1 1 19.6 0M8.5 16l3.5-8 3.5 8m-5.7-2.6h4.4'
    : 'M5 2.7h11.5l4.8 4.8V19l-2.3 2.3H5L2.7 19V5ZM9.4 8h3.1a2 2 0 0 1 0 4H9.4h3.5a2.1 2.1 0 0 1 0 4.2H9.4Z');
  return art;
}
function power(button) {
  const action = music.active ? '暂停背景音乐' : '播放背景音乐';
  button.setAttribute('aria-label', action);
  button.replaceChildren(icon(music.active ? 'sound' : 'mute'));
  if (button.classList.contains('shell-icon')) button.dataset.hint = action + ' · ' + music.line + ' 线';
  else button.title = action;
}
export function headerMusic() {
  let timer, held = false;
  const toggle = btn('shell-icon music-toggle', '', music.toggle);
  const cycle = btn('shell-icon music-switch', '', () => {
    if (!held) music.cycle();
    held = false;
  });
  toggle.dataset.music = cycle.dataset.music = '';
  const cancel = () => clearTimeout(timer);
  cycle.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0) return;
    cancel();
    held = false;
    timer = setTimeout(() => {
      if (!cycle.isConnected) return;
      held = true;
      music.pause();
    }, 520);
  };
  cycle.onpointerup = cycle.onpointercancel = cycle.onpointerleave = cycle.onblur = cancel;
  cycle.oncontextmenu = e => e.preventDefault();
  cycle.onkeydown = e => {
    held = false;
    if (e.repeat && e.key === 'Enter') e.preventDefault();
  };
  cycle.setAttribute('aria-description','长按暂停背景音乐');
  function sync() {
    power(toggle);
    if (cycle.dataset.line !== music.line) {
      const next = music.line === 'A' ? 'B' : 'A';
      cycle.dataset.line = music.line;
      cycle.replaceChildren(mark(music.line));
      cycle.setAttribute('aria-label','切换到 ' + next + ' 线');
      cycle.dataset.hint = '切换到 ' + next + ' 线 · 长按暂停';
    }
  }
  sync();
  return {cycle, toggle, sync};
}

export function musicControls() {
  const status = el('small','music-status');
  status.setAttribute('role','status');
  const meter = el('span','music-meter',...Array.from({length:4},()=>el('i')));
  meter.setAttribute('aria-hidden','true');
  const track = el('div','music-track',el('h2','','背景音乐'),meter,status);
  const reset = btn('music-reset','重置默认',() => {
    music.reset();
    tell('所有主题已恢复 A 线');
  },'refresh');
  reset.title = '恢复所有主题的原配乐，保留音量和播放开关';
  const choices = el('div','music-lines');
  choices.setAttribute('role','group');
  choices.setAttribute('aria-label','选择配乐');
  for (const line of ['A','B']) {
    const choice = btn('music-choice','',() => music.choose(line));
    choice.dataset.line = line;
    choice.append(mark(line),line === 'A' ? '原配乐' : '主题曲');
    choice.setAttribute('aria-label',line + ' 线' + choice.textContent);
    choices.append(choice);
  }
  const toggle = btn('pref-icon music-toggle','',music.toggle);
  const volume = document.createElement('input');
  volume.id = 'settings-volume';
  volume.type = 'range'; volume.min = 0; volume.max = 100;
  volume.setAttribute('aria-label','背景音乐音量');
  const output = el('output','volume-number');
  volume.oninput = () => music.volumeTo(volume.value);
  output.htmlFor.add(volume.id);
  const slider = el('div','music-slider',toggle,volume,output);
  const panel = el('div','music-controls',track,reset,choices,slider);
  panel.dataset.music = '';
  function sync() {
    power(toggle);
    panel.dataset.on = String(music.active);
    panel.dataset.playing = String(music.playing && music.volume > 0);
    for (const button of choices.children) {
      const active = button.dataset.line === music.line;
      button.setAttribute('aria-pressed',String(active));
      button.title = (active && music.active && music.saved === music.line ? '暂停' : '播放') + ' ' + button.dataset.line + ' 线';
    }
    if (Number(volume.value) !== music.volume) volume.value = music.volume;
    volume.style.setProperty('--filled', music.volume + '%');
    output.textContent = music.volume + '%';
    const label = music.line + ' 线 · ' + music.status;
    if (status.textContent !== label) status.textContent = label;
  }
  sync();
  return {panel,sync};
}
