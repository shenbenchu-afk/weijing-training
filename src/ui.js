import {projectAvailable} from './project/device.js';

const NS = 'http://www.w3.org/2000/svg';
const strokes = {
  expand:'M9 4H4v5 M15 4h5v5 M4 15v5h5 M20 15v5h-5',
  copy:'M9 8h11v13H9z M5 16H4V3h11v2',
  key:'M14 4a5 5 0 1 1-2.6 9.3L5 20H2v-3l2-2h2v-2h2l2-2A5 5 0 0 1 14 4z M16 8h.2',
  edit:'M15 5l4 4M4 16 17 3l4 4L8 20l-5 1 1-5z',
  download:'M12 3v12m-5-5 5 5 5-5 M4 15v5h16v-5',
  code:'m8 6-6 6 6 6m8-12 6 6-6 6M14 4l-4 16',
  database:'M4 6c0-4 16-4 16 0s-16 4-16 0v12c0 4 16 4 16 0V6M4 12c0 4 16 4 16 0',
  exit:'M10 4H4v16h6 M9 12h12m-5-5 5 5-5 5',
  plus:'M12 5v14M5 12h14',
  home:'m3 10 9-7 9 7 M5 9v12h5v-7h4v7h5V9',
  sound:'M3 9h4l5-5v16l-5-5H3z M16 8q4 4 0 8 M19 5q7 7 0 14',
  mute:'M3 9h4l5-5v16l-5-5H3z M16 9l5 6 M21 9l-5 6',
  theme:'m12 3 9 5-9 5-9-5z M3 12l9 5 9-5 M3 16l9 5 9-5',
  settings:'M4 6h4m4 0h8 M4 12h10m4 0h2 M4 18h2m4 0h10 M8 4v4h4V4z M14 10v4h4v-4z M6 16v4h4v-4z',
  chevron:'m7 10 5 5 5-5', arrow:'M4 12h15m-6-6 6 6-6 6', back:'M20 12H5m6-6-6 6 6 6',
  check:'m5 12 4 4L19 6', close:'m5 5 14 14 M19 5 5 19',
  profile:'M8 8a4 4 0 1 0 8 0 4 4 0 0 0-8 0 M4 21v-2a8 6 0 0 1 16 0v2',
  book:'M3 5q5-2 9 1 4-3 9-1v14q-5-2-9 1-4-3-9-1z M12 6v14',
  archive:'M3 4h18v5H3z M5 9v11h14V9 M9 13h6',
  link:'m9 15 6-6 M7 12l-3 3a4 4 0 0 0 5 5l4-4 M11 8l4-4a4 4 0 0 1 5 5l-3 3',
  search:'M4 10a6 6 0 1 0 12 0 6 6 0 0 0-12 0 M15 15l6 6',
  external:'M13 4h7v7 M20 4 10 14 M10 5H4v15h15v-6',
  refresh:'M20 10a8 8 0 1 0-1 7 M20 4v6h-6',
  star:'m12 3 2.4 6 6.6 3-6.6 2.7L12 21l-2.5-6.3L3 12l6.5-3z',
  region:'M12 3 20 7v6c0 4-4 6-8 9-4-3-8-5-8-9V7z M8 11l3 3 5-6'
};
export function icon(name, size = 18) {
  const svg = document.createElementNS(NS,'svg'), path = document.createElementNS(NS,'path');
  for (const [key,value] of Object.entries({viewBox:'0 0 24 24',width:size,height:size,fill:'none',stroke:'currentColor','stroke-width':1.65,'stroke-linecap':'round','stroke-linejoin':'round','aria-hidden':'true'})) svg.setAttribute(key,value);
  path.setAttribute('d',strokes[name] || strokes.star);
  svg.append(path); return svg;
}
export function el(tag, cls, ...children) {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  node.append(...children.filter(v => v !== null && v !== undefined));
  return node;
}
export function btn(cls, label, handler, symbol) {
  const button = el('button', cls, symbol ? icon(symbol) : null, label);
  button.type = 'button';
  button.addEventListener('click', handler);
  return button;
}
export function link(cls, href, ...content) {
  const a = el('a', cls, ...content);
  a.href = href; return a;
}
export function tell(message) {
  const area = document.querySelector('#notice');
  area.textContent = message;
  area.classList.add('show');
  clearTimeout(tell.timer);
  tell.timer = setTimeout(() => area.classList.remove('show'), 3200);
}
export const themes = [
  { id:'arena', name:'未境', color:'#15151c' },
  { id:'dream', name:'绮梦', color:'#fff8f4' },
  { id:'star', name:'逐星', color:'#0e182a' },
  { id:'project', name:'源计划 · A-01', color:'#081014' },
  { id:'minimal-dark', name:'极简深色', shortName:'深色', color:'#15171a' },
  { id:'minimal-light', name:'极简浅色', shortName:'浅色', color:'#f6f6f2' }
];
export const themeGroups = [
  {label:'极简皮肤', choices:['minimal-light','minimal-dark']},
  {label:'艺术主题', choices:['arena','dream','star','project']}
].map(group => ({
  label:group.label,
  get choices() {
    return group.choices.filter(id=>id!=='project'||projectAvailable()).map(id=>themes.find(theme=>theme.id===id));
  }
}));
export const sections = {
  training:['训练首页','风起今朝','THIS IS OUR MOMENT'],
  matches:['排位记录','无畏竞巅峰','CRAZY IS OUR GAME'],
  reviews:['复盘中心','不破不立','MAKE / BREAK'],
  heroes:['英雄研究','百炼成金','THE GRIND, THE GLORY']
};
