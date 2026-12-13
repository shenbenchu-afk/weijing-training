import { phone } from '../mobile/viewport.js';

// The article format is Markdown plus typed fences: svg, mermaid, dot/graphviz,
// chart and rift. Content never gets an executable HTML or SVG context.
const scripts = new Map();
function loadScript(file) {
  if (!scripts.has(file)) {
    const script = document.createElement('script');
    script.src = '/src/library/vendor/' + file;
    scripts.set(file, new Promise((resolve, reject) => {
      script.onload = resolve;
      script.onerror = () => { scripts.delete(file); script.remove(); reject(new Error('阅读组件加载失败')); };
      document.head.append(script);
    }));
  }
  return scripts.get(file);
}

function element(tag, text, cls) {
  const node = document.createElement(tag);
  if (text != null) node.textContent = text;
  if (cls) node.className = cls;
  return node;
}
const svgNS = 'http://www.w3.org/2000/svg';
function shape(tag, attributes, value) {
  const node = document.createElementNS(svgNS, tag);
  for (const [key, val] of Object.entries(attributes)) node.setAttribute(key, val);
  if (value != null) node.textContent = value;
  return node;
}

// Only local or HTTPS article resources can be referenced. SVG documents are
// displayed as images (never object/embed/inline DOM), disabling interactive content.
function safeUrl(value, asImage = false) {
  if (!value) return null;
  try {
    const url = new URL(value, document.baseURI);
    if (url.username || url.password) return null;
    if (url.protocol === 'https:' || (url.origin === location.origin && url.protocol === 'http:')) return url.href;
    if (!asImage && ['mailto:'].includes(url.protocol)) return url.href;
  } catch {}
  return null;
}

// Keep long labels readable even when the diagram itself is wider than the
// phone. Use native scrolling at the enlarged size and keep browser zoom.
function phoneFigure(dialog, bar, content) {
  const view=element('div',null,'lib-figure-view');
  const zoom=element('button','放大');
  zoom.type='button';
  bar.insertBefore(zoom,bar.lastElementChild);
  view.append(content);
  dialog.append(view);
  function toggle(x=.5,y=.5) {
    const expanded=view.classList.toggle('magnified');
    zoom.textContent=expanded?'还原':'放大';
    if (expanded) {
      view.scrollLeft=x*view.scrollWidth-view.clientWidth/2;
      view.scrollTop=y*view.scrollHeight-view.clientHeight/2;
    }
  }
  zoom.addEventListener('click',()=>toggle());
  view.addEventListener('click',event=>{
    const rect=content.getBoundingClientRect();
    toggle((event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height);
  });
  const labels=content.querySelectorAll('title');
  if (labels.length) {
    const facts=element('ul',null,'lib-figure-facts');
    for (const label of labels) facts.append(element('li',label.textContent));
    dialog.append(facts);
  }
}

export function showReaderDialog(title, content, opener, asset) {
  const dialog = element('dialog', null, 'lib-dialog');
  const bar = element('div', null, 'lib-dialog-bar');
  const heading = element('h2', title);
  const close = element('button', '关闭');
  close.type = 'button';
  close.addEventListener('click', () => dialog.close());
  if(asset) {
    const identity=element('div',null,'lib-dialog-identity');
    const icon=element('img');
    if (asset.icon) icon.src=asset.icon;
    icon.alt='';icon.width=48;icon.height=48;
    const copy=element('div');
    copy.append(element('small',asset.category),heading);
    if (asset.icon) identity.append(icon);
    identity.append(copy);
    bar.append(identity,close);
  } else bar.append(heading, close);
  dialog.setAttribute('aria-label', title);
  dialog.append(bar);
  if (!asset && phone.matches) phoneFigure(dialog,bar,content);
  else dialog.append(content);
  // Ownership follows the route. Removing an old page also removes its open modal.
  (opener?.closest('.library-page,.pf-match') || document.body).append(dialog);
  dialog.addEventListener('close', () => {
    dialog.remove();
    if(opener?.isConnected) opener.focus({preventScroll:true});
  }, {once:true});
  dialog.addEventListener('click', e => {
    if (e.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dialog.close();
  });
  dialog.showModal();
}
function zoomable(node, title) {
  const figure = element('figure', null, 'lib-figure');
  const trigger = element('button', null, 'lib-zoom');
  trigger.type = 'button';
  trigger.setAttribute('aria-haspopup','dialog');
  trigger.setAttribute('aria-label', '放大查看' + title);
  trigger.append(node);
  trigger.addEventListener('click', () => showReaderDialog(title, node.cloneNode(true), trigger));
  const caption = element('figcaption', title);
  if (title) figure.append(trigger, caption);
  else figure.append(trigger);
  return figure;
}
const failure = name => element('p', name + '暂时无法显示。请检查图示格式与数据。', 'lib-diagram-error');

// Map the default Graphviz ink and Mermaid nodes to the current reader.
// Explicitly authored SVGs and diagrams with manual colours stay intact.
function flowPalette(surface) {
  const palettes={
    arena:surface==='breach' ? ['#161e37','#283458','#afccff','#fff2e0'] :
      ['#14233d','#213b56','#afcfff','#f2f6ff'],
    dream:document.body.dataset.section==='reviews' && surface!=='twilight' ?
      ['#f9f5fd','#eee3f3','#85619a','#422b58'] : ['#242341','#36345f','#d2b2d8','#fff0e5'],
    project:['#0c171c','#1d343b','#8cd9d1','#f3f7f3'],
    star:['#121f35','#243650','#f3d7a9','#fff5e5'],
    'minimal-light':['#f8fbfa','#f0f5f6','#4c6c6a','#203d40'],
    'minimal-dark':['#192022','#273135','#9fc8c5','#f4f9f8']
  };
  const [paper,fill,edge,text]=palettes[document.documentElement.dataset.theme] || palettes.arena;
  return {paper,fill,edge,text};
}
function svgImage(source, title, palette) {
  const xml = new DOMParser().parseFromString(source, 'image/svg+xml');
  const svg = xml.documentElement;
  if (svg.localName !== 'svg' || xml.querySelector('parsererror') || source.length > 800000) throw Error('SVG 格式错误');
  // Some Mermaid node shapes still emit HTML labels with htmlLabels disabled.
  // Keep their layout boxes and text, never the embedded HTML.
  if (palette) for (const box of svg.querySelectorAll('foreignObject')) {
    for(const br of box.querySelectorAll('br')) br.replaceWith('\n');
    const lines=box.textContent.trim().split(/\n+/).filter(Boolean);
    const width=Number(box.getAttribute('width')), height=Number(box.getAttribute('height'));
    if (!lines.length || !Number.isFinite(width) || !Number.isFinite(height)) continue;
    const text=shape('text',{'text-anchor':'middle',fill:palette.text,'font-size':15,'font-family':'Microsoft YaHei, sans-serif'});
    lines.forEach((line,i)=>text.append(shape('tspan',{x:width/2,y:height/2+5+(i-(lines.length-1)/2)*18},line)));
    box.replaceWith(text);
  }
  // Generated styles are retained for typography and arrows. All remaining
  // rendering occurs within an isolated image with no script/network privileges.
  svg.querySelectorAll('script,foreignObject,image,iframe,object,embed,audio,video,animate,animateTransform,set,discard').forEach(node => node.remove());
  if (!palette) svg.querySelectorAll('style').forEach(node=>node.remove());
  for (const node of [svg, ...svg.querySelectorAll('*')]) {
    for (const a of [...node.attributes]) {
      if (/^on/i.test(a.localName) || (a.localName === 'href' && !a.value.startsWith('#')) ||
          a.localName === 'base' || /(?:javascript:|@import|url\(\s*["']?(?!#)[\w./])/i.test(a.value)) node.removeAttributeNode(a);
    }
  }
  if(palette) {
    const {paper,fill,edge,text}=palette;
    // Mermaid's translucent label backgrounds let arrows bisect the text
    // when its SVG is viewed as a standalone image.
    for (const label of svg.querySelectorAll('.edgeLabel rect.background[width]')) {
      label.style.cssText='fill:'+paper+'!important;opacity:1!important;fill-opacity:1!important;stroke:none';
    }
    const graph=svg.querySelector('g.graph');
    if(graph) {
      const background=graph.querySelector(':scope > polygon');
      if (background?.getAttribute('fill')==='white') background.setAttribute('fill',paper);
      for(const label of graph.querySelectorAll('text')) {
        if(!label.hasAttribute('fill')) label.setAttribute('fill',text);
        label.setAttribute('font-family','Microsoft YaHei UI, sans-serif');
        // Viz measures a Han character as a 0.75em fallback glyph. Match its
        // advance while retaining the node padding and the label's baseline.
        const size=Number(label.getAttribute('font-size'));
        if(size>0 && /[\u3400-\u9fff]/u.test(label.textContent)) label.setAttribute('font-size',String(size*.75));
      }
      for(const node of graph.querySelectorAll('[stroke="black"]')) node.setAttribute('stroke',edge);
      for(const node of graph.querySelectorAll('.node [fill="none"]')) node.setAttribute('fill',fill);
      for(const node of graph.querySelectorAll('.edge [fill="black"]')) node.setAttribute('fill',edge);
    }
  }
  svg.setAttribute('xmlns',svgNS);
  const image = element('img');
  image.alt = title;
  if(palette) {
    image.className='lib-generated-flow';
    image.style.backgroundColor=palette.paper;
  }
  image.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(new XMLSerializer().serializeToString(svg));
  return image;
}

let diagramId = 0;
let diagramQueue = Promise.resolve();
async function flow(type, code, palette) {
  if (code.length > 16000) throw Error('图表过大');
  if (type === 'mermaid') {
    // Article front matter and directives cannot override the reader's policy.
    if (/^\s*---|%%\s*\{|^\s*click\s+/im.test(code)) throw Error('不支持交互图表');
    await loadScript('mermaid.min.js');
    const render = async () => {
      const {paper,fill,edge,text}=palette;
      window.mermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,htmlLabels:false,
        theme:'base',themeVariables:{primaryColor:fill,primaryTextColor:text,primaryBorderColor:edge,
          lineColor:edge,textColor:text,edgeLabelBackground:paper,background:paper},
        flowchart:{htmlLabels:false},maxTextSize:16000,maxEdges:250});
      return (await window.mermaid.render('wjFlow' + (++diagramId), code)).svg;
    };
    const job = diagramQueue.then(render);
    diagramQueue = job.catch(()=>{});
    return svgImage(await job, '流程图', palette);
  }
  return new Promise((resolve,reject) => {
    const worker = new Worker('/src/library/graph-worker.js');
    const stop = () => { clearTimeout(timer); worker.terminate(); };
    const timer = setTimeout(() => { stop(); reject(Error('图表处理超时')); },6000);
    worker.onmessage = e => {
      stop();
      try { if (typeof e.data !== 'string') throw Error('图表格式错误'); resolve(svgImage(e.data,'流程图',palette)); }
      catch (err) { reject(err); }
    };
    worker.onerror = () => { stop(); reject(Error('图表组件加载失败')); };
    worker.postMessage(code);
  });
}

// Riot map coordinates use a lower-left origin. The provided minimap is
// north-up; world y must be inverted when placing an eye or drawing a route.
const withinMap = (x,y) => Number.isFinite(x) && x >= -120 && x <= 14870 && Number.isFinite(y) && y >= -120 && y <= 14980;
export const worldToMap = (x,y) => [(x+120)/14990*100,(14980-y)/15100*100];
function riftMap(data) {
  const map = element('span', null, 'lib-rift');
  const image = element('img');
  image.src='/src/library/media/rift.webp';
  image.alt='召唤师峡谷，蓝方基地在左下，红方基地在右上';
  const layer = shape('svg', {viewBox:'0 0 100 100','aria-hidden':'true'});
  const points = data.route || [];
  const wards = data.wards || [];
  if (!Array.isArray(points) || !Array.isArray(wards) || points.length+wards.length>100 ||
    points.some(p=>!Array.isArray(p) || !withinMap(p[0],p[1])) || wards.some(w=>!w || !withinMap(w.x,w.y))) throw Error('坐标越界');
  const route = points.map(p=>worldToMap(...p));
  if (route.length) {
    layer.append(shape('polyline',{points:route.map(p=>p.join(',')).join(' '),fill:'none',stroke:'#102721','stroke-width':1.9}),
      shape('polyline',{points:route.map(p=>p.join(',')).join(' '),fill:'none',stroke:'#fff2aa','stroke-width':0.9}));
    route.forEach(([cx,cy])=>layer.append(shape('circle',{cx,cy,r:0.95,fill:'#fff',stroke:'#293e37','stroke-width':0.45})));
  }
  const legend=[];
  wards.forEach(w=>{
    const [x,y]=worldToMap(w.x,w.y);
    const marker=shape('path',{d:'M 0 -1.9 L 1.9 0 0 1.9 -1.9 0 Z',transform:'translate('+x+' '+y+')',stroke:'#18392b','stroke-width':0.45,fill:'#80ffab'});
    marker.append(shape('title',{},String(w.name || '眼位')));
    layer.append(marker);legend.push(String(w.name || '眼位'));
  });
  map.append(image,layer);
  map.setAttribute('aria-label',[data.caption || '峡谷视野与路线',...legend].join('，'));
  return zoomable(map,data.caption || '峡谷视野与路线');
}
function dataChart(data) {
  const {labels,values,type='bar',unit=''} = data;
  if (!Array.isArray(labels) || !Array.isArray(values) || !values.length || values.length>60 ||
    values.length!==labels.length || !values.every(Number.isFinite) || !['bar','line'].includes(type)) throw Error('缺少数值');
  const min=Math.min(0,...values), max=Math.max(0,...values), span=(max-min)||1;
  const x=i=>55+((i+0.5)/values.length)*490;
  const y=v=>175-(v-min)/span*135;
  const svg=shape('svg',{viewBox:'0 0 600 210',role:'img','aria-label':data.caption || '数据图表'});
  if (phone.matches && values.length<=3 && labels.every(label=>String(label).length<=6)
    && values.every(value=>(value+String(unit)).length<=6)) svg.classList.add('lib-small-chart');
  svg.append(shape('line',{x1:40,x2:560,y1:y(0),y2:y(0),stroke:'currentColor',opacity:0.28}));
  if(type==='line') svg.append(shape('polyline',{points:values.map((v,i)=>x(i)+','+y(v)).join(' '),fill:'none',stroke:'currentColor','stroke-width':2}));
  values.forEach((v,i)=>{
    const w=Math.min(95,300/values.length);
    const marker=type==='bar'?shape('rect',{x:x(i)-w/2,y:Math.min(y(v),y(0)),width:w,height:Math.abs(y(v)-y(0)),fill:'currentColor',opacity:.65}):
      shape('circle',{cx:x(i),cy:y(v),r:3,fill:'currentColor'});
    marker.append(shape('title',{},labels[i]+' · '+v+unit));svg.append(marker);
    if(values.length<=10) svg.append(shape('text',{x:x(i),y:y(v)-8,'text-anchor':'middle',fill:'currentColor','font-size':12},v+unit),
      shape('text',{x:x(i),y:200,'text-anchor':'middle',fill:'currentColor','font-size':12},String(labels[i]).slice(0,14)));
  });
  return zoomable(svg,data.caption || '数据图表');
}

// Large flow engines are strictly opt-in. Observe each reading position and
// let the launch screen await only the figures actually above the fold.
let graphJobs=Promise.resolve();
function scheduleFlow(place,lang,source,palette,signal) {
  let pending,observer;
  function detach(){
    observer?.disconnect();
    signal?.removeEventListener('abort',detach);
  }
  function load(){
    if(pending||signal?.aborted)return pending;
    detach();
    const render=()=>!signal?.aborted&&flow(lang,source,palette);
    let job;
    if(lang==='mermaid')job=render();
    else{
      // One WebAssembly instance at a time, even for a long technical note.
      job=graphJobs.then(render);
      graphJobs=job.catch(()=>{});
    }
    pending=job.then(async image=>{
      if(signal?.aborted||!image)return;
      await image.decode();
      if(!signal?.aborted)place.replaceWith(zoomable(image,'决策流程图'));
    }).catch(()=>{if(!signal?.aborted)place.replaceWith(failure('流程图'));});
    return pending;
  }
  place.loadDiagram=load;
  if(!('IntersectionObserver'in window)){load();return;}
  if(signal?.aborted)return;
  observer=new IntersectionObserver(entries=>{
    if(entries.some(e=>e.isIntersecting))load();
  },{rootMargin:'80px 0px'});
  observer.observe(place);
  signal?.addEventListener('abort',detach,{once:true});
}

export async function readBody(body, format='markdown', title='', surface,signal) {
  const article=element('div',null,'lib-prose');
  if(format==='text') { article.classList.add('lib-plain'); article.textContent=String(body || ''); return article; }
  await Promise.all([loadScript('markdown-it.min.js'),loadScript('purify.min.js')]);
  const md=window.markdownit({html:true,linkify:false,breaks:false});
  const source=String(body || '');
  // Raw SVG blocks are preserved as isolated pictures. Sanitization still runs
  // over the entire article before any of its content enters the live page.
  const rawSVG=[];
  const markdown=md.render(source);
  const detached=document.createElement('template');
  detached.innerHTML=markdown;
  for (const svg of detached.content.querySelectorAll('svg')) {
    const slot=document.createElement('span');
    slot.setAttribute('data-wj-static-svg',String(rawSVG.length));
    rawSVG.push(new XMLSerializer().serializeToString(svg));
    svg.replaceWith(slot);
  }
  const clean = window.DOMPurify.sanitize(detached.innerHTML,{
    RETURN_DOM_FRAGMENT:true,
    ALLOWED_TAGS:['h1','h2','h3','h4','h5','h6','p','a','ul','ol','li','br','hr','em','strong','s','blockquote','table','thead','tr','th','td','tbody','pre','code','img','span'],
    ALLOWED_ATTR:['href','src','alt','class','colspan','rowspan','start','title','data-wj-static-svg'],ALLOW_DATA_ATTR:false});
  article.append(clean);
  const heading=article.firstElementChild;
  if (title && heading?.matches('h1,h2') && !heading.children.length &&
      heading.textContent.trim()===title.trim()) heading.remove();
  for (const node of article.querySelectorAll('[class]')) {
    if (node.localName!=='code' || !/^language-[\w-]+$/.test(node.className)) node.removeAttribute('class');
  }
  for (const a of article.querySelectorAll('a')) {
    const href=safeUrl(a.getAttribute('href'));
    if (href) { a.href=href; a.rel='noopener noreferrer'; a.target='_blank'; }
    else a.replaceWith(document.createTextNode(a.textContent));
  }
  for (const img of article.querySelectorAll('img')) {
    const url=safeUrl(img.getAttribute('src'),true);
    if (!url) { img.replaceWith(element('span','插图地址不可用')); continue; }
    img.src=url; img.loading='lazy'; img.decoding='async'; img.referrerPolicy='no-referrer';
    const holder=element('span');
    img.replaceWith(holder); const fig=zoomable(img,img.alt || '正文插图'); holder.replaceWith(fig);
    img.addEventListener('error',()=>fig.replaceWith(element('p','插图暂时无法显示。','lib-diagram-error')),{once:true});
  }
  for(const slot of article.querySelectorAll('[data-wj-static-svg]')) {
    const source=rawSVG[Number(slot.dataset.wjStaticSvg)];
    try { if(!source) throw Error(); slot.replaceWith(zoomable(svgImage(source,'正文图示'),'正文图示')); }
    catch { slot.replaceWith(failure('图示')); }
  }
  for (const table of article.querySelectorAll('table')) {
    const wrap=element('div',null,'lib-table-scroll'); table.replaceWith(wrap); wrap.append(table);
  }
  for (const pre of article.querySelectorAll('pre')) {
    const code=pre.querySelector('code'), lang=code?.className.match(/^language-(\S+)$/)?.[1]?.toLowerCase();
    if(['plantuml','puml','vega','vega-lite','d2','gantt'].includes(lang)) {
      pre.replaceWith(element('p','此阅读器暂未支持 '+lang+' 图示。','lib-diagram-error'));
      continue;
    }
    if(!['svg','mermaid','dot','graphviz','chart','rift'].includes(lang)) continue;
    try {
      const source=code.textContent;
      if (lang==='rift') pre.replaceWith(riftMap(JSON.parse(source)));
      else if(lang==='chart') pre.replaceWith(dataChart(JSON.parse(source)));
      else if(lang==='svg') pre.replaceWith(zoomable(svgImage(source,'正文图示'),'正文图示'));
      else {
        const place=element('p','正在排版流程图…','lib-diagram-placeholder');
        pre.replaceWith(place);
        scheduleFlow(place,lang,source,flowPalette(surface),signal);
      }
    } catch { pre.replaceWith(failure('图示')); }
  }
  return article;
}
