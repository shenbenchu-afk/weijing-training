import {approach} from './pwa.js';
import {renderHome} from './art/home.js';
import * as art from './art/scenes.js';
import {imageRows} from './art/picture.js';
import {connect} from './online.js';
import { emblem } from './art/insignia.js';
import { phone } from './mobile/viewport.js';
import { projectAvailable, projectScreen, supportedTheme } from './project/device.js';
import { el, icon, btn, link, themes, themeGroups, sections, tell } from './ui.js';
import { readPreferences, savePreferences, preferenceKey } from './preferences.js';
import { music, setTrack } from './audio.js';
import { headerMusic } from './music-controls.js';
import {managementClient,can,guest} from './management/api.js';

window.wjBoot?.progress(18);
const main = document.querySelector('#main'), header = document.querySelector('#header'), footer = document.querySelector('#footer');
const family = { archive:'archive', training:'training', matches:'matches', match:'matches', reviews:'reviews', review:'reviews', heroes:'heroes', hero:'heroes', settings:'settings', home:'home' };
let pref = readPreferences(), generation = 0, cleanups = [], dismissMenu, lastPath = '', beforeSettings = '/';
let listPosition;
const projectState = { revealed:false };
let previewProject = new URL(location.href).searchParams.get('theme')==='project';
const activeTheme = () => supportedTheme(pref.theme,previewProject);
let refreshMusicButton = () => {};
// Cross-tab notifications only ask the server for a fresh session. No
// capabilities, cookies, key values or passwords travel through this channel.
const changes=typeof BroadcastChannel==='function'?new BroadcastChannel('wj-management'):null;
function refreshSession(options={}){
  const {route}=readRoute();
  if(!['matches','settings','training'].includes(route))return;
  // A session refresh must not expand a manually collapsed chapter.
  const intro=main.querySelector('.chapter-view[data-phase="intro"]');
  void render({...options,homeEntry:intro?route:null});
}
if(changes)changes.onmessage=event=>{if(event.data==='session')refreshSession();};
async function prepareManagement(ctx){
  if(ctx.management)return;
  let active=true;
  ctx.onCleanup(()=>{active=false;});
  const management=managementClient({onExpired:()=>{
    // The API can revoke a permission while a form is open. Fall back to a
    // read-only view without repeatedly requesting the denied resource.
    if(!active||ctx.session?.role!=='admin')return;
    tell('权限已变化，请重新登录。');
    refreshSession({guestMode:true});
  }});
  const [fresh]=await Promise.all([
    management.session(),loadStyle('/src/management/management.css'),
    ctx.theme==='project' ? projectForms() : null
  ]);
  const session=ctx.guestMode&&fresh.role==='admin'?guest:fresh;
  ctx.management=management;
  ctx.session=session;
  ctx.can=right=>can(session,right);
  ctx.changed=topic=>{
    changes?.postMessage(topic);
    if(topic==='session')refreshSession();
  };
  ctx.onChange=(topic,callback)=>{
    if(!changes)return;
    const listener=event=>{if(active&&event.data===topic)callback();};
    changes.addEventListener('message',listener);
    ctx.onCleanup(()=>changes.removeEventListener('message',listener));
  };
  if(session.role==='admin'){
    const timeout=setTimeout(()=>refreshSession(),Math.min(2147483647,Math.max(0,Date.parse(session.expiresAt)-Date.now()+100)));
    ctx.onCleanup(()=>clearTimeout(timeout));
  }
}
const styles = new Map();
function loadStyle(url, layer = 'page') {
  if (!styles.has(url)) {
    styles.set(url, new Promise((resolve,reject) => {
      const sheet = el('link'); sheet.rel='stylesheet'; sheet.href=url;
      sheet.onload=resolve; sheet.onerror=() => { styles.delete(url); sheet.remove(); reject(new Error('样式未能加载')); };
      sheet.dataset.layer=layer;
      const firstInterior = layer==='page' ? document.head.querySelector('link[data-layer="interior"]') : null;
      const project = layer==='project' ? null : document.head.querySelector('link[data-layer="project"]');
      document.head.insertBefore(sheet,firstInterior || project || document.head.querySelector('link[data-layer="mobile"]'));
    }));
  }
  return styles.get(url);
}
function enterFromHome(section) {
  if (readRoute().route!=='home' || !Object.hasOwn(sections,section)) return;
  // Keep the entry gesture transient. Bookmarks, reload and traversal of
  // this same history entry should always lead straight to the records.
  history.pushState(null,'','#/'+section);
  render({homeEntry:section});
}
function readRoute(hash = location.hash) {
  try {
    const path = hash.slice(1).replace(/^\/?/, '/');
    const [route = 'home',...params] = path.split('/').filter(Boolean).map(decodeURIComponent);
    return {route,params,path,section:Object.hasOwn(family,route) ? family[route] : ''};
  } catch { return {route:'invalid',params:[],path:'/',section:''}; }
}
function themeInfo() { return themes.find(t => t.id===activeTheme()); }
const projectForms=()=>loadStyle('/src/project/settings.css','interior');
function projectStyles() { return loadStyle('/src/project/project.css','project'); }
function applyTheme() {
  const root = document.documentElement;
  root.dataset.theme=activeTheme();
  if (root.dataset.theme!=='project') projectState.revealed=false;
  root.dataset.motion=pref.reduceMotion || matchMedia('(prefers-reduced-motion: reduce)').matches ? 'reduced':'full';
  root.style.colorScheme=['dream','minimal-light'].includes(activeTheme()) ? 'light':'dark';
  document.querySelector('meta[name="theme-color"]').content=themeInfo().color;
  setTrack(activeTheme());
}
function refreshSettingsTheme(route) {
  if (activeTheme()==='project') projectStyles().catch(()=>tell('主题样式未能加载'));
  if (projectAvailable()) projectForms().catch(()=>tell('主题选项未能加载'));
  const sheet=main.querySelector('.global-settings');
  if (activeTheme()==='star') sheet?.style.setProperty('--star-wall','url("'+imageRows('phone-matches')[0].url+'")');
  applyTheme();
  headerNav(route);
  for (const choice of main.querySelectorAll('.skin-choice')) {
    choice.setAttribute('aria-pressed',String(choice.value===activeTheme()));
  }
}
function commit(changes) {
  try { pref=savePreferences(changes); }
  catch { tell('浏览器未能保存设置，请检查本地存储权限。'); return; }
  const route=readRoute();
  if (changes.theme && route.route==='settings' && main.dataset.path===route.path && !main.hasAttribute('aria-busy')) {
    // Recolour the open form in place so switching skins preserves unfinished edits.
    refreshSettingsTheme(route);
    return;
  }
  render();
}
function clearProjectPreview() {
  const url=new URL(location.href);
  if (url.searchParams.get('theme')!=='project') return false;
  url.searchParams.delete('theme');
  history.replaceState(history.state,'',url);
  return true;
}
function changeTheme(id) {
  dismissMenu?.();
  if (id==='project' && !projectAvailable()) return;
  if (!themes.some(t=>t.id===id)) return;
  if (previewProject) {
    clearProjectPreview();
    previewProject=false;
  } else if (pref.theme===id) return;
  commit({theme:id});
}
function openMenu(button, content) {
  const wasOpen = button.getAttribute('aria-expanded') === 'true';
  dismissMenu?.(); if (wasOpen) return;
  const pop=el('div','header-popover',content);
  button.closest('.tool-wrap').append(pop);
  button.setAttribute('aria-expanded','true');
  const outside = e => { if (!pop.contains(e.target) && !button.contains(e.target)) dismiss(); };
  const onKey=e=>{
    if(e.key==='Escape'){dismiss();button.focus();return;}
    if(!['ArrowUp','ArrowDown','Home','End'].includes(e.key)) return;
    const options=[...pop.querySelectorAll('button:not(:disabled),a[href]')];
    if(!options.length) return;
    e.preventDefault();
    const current=options.indexOf(document.activeElement);
    const next=e.key==='Home' ? 0 : e.key==='End' ? options.length-1 :
      (current+(e.key==='ArrowDown'?1:-1)+options.length)%options.length;
    options[next].focus();
  };
  function dismiss() {
    document.removeEventListener('pointerdown',outside); document.removeEventListener('keydown',onKey);
    document.removeEventListener('focusin',outside);
    button.setAttribute('aria-expanded','false'); pop.remove(); dismissMenu=null;
  }
  dismissMenu=dismiss;
  document.addEventListener('pointerdown',outside); document.addEventListener('keydown',onKey); document.addEventListener('focusin',outside);
  (pop.querySelector('[aria-pressed=true]') || pop.querySelector('button,a'))?.focus();
}
function headerNav(ctx) {
  const mark=el('span','brand-sign');
  mark.setAttribute('aria-hidden','true');
  mark.innerHTML='<svg viewBox="0 0 40 36" fill="currentColor"><path d="M1 6 9 9 14 21 20 10 26 21 31 9 39 6 27 31 20 20 13 31Z"/><path class="sign-light" d="M15 6 20 1 25 6 20 8.5ZM17 29 20 25 23 29 20 35Z"/><path class="sign-light" d="M1 6 9 9 14 21 13 31ZM39 6 31 9 26 21 27 31Z" opacity=".56"/></svg>';
  const brand = link('brand','#/',mark,el('span','','未境之事'));
  brand.setAttribute('aria-label','未境之事 · 返回首页');
  const region = el('span','region-id',icon('region',15),'英雄联盟国服');
  const nav = el('nav','section-nav'); nav.setAttribute('aria-label','业务导航');
  if (ctx.route !== 'home' && ctx.route !== 'archive') for(const [id,[name]] of Object.entries(sections)) {
    if (activeTheme()==='project' && id==='heroes') continue;
    const a=link('nav-link','#/'+id,name);
    if (phone.matches) a.insertAdjacentHTML('afterbegin',emblem('minimal',nav.childElementCount));
    if(ctx.section===id) a.setAttribute('aria-current','page');
    a.addEventListener('click', e=>{
      if (e.button || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (readRoute().path==='/'+id && main.querySelector('.chapter-view[data-phase="intro"]')) {
        e.preventDefault(); main.querySelector('.chapter-toggle')?.click();
      } else if (phone.matches && readRoute().path==='/'+id) {
        e.preventDefault(); window.scrollTo(0,0);
      }
    });
    nav.append(a);
  }
  if (phone.matches && ctx.route!=='home') {
    const home=link('nav-link nav-home','#/',icon('home',21),'首页');
    home.setAttribute('aria-label','返回首页');
    nav.prepend(home);
  }
  const switcher = btn('theme-trigger','',() => {
    const menu=el('div','theme-menu');
    for (const group of themeGroups) {
      const choices=el('div','theme-option-group',el('span','popover-title',group.label));
      choices.setAttribute('role','group');
      choices.setAttribute('aria-label',group.label);
      menu.append(choices);
      for (const t of group.choices) {
        const b=btn('theme-option','',()=>{
          changeTheme(t.id);
          document.querySelector('.theme-trigger')?.focus();
        });
        b.dataset.previewSkin=t.id;
        b.append(el('i','color-dot dot-'+t.id),el('span','',t.shortName || t.name),t.id===activeTheme() ? icon('check',15) : '');
        b.setAttribute('aria-pressed',String(t.id===activeTheme())); choices.append(b);
      }
    }
    openMenu(switcher,menu);
  });
  switcher.append(icon('theme',16),themeInfo().name,icon('chevron',13));
  switcher.title='切换主题'; switcher.setAttribute('aria-label','切换主题，当前'+themeInfo().name); switcher.setAttribute('aria-expanded','false');
  const audio=headerMusic();
  refreshMusicButton=audio.sync;
  const settings=link('shell-icon settings-link','#/settings',icon('settings')); settings.setAttribute('aria-label','全局设置'); settings.dataset.hint='全局设置';
  if(ctx.route==='settings') settings.setAttribute('aria-current','page');
  const tools=el('div','shell-tools',el('div','tool-wrap',switcher),el('span','tool-line'),audio.cycle,audio.toggle,settings);
  header.replaceChildren(el('div','header-inner',el('div','brand-cluster',brand,region),nav,tools));
}
function makeFooter(ctx) {
  footer.replaceChildren(el('div','footer-inner',el('span','footer-word','UNFINISHED·GG'),
    el('span','footer-account',ctx.profile.regionLabel||ctx.profile.region||'英雄联盟',el('i'),'国服单双排')));
}
function missing() {
  return el('section','missing-state',el('h1','','找不到这条记录'),el('p','','地址可能有误，或当前档案中没有这条记录。'),link('quiet-action','#/',icon('back',15),'返回首页'));
}
async function contents(ctx) {
  if (!ctx.section || (['home','archive','training','matches','heroes'].includes(ctx.route) && ctx.params.length) ||
      (['match','review'].includes(ctx.route) && ctx.params.length!==1)) return missing();
  if (ctx.theme==='project') {
    if (ctx.route==='home' || ctx.route==='archive') {
      const [{projectHome}]=await Promise.all([import('./project/home.js'),projectStyles()]);
      return projectHome(ctx,projectState);
    }
    if (ctx.route!=='settings') {
      const [{projectWorkspace}]=await Promise.all([import('./project/workspace.js'),projectStyles()]);
      const {fragment,body,afterRender}=await projectWorkspace(ctx);
      await renderBusiness(ctx,fragment,body,null,false);
      afterRender?.();
      return fragment;
    }
  }
  if (ctx.route==='settings') {
    const [{renderSettings,sessionControls}] = await Promise.all([
      import('./settings.js'),loadStyle('/src/settings.css'),prepareManagement(ctx),
      projectAvailable()&&projectForms(),ctx.theme==='project'&&projectStyles()
    ]);
    const heading=el('div','settings-mast',link('crumb-back','#'+beforeSettings,icon('back',15),'返回'),el('h1','','全局设置'),sessionControls(ctx));
    const settings=el('div','global-settings',heading,el('div','workspace-body',renderSettings(ctx)));
    // Only the mobile star mast uses the wallpaper. Keep the form mounted on rotation.
    if(ctx.theme==='star')settings.style.setProperty('--star-wall','url("'+imageRows('phone-matches')[0].url+'")');
    return settings;
  }
  await loadStyle('/src/art/home.css');
  if (ctx.route==='home')return renderHome(ctx);
  const fragment=el('div','workspace workspace-'+ctx.section);
  fragment.dataset.skin=ctx.theme;
  const isTop=ctx.route === ctx.section;
  const illustrated=ctx.theme==='arena' || ctx.theme==='dream';
  const starlit=ctx.theme==='star';
  const chapter=(starlit || ctx.theme==='arena') && isTop && !ctx.params.length && Object.hasOwn(sections,ctx.route);
  // In the arena an entirely separate painting belongs to each phase.
  // Request the business illustration only when the section actually opens.
  const scene=chapter && ctx.theme==='arena' ? null : art.renderScene(ctx);
  const headerScene=illustrated || starlit ? null : scene;
  if (starlit) {
    await Promise.all([loadStyle('/src/art/star.css','interior'),loadStyle('/src/art/star-chapter.css','interior')]);
    fragment.classList.add('star-workspace');
    fragment.prepend(scene);
  }
  const [name,cn,en]=sections[ctx.section];
  const head=el('div','section-mast'+(!isTop ? ' detail-mast' : ''),headerScene);
  const crumb=el('div','page-crumb',link('','#/','首页'),el('span','','/'),link('','#/'+ctx.section,name));
  head.append(crumb,el('div','section-motto',el(isTop ? 'h1':'p','motto-cn',cn),el('span','motto-en',en)));
  // The minimal training summary already identifies the active account.
  if (ctx.route!=='training' || !ctx.theme.startsWith('minimal-')) {
    head.append(el('div','mast-account',el('b','','游戏档案'),ctx.account?(ctx.profile.regionLabel||ctx.profile.region)+' · '+ctx.profile.gameName:'尚未同步'));
  }
  fragment.append(head);
  const body=el('div','workspace-body');
  fragment.append(body);
  async function mountBusiness() {
    const arenaTraining=ctx.theme==='arena' && ctx.route==='training';
    await renderBusiness(ctx,fragment,body,scene ?? (arenaTraining ? null : art.renderScene(ctx)),illustrated);
  }
  if (chapter) {
    const arena=ctx.theme==='arena';
    const [{mountChapter},opening]=await Promise.all([
      import('./art/chapter.js'),arena?import('./art/arena-opening.js'):null,
      loadStyle('/src/art/chapter.css','interior'),
      arena&&loadStyle('/src/art/arena-interior.css','interior'),
      arena&&loadStyle('/src/art/arena-opening.css','interior')
    ]);
    const prepareOpening=opening?.mountArenaOpening(ctx,head);
    await mountChapter(ctx,fragment,body,mountBusiness,prepareOpening);
  } else await mountBusiness();
  return fragment;
}

async function renderBusiness(ctx,fragment,body,scene,illustrated) {
  if (ctx.section==='training' || ctx.section==='matches') {
    const [{renderPerformance}] = await Promise.all([import('./performance/pages.js'),loadStyle('/src/performance/pages.css'),
      (ctx.route==='matches'||ctx.route==='training')?prepareManagement(ctx):null]);
    body.append(await renderPerformance(ctx));
  } else {
    const [{renderLibrary}] = await Promise.all([import('./library/pages.js'),loadStyle('/src/library/pages.css')]);
    // Generated diagrams are rendered before a themed workspace is mounted.
    // Pass its reading surface with the request, including for async workers.
    const readingSurface=ctx.route==='review' ? {dream:'twilight',arena:'breach'}[ctx.theme] : undefined;
    body.append(await renderLibrary({...ctx,readingSurface}));
  }
  if (illustrated) {
    try {
      const [composition]=await Promise.all([
        ctx.theme==='arena' ? import('./art/arena-interior.js') : import('./art/dream-interior.js'),
        loadStyle('/src/art/'+ctx.theme+'-interior.css','interior')
      ]);
      const compose = ctx.theme==='arena' ? composition.composeArena : composition.composeDream;
      compose(ctx,fragment,body,scene);
    } catch (error) {
      if(window.wjBoot?.active)throw error;
      // A missing optional skin asset must not take the account's records offline.
      console.warn('未能加载栏目美术',error);
      if(scene)fragment.querySelector('.section-mast')?.prepend(scene);
    }
  }
}
async function render({homeEntry=null,guestMode=false}={}) {
  const token=++generation;
  for(const dialog of document.querySelectorAll('dialog.manage-dialog[open]'))dialog.dispatchEvent(new Event('dismiss-management'));
  dismissMenu?.();
  for (const fn of cleanups) fn();
  cleanups=[];
  let current=readRoute();
  const project = activeTheme()==='project';
  if ((project && current.section==='heroes') || (current.route==='archive' && !project)) {
    history.replaceState(history.state,'','#/');
    current=readRoute();
  }
  if (current.route==='settings' && current.params[0]==='catalog') {
    history.replaceState(history.state,'','#/settings');
    current=readRoute();
  }
  const samePath=current.path===lastPath, y=window.scrollY;
  const previous=readRoute('#'+(main.dataset.path || '/'));
  // Keep the list in reach after visiting a detail, including a return
  // through the browser's own history. Never store the opening in history.
  let returnY=0;
  if (phone.matches && !samePath && current.section===previous.section) {
    if (previous.route===current.section && current.route!==current.section) {
      listPosition={path:previous.path,y};
    } else if (current.path===listPosition?.path) {
      returnY=listPosition.y;
      listPosition=null;
    }
  } else if (!phone.matches || current.section!==previous.section) listPosition=null;
  // Keep a build change at the same point in the purchase order.
  const sameBuild=current.route==='hero' && current.params[1]==='build' &&
    previous.route==='hero' && previous.params[0]===current.params[0] && previous.params[1]==='build';
  const articleTab=route=>route.route==='hero' && (!route.params[1] || route.params[1]==='article');
  const sameNotes=!samePath && articleTab(current) && articleTab(previous) && current.params[0]===previous.params[0];
  const sameLane=!samePath && current.route==='hero' && previous.route==='hero' &&
    current.params[0]===previous.params[0] && current.params[1]==='lane' && previous.params[1]==='lane';
  const sameDirectory=['arena','dream'].includes(activeTheme()) && previous.route==='reviews' && current.route==='reviews' &&
    [previous,current].every(route=>!route.params.length || route.params.join('/')==='insights') && !homeEntry;
  const keepPosition=samePath || sameBuild || sameNotes || sameLane || sameDirectory;
  const buildNav=sameBuild && ['lib-build-roles','lib-build-configs','lib-build-orders']
    .find(group=>document.activeElement?.closest('.'+group));
  if (current.route==='settings' && lastPath && !lastPath.startsWith('/settings')) beforeSettings=lastPath;
  lastPath=current.path;
  applyTheme();
  const ready=[];
  let replacementPath;
  const ctx={...current,theme:activeTheme(),profile:{},account:null,accounts:[],pref,
    waitFor(promise){ready.push(promise);},
    replacePathOnCommit(path){replacementPath=path;},
    guestMode,showOpening:!project&&homeEntry===current.route, enterFromHome,loadStyle,changeTheme,changePreferences:commit,missing,
    onCleanup(fn) {if(token===generation) cleanups.push(fn); else fn();}
  };
  document.body.dataset.route=ctx.route; document.body.dataset.section=ctx.section;
  document.title='未境之事 · '+(sections[ctx.section]?.[0] || (ctx.route==='settings'?'全局设置':ctx.route==='archive'?'战斗档案':'首页'));
  headerNav(ctx); makeFooter(ctx);
  main.setAttribute('aria-busy','true');
  if (!keepPosition) {
    if (!(project && ['home','archive'].includes(current.route))) main.replaceChildren(el('div','route-loading','读取中…'));
    window.scrollTo(0,0);
  }
  try {
    if(current.section!=='home' && current.section!=='archive'){
      // The account and the signed-in role are independent. Opening screens
      // request management data only if the user actually enters the panel.
      await Promise.all([
        connect(ctx,()=>token===generation&&render()),
        ((!ctx.showOpening || !['arena','star'].includes(ctx.theme)) && ['settings','training','matches'].includes(ctx.route))&&prepareManagement(ctx),
        ctx.section!=='settings'&&!project&&loadStyle('/src/art/home.css')
      ]);
      if(token!==generation)return;
      makeFooter(ctx);
    }
    if(window.wjBoot?.active)window.wjBoot.progress(24);
    const page=await contents(ctx);
    await Promise.all(ready);
    if(token!==generation) return;
    // A fallback resolved from async data replaces only the entry we are mounting.
    if(replacementPath && replacementPath!==current.path){
      if(readRoute().path!==current.path)return;
      history.replaceState(history.state,'','#'+replacementPath);
      current=readRoute();
      lastPath=current.path;
    }
    // When only the text changes, keep the decoded foreground in place.
    // A tab change shouldn't turn the lights off and fade the players back in.
    if(sameDirectory || sameLane || ((sameBuild || sameNotes) && ctx.theme==='dream')){
      for(const panel of page.querySelectorAll('.library-margin-art[data-art]')) {
        const old=main.querySelector('.library-margin-art[data-art="'+panel.dataset.art+'"]');
        if(old)panel.replaceWith(old);
      }
      const sky='.dream-interior > :is(.dream-garden-window,.dream-garden-backdrop)';
      const previousSky=main.querySelector(sky);
      if(previousSky&&main.querySelector('[data-backdrop]')?.dataset.backdrop===page.dataset.backdrop)
        page.querySelector(sky)?.replaceWith(previousSky);
    }
    main.replaceChildren(page); main.dataset.path=current.path; main.removeAttribute('aria-busy');
    if(window.wjBoot?.active)await window.wjBoot.show(()=>token===generation);
    if(token!==generation)return;
    if(keepPosition) {
      if(sameNotes) main.querySelector('.lib-single-reading .lib-read-title')?.focus({preventScroll:true});
      if(buildNav) {
        const group=main.querySelector('.'+buildNav);
        (group?.querySelector('[aria-current]') || group?.querySelector('a'))?.focus({preventScroll:true});
      }
      // On narrow screens the note follows the entire opponent picker.
      const reading=sameLane && phone.matches && current.params[3] && current.params[3]!==previous.params[3];
      const note=reading && main.querySelector('.lib-lane-note');
      if(note)note.scrollIntoView({block:'start'});
      else window.scrollTo(0,y);
    }
    else { main.focus({preventScroll:true}); window.scrollTo(0,returnY); }
  } catch(error) {
    if(token!==generation) return;
    console.error('读取页面失败',error);
    if(window.wjBoot?.active){window.wjBoot.fail();return;}
    main.dataset.path=current.path; main.removeAttribute('aria-busy'); main.replaceChildren(el('section','missing-state',el('h1','','页面未能载入'),el('p','','请检查网络连接，然后重新读取。'),btn('quiet-action','重新读取',render),link('quiet-action','#/','返回首页')));
  }
}
document.querySelector('.skip').addEventListener('click',e=>{e.preventDefault();main.focus();});
music.subscribe(()=>refreshMusicButton());
window.addEventListener('hashchange',render);
// A skin choice ends the preview, including earlier entries in this tab.
// Traversing entries with different queries does not always fire hashchange.
window.addEventListener('popstate',()=>{
  if (previewProject || !location.search || !clearProjectPreview()) return;
  requestAnimationFrame(()=>{
    if (readRoute().path!==lastPath) render();
  });
});
let projectEnabled = projectAvailable(), phoneLayout=phone.matches, viewportFrame;
async function updateProjectDisplay() {
  const rotated=phoneLayout!==phone.matches, updated=projectEnabled!==projectAvailable();
  if (!rotated && !updated) return;
  projectEnabled=projectAvailable();
  phoneLayout=phone.matches;
  dismissMenu?.();
  const route=readRoute();
  if (route.route==='settings') {
    // An in-flight render captured the previous theme. Rebuild it with the
    // current screen, but never replace an already mounted form or dialog.
    if (main.hasAttribute('aria-busy') || main.dataset.path!==route.path) return render();
    refreshSettingsTheme(route);
    if (!updated) return;
    const picker=main.querySelector('.skin-groups');
    if (!picker) return;
    const {renderThemePicker}=await import('./settings.js');
    if (!picker.isConnected) return;
    const next=renderThemePicker(activeTheme(),changeTheme);
    const focused=picker.contains(document.activeElement) && document.activeElement.id;
    picker.replaceWith(next);
    if (focused) {
      const successor=document.getElementById(focused) || next.querySelector('[aria-pressed=true]');
      successor?.focus({preventScroll:true});
    }
    return;
  }
  if (!rotated && !previewProject && pref.theme!=='project') return;
  const planner=route.route==='matches' && document.querySelector('dialog.manage-dialog[open]');
  if (planner) {
    // The planner owns an unsaved selection and the current route's callbacks.
    const mounted=generation, skin=document.documentElement.dataset.theme;
    planner.addEventListener('close',()=>{
      if (mounted===generation && skin!==activeTheme()) render();
    },{once:true});
    return;
  }
  render();
}
function viewportChanged(){
  cancelAnimationFrame(viewportFrame);
  viewportFrame=requestAnimationFrame(updateProjectDisplay);
}
if (projectScreen) {
  phone.addEventListener('change',viewportChanged);
  projectScreen.addEventListener('change',viewportChanged);
} else {
  // Keep the host site's own layout change handler on handhelds.
  phone.addEventListener('change',()=>{
    const current=readRoute();
    if (current.route==='settings') {dismissMenu?.();headerNav(current);}
    else render();
  });
}
window.addEventListener('storage',e=>{if(preferenceKey(e)){pref=readPreferences();render();}});
function visibility() { document.documentElement.dataset.hidden=String(document.hidden); }
document.addEventListener('visibilitychange',visibility); visibility();
matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change',applyTheme);
// Warm just the target and one correctly sized painting after sustained intent.
let hintTimer;
for(const event of ['pointerover','focusin']) document.addEventListener(event,e=>{
  const a=e.target.closest?.('a[href^="#/"],button[data-preview-skin]');
  clearTimeout(hintTimer);
  if (!a || phone.matches || document.hidden || !navigator.onLine ||
      navigator.connection?.saveData || /(^|-)2g/.test(navigator.connection?.effectiveType))return;
  const alternate=a.dataset.previewSkin;
  if(alternate===activeTheme())return;
  const dest=alternate?readRoute():readRoute(a.getAttribute('href'));
  if(!dest.section || (!alternate && dest.path===readRoute().path))return;
  const ctx={...dest,theme:alternate||activeTheme(),showOpening:a.matches('.home-entry')};
  hintTimer=setTimeout(()=>{
    if(document.hidden || !a.isConnected)return;
    approach(ctx);
    if(ctx.theme!=='project' && (!alternate||!navigator.connection?.effectiveType||navigator.connection.effectiveType==='4g'))
      art.preloadScene(ctx).catch(()=>{});
  },alternate?300:160);
});
function initialRender() {
  const url=new URL(location.href), card=url.searchParams.get('homeEntry');
  if (!card) return render();
  url.searchParams.delete('homeEntry');
  history.replaceState(history.state,'',url);
  const fromSite=!!document.referrer && new URL(document.referrer).origin===location.origin;
  const {route,params}=readRoute();
  return render({homeEntry:fromSite && card===route && !params.length && Object.hasOwn(sections,route) ? card : null});
}
Promise.resolve(window.wjBoot?.mediaReady).then(initialRender).catch(error=>{console.error('启动失败',error);window.wjBoot?.fail();});
