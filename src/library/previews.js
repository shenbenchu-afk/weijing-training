import { CATALOG_SOURCE, CATALOG_VERSION } from './catalog.js';
import { showReaderDialog } from './reader.js';
import { el } from '../ui.js';
import { phone } from '../mobile/viewport.js';

// Keep catalog records out of the DOM. Every route owns one preview surface.
const assets = new WeakMap();
let nextId = 0;

export function describeAsset(button, row, category) {
  button.dataset.assetPreview = '';
  const [paragraph = ''] = (row.description || '').split(/\n\s*\n/);
  const text = paragraph.trim().replace(/\s*\n\s*/g, ' · ');
  const [attribute] = Object.entries(row.details || {});
  assets.set(button, {
    row, category, name:row.name,
    summary:text.length > 96 ? text.slice(0, 95) + '…' : text,
    meta:attribute ? category + ' · ' + attribute.join(' ') : category
  });
}

// The build sheet and the match scoreboard use the same catalog and dialog.
export function showAssetDetails(opener) {
  const {row,category}=assets.get(opener);
  const body=el('div','lib-item-detail');
  const attrs=el('dl','lib-attrs');
  for (const [key,value] of Object.entries(row.details || {})) {
    attrs.append(el('dt','',key),el('dd','',value));
  }
  body.append(el('p','lib-asset-description',row.description || '当前版本没有提供属性说明。'),
    attrs,el('p','lib-metadata','版本 '+CATALOG_VERSION+'  ·  '+CATALOG_SOURCE));
  const image=opener.matches('img') ? opener : opener.querySelector('img');
  showReaderDialog(row.name,body,opener,{icon:image?.src,category});
}

// Scoreboard icons already support roving focus with the arrow keys. Keep
// that grouping and add a tap/Enter action even on browsers without popovers.
function bindMatchDetails(page) {
  const icons=page.querySelectorAll('[data-asset-preview]');
  for (const icon of icons) {
    icon.setAttribute('role','button');
    icon.setAttribute('aria-haspopup','dialog');
  }
  function activate(event) {
    const icon=event.target.closest('[data-asset-preview]');
    if (!assets.has(icon)) return;
    if (event.type==='keydown' && (event.repeat || !['Enter',' '].includes(event.key))) return;
    event.preventDefault();
    showAssetDetails(icon);
  }
  page.addEventListener('click',activate);
  page.addEventListener('keydown',activate);
}

export function bindAssetPreviews(page, onCleanup) {
  if (phone.matches) {
    if (page.classList.contains('pf-match')) bindMatchDetails(page);
    return;
  }
  const tip = document.createElement('div');
  if (typeof tip.showPopover !== 'function') return;
  tip.id = 'lib-preview-' + ++nextId;
  tip.className = 'lib-asset-preview';
  tip.setAttribute('popover', 'manual');
  tip.setAttribute('role', 'tooltip');
  const name = document.createElement('strong');
  const summary = document.createElement('span');
  const meta = document.createElement('small');
  tip.append(name, summary, meta);
  page.append(tip);
  let anchor, timer, originalTitle, viewportEvents, pausedHover = false;
  const events = new AbortController();
  const {signal} = events;

  function clear() {
    clearTimeout(timer);
    if (!anchor) return;
    viewportEvents.abort();
    anchor.title = originalTitle;
    anchor.removeAttribute('aria-describedby');
    if (tip.matches(':popover-open')) tip.hidePopover();
    anchor = null;
  }
  function open() {
    if (!anchor?.isConnected || page.querySelector('dialog[open]')) return clear();
    const rect = anchor.getBoundingClientRect();
    if (rect.bottom <= 0 || rect.top >= document.documentElement.clientHeight) return clear();
    const record = assets.get(anchor);
    name.textContent = record.name;
    summary.textContent = record.summary;
    meta.textContent = record.meta;
    tip.showPopover();
    const margin = 10;
    const below = rect.bottom + margin;
    const above = rect.top - tip.offsetHeight - margin;
    const maxLeft = document.documentElement.clientWidth - tip.offsetWidth - margin;
    const maxTop = document.documentElement.clientHeight - tip.offsetHeight - margin;
    const top = below <= maxTop || above < margin ? Math.min(below, maxTop) : above;
    tip.style.left = Math.max(margin, Math.min(rect.left, maxLeft)) + 'px';
    tip.style.top = Math.max(margin, top) + 'px';
    anchor.setAttribute('aria-describedby', tip.id);
  }
  function select(target, delay) {
    clearTimeout(timer);
    if (target === anchor && tip.matches(':popover-open')) return;
    if (target !== anchor) {
      clear();
      anchor = target;
      originalTitle = target.title;
      target.removeAttribute('title');
      viewportEvents = new AbortController();
      const scope = {signal:viewportEvents.signal};
      window.addEventListener('keydown', dismissOnEscape, scope);
      window.addEventListener('scroll', dismissOnScroll, {...scope,capture:true,passive:true});
      window.addEventListener('resize', clear, scope);
    }
    timer = setTimeout(open, delay);
  }
  function pointAt(event) {
    if (event.pointerType === 'touch' || pausedHover) return;
    const target = event.target.closest('[data-asset-preview]');
    if (assets.has(target)) select(target, 240);
    else if (tip.contains(event.target)) clearTimeout(timer);
  }
  page.addEventListener('pointerover', pointAt, {signal});
  page.addEventListener('pointermove', event => {
    if (!pausedHover || (!event.movementX && !event.movementY)) return;
    pausedHover = false;
    pointAt(event);
  }, {signal});
  page.addEventListener('pointerout', event => {
    if (!anchor || (!tip.contains(event.target) && !anchor.contains(event.target))) return;
    if (anchor.contains(event.relatedTarget) || tip.contains(event.relatedTarget)) return;
    clearTimeout(timer);
    timer = setTimeout(clear, 180);
  }, {signal});
  page.addEventListener('focusin', event => {
    if (event.relatedTarget?.closest('dialog')) return;
    if (assets.has(event.target) && event.target.matches(':focus-visible')) select(event.target, 0);
  }, {signal});
  page.addEventListener('focusout', event => { if (event.target === anchor) clear(); }, {signal});
  page.addEventListener('click', clear, {signal,capture:true});
  function dismissOnEscape(event) {
    if (event.key !== 'Escape') return;
    // Closing a preview can expose a different icon under a stationary mouse.
    pausedHover = true;
    clear();
  }
  // Scrolling a newly hovered/focused target into view can deliver its scroll
  // event after pointerover. Pending previews measure the final anchor position.
  function dismissOnScroll() {
    if (tip.matches(':popover-open')) {
      pausedHover = true;
      clear();
    }
  }
  onCleanup?.(() => { events.abort(); clear(); });
}
