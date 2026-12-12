export function el(tag,cls,text) {
  const node=document.createElement(tag);
  if (cls) node.className=cls;
  if (text!==undefined && text!==null) node.textContent=text;
  return node;
}
export function svg(tag,attrs={},text) {
  const node=document.createElementNS('http://www.w3.org/2000/svg',tag);
  for (const [name,value] of Object.entries(attrs)) node.setAttribute(name,value);
  if (text!==undefined) node.textContent=text;
  return node;
}
export function group(cls,...nodes) {
  const box=el('div',cls);box.append(...nodes);return box;
}
export function panel(cls,title,action) {
  const node=el('section','pf-panel '+cls);
  const header=el('header','pf-heading'); header.append(el('h2','',title));
  if (action) header.append(action);
  node.append(header);return node;
}
export function choice(caption,values,value,onChange) {
  const label=el('label','pf-choice');
  label.append(el('span','pf-field-name',caption));
  const select=el('select');
  select.setAttribute('aria-label',caption);
  for (const [id,title] of values) {
    const option=el('option','',title);option.value=id;select.append(option);
  }
  select.value=value;
  select.addEventListener('change',()=>onChange(select.value));
  label.append(select);return label;
}
export function readLink(path,label,cls='') {
  const a=el('a',cls,label);a.href='#'+path;return a;
}
export function imageIcon(url,name,size,cls='') {
  const holder=el('span','pf-icon '+cls);
  holder.style.setProperty('--size',size+'px');
  holder.title=name;
  if (url) {
    const image=new Image(size,size);
    image.loading='lazy'; image.decoding='async'; image.alt=name; image.src=url;
    image.addEventListener('error',()=>holder.replaceChildren(el('span','pf-icon-fallback',name.slice(0,1))),{once:true});
    holder.append(image);
  } else holder.append(el('span','pf-icon-fallback',name ? name.slice(0,1):'—'));
  return holder;
}
export function empty(text,link) {
  const box=el('p','pf-empty',text);
  if(link) box.append(' ',link);
  return box;
}
const dates=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit'});
export function stamp(iso,compact=false) {
  const dt=new Date(iso);
  if (!Number.isFinite(dt.getTime())) return '—';
  const label=dates.format(dt);
  return compact ? label.slice(5) : label;
}
export function duration(seconds) {
  return Number.isFinite(seconds)?Math.floor(seconds/60)+'′'+String(seconds%60).padStart(2,'0')+'″':'—';
}
export function shown(value,places=0,suffix='') {
  return Number.isFinite(value)?value.toLocaleString('zh-CN',{minimumFractionDigits:places,maximumFractionDigits:places})+suffix:'—';
}
export function rankText(s) { return s ? [s.rank,s.division].filter(Boolean).join(' ') : '暂无快照'; }
export function makeTable(headers,rows) {
  const table=el('table','pf-table');
  const head=table.createTHead().insertRow();
  for(const h of headers){const th=el('th','',h); th.scope='col';head.append(th);}
  const body=table.createTBody();
  for (const row of rows) {
    const tr=body.insertRow();
    for (const val of row) { const td=tr.insertCell();td.append(val instanceof Node?val:String(val??'—')); }
  }
  return group('pf-table-wrap',table);
}
