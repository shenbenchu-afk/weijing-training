import { btn, el, icon, link, themeGroups } from './ui.js';
import {backup,mcpSettings} from './management/settings.js';
export {sessionControls} from './management/settings.js';
import {installControls} from './pwa.js';
import { music } from './audio.js';

const tabs = {
  appearance:['主题与音乐','theme'], profile:['游戏档案','profile'],
  backup:['数据备份','archive'], connection:['AI 连接','link']
};
const tabLink = (key) => '#/settings/' + key;
function title(name, detail) { return el('div','pref-title',el('h2','',name), detail ? el('p','',detail) : null); }
function row(label, ...children) { return el('div','pref-row',el('span','pref-label',label),el('div','pref-value',...children)); }
function musicControls() {
  const status = el('small','music-status');
  status.setAttribute('role','status');
  const mute = btn('pref-icon','',() => music.mute());
  const volume = document.createElement('input');
  volume.id = 'settings-volume';
  volume.type = 'range'; volume.min = 0; volume.max = 100;
  volume.setAttribute('aria-label','背景音乐音量');
  const output = el('output','volume-number');
  volume.oninput = () => music.volumeTo(volume.value);
  output.htmlFor.add(volume.id);
  const track = el('div','music-track',el('h2','','背景音乐'),status);
  const panel = el('div','music-controls',track,mute,volume,output);
  const sync = () => {
    const name = music.muted ? '取消静音' : '静音';
    mute.replaceChildren(icon(music.muted ? 'mute' : 'sound'));
    mute.title = name; mute.setAttribute('aria-label',name); mute.setAttribute('aria-pressed',String(music.muted));
    if (Number(volume.value) !== music.volume) volume.value = music.volume;
    volume.style.setProperty('--filled', music.volume + '%');
    output.textContent = music.volume + '%'; status.textContent = music.status;
  };
  sync();
  return { panel, sync };
}
export function renderThemePicker(theme,changeTheme) {
  const picker = el('div','skin-groups');
  for (const group of themeGroups) {
    const grid = el('div','skin-grid');
    picker.append(el('section','skin-group',el('h3','skin-group-name',group.label),grid));
    for (const t of group.choices) {
      const active = theme === t.id;
      const swatch = el('span','skin-swatch swatch-' + t.id);
      swatch.setAttribute('aria-hidden','true');
      const button = btn('skin-choice','',() => changeTheme(t.id));
      button.id = 'settings-theme-' + t.id;
      button.value = t.id;
      button.setAttribute('aria-pressed',String(active));
      button.append(swatch,el('span','skin-caption',t.shortName || t.name),icon('check',16));
      grid.append(button);
    }
  }
  return picker;
}
function appearance(ctx) {
  const picker=renderThemePicker(ctx.theme,ctx.changeTheme);
  const effects = document.createElement('input');
  effects.id = 'settings-motion';
  effects.type = 'checkbox';
  effects.setAttribute('role','switch');
  effects.setAttribute('aria-label','减少动态效果');
  effects.checked = ctx.pref.reduceMotion;
  effects.onchange = () => ctx.changePreferences({ reduceMotion:effects.checked });
  const audio = musicControls();
  ctx.onCleanup(music.subscribe(audio.sync));
  return el('div','appearance-content',
    title('主题皮肤'),picker,
    audio.panel,
    el('label','motion-row',el('span','',el('strong','','减少动态效果'),el('small','','关闭装饰动画。系统的减少动态效果偏好也会自动生效。')),effects),installControls(ctx)
  );
}
function profile(ctx) {
  const picker=el('div','profile-picker');
  for(const p of ctx.accounts){
    const selected=p.id===ctx.account;
    const choose=btn('profile-pick'+(selected?' selected':''),'',()=>ctx.selectAccount(p.id));
    choose.setAttribute('aria-pressed',String(selected));
    choose.append(el('span','',el('b','',p.gameName),el('small','',p.regionLabel+' · '+p.season+' 赛季')),icon('check',16));
    picker.append(choose);
  }
  const reload=btn('quiet-action','刷新档案',()=>ctx.refresh(),'refresh');
  return el('div','',title('游戏档案',ctx.account?'选择档案后，训练、战绩、复盘与英雄研究会一起切换。':'暂时没有游戏档案。完成首次战绩同步后，在这里刷新即可。'),picker,
    ...(ctx.account?[row('当前大区',el('span','',ctx.profile.regionLabel===ctx.profile.region?ctx.profile.region:ctx.profile.regionLabel+' · '+ctx.profile.region)),
      row('赛季与版本',el('span','',ctx.profile.season+' 赛季 · '+(ctx.profile.version || '暂无版本记录')))]:[]),
    el('div','pref-actions',reload,ctx.can('mcp:manage')?link('manage-text','#/settings/connection','同步助手设置',icon('arrow',15)):null));
}
function syncAssistant(ctx) {
  if(!ctx.can('mcp:manage'))return row('连接管理',el('p','sync-pending','登录管理员后，可管理 MCP 连接和 Windows 同步助手。'));
  return row('战绩同步助手',
    el('p','sync-pending','使用专用同步密钥上传单双排战绩和段位快照。同步后自动去重，训练对局由你选择。'),
    link('manage-text','#/settings/backup','下载 Windows 战绩同步助手',icon('download',15)),
    el('details','sync-instructions',el('summary','','使用说明'),
      el('p','','请管理员在本页创建「同步」密钥。在助手中填写网站根地址 '+location.origin+' 和专用密钥。'),
      el('p','','登录国服客户端，核对账号、大区、赛季和日期，点击「一键同步战绩」。同步后刷新网页，训练对局由管理员另选。')));
}
function connection(ctx) {
  const source=ctx.can('backup:download')?row('完整网站源码',link('manage-text','#/settings/backup','前往数据备份',icon('arrow',15))):null;
  return el('div','',title('AI 连接'),mcpSettings(ctx),source,syncAssistant(ctx));
}
export function renderSettings(ctx) {
  const selected=ctx.params[0] || 'appearance';
  if (!Object.hasOwn(tabs,selected) || ctx.params.length > 1) return ctx.missing();
  const nav = el('nav','pref-nav'); nav.setAttribute('aria-label','设置类别');
  for (const [id,[name,symbol]] of Object.entries(tabs)) {
    const downloads=id==='backup'&&!ctx.can('backup:download');
    const a=link('pref-tab',tabLink(id),icon(downloads?'download':symbol),downloads?'项目下载':name);
    if (id===selected) a.setAttribute('aria-current','page'); nav.append(a);
  }
  const views={appearance,profile,backup,connection};
  const panel = el('section','pref-layout',nav,el('div','pref-sheet',views[selected](ctx)));
  const focused = document.activeElement;
  if (focused?.id && focused.closest('.pref-layout')) {
    const successor = panel.querySelector('#' + CSS.escape(focused.id));
    if (successor) requestAnimationFrame(() => {
      if (successor.isConnected && document.activeElement === document.body) successor.focus({preventScroll:true});
    });
  }
  return panel;
}
