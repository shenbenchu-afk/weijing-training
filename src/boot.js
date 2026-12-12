// The launch surface owns the first document only. No progress timers or website-wide downloads.
(() => {
  const root=document.documentElement;
  const version=document.querySelector('meta[name="wj-build"]').content;
  const phone=matchMedia('(max-width: 899.98px), (pointer: coarse) and (max-width: 1024px) and (max-height: 540px)');
  const small=phone.matches;
  const frame=()=>new Promise(resolve=>requestAnimationFrame(resolve));
  let current,mode='cold',failed=false,slow=false,shown=false,value=0,screen,bar,retry;
  let visited;
  try{
    const pref=JSON.parse(localStorage.getItem('unfinished.v3.preferences'));
    if(['arena','dream','star','minimal-light','minimal-dark'].includes(pref?.theme))root.dataset.theme=pref.theme;
    if(pref?.reduceMotion)root.dataset.motion='reduced';
  }catch{}
  const theme=root.dataset.theme
  const parts=location.hash.slice(2).split('/')
  const page=['training','matches','match','reviews','review','hero','heroes','settings'].includes(parts[0])?parts[0]:'home'
  const detail=page==='hero'&&['build','lane'].includes(parts[2])?parts[2]:page==='reviews'&&parts[1]==='insights'?'insights':''
  // Store only a viewport category, template name and public asset keys.
  current='wj.first.'+[theme,small?'phone':'wide',page,detail].join('.')
  try{visited=JSON.parse(localStorage.getItem(current))}catch{}
  async function warm(){
    if(visited?.version!==version)return false
    if(Array.isArray(visited.http)&&visited.http.length>0&&visited.http.length<=120){
      // On a plain LAN origin there is no worker. Validate the browser HTTP cache
      // without issuing any network request or probing a business endpoint.
      const checks=await Promise.all(visited.http.map(async path=>{
        const url=new URL(path,location.href)
        if(url.origin!==location.origin||!/^\/(bundle|public\/assets|src)\//.test(url.pathname))return false
        const r=await fetch(url,{cache:'only-if-cached',mode:'same-origin',redirect:'error',credentials:'omit'})
        r.body?.cancel().catch(()=>{})
        return r.ok
      }))
      return checks.every(Boolean)
    }
    if(!navigator.serviceWorker?.controller||!window.isSecureContext||!('caches' in window)||
       !Array.isArray(visited.keys)||!visited.keys.length||visited.keys.length>128)return false
    const cache=await caches.open('weijing-public-v1')
    const actual=await Promise.all(visited.keys.map(key=>{
      if(typeof key!=='string'||!/^\/(?!\/)[^?]*\?__wj=[0-9a-f]{32}$/.test(key))return false
      return cache.keys(key).then(rows=>rows.length>0)
    }))
    return actual.every(Boolean)
  }
  if(visited?.version===version)mode=null
  const probe=Promise.race([warm().catch(()=>false),new Promise(resolve=>setTimeout(()=>resolve(false),750))])
    .then(hit=>{mode=hit?'warm':'cold';message()})
  function mobileStyles(){
    if(!phone.matches)return
    const link=document.querySelector('link[data-layer="mobile"]')
    if(link&&!link.hasAttribute('href'))link.href=link.dataset.href
  }
  function hint(href,as,attributes={}){
    const link=Object.assign(document.createElement('link'),{rel:'preload',as,href},attributes)
    document.head.append(link)
  }
  // Reuse the same responsive candidates and sizes as the real first screen.
  function picture(rows,sizes){
    if(!rows?.length||!('imageSrcset' in HTMLLinkElement.prototype))return
    hint(rows[0].url,'image',{imageSrcset:rows.map(r=>r.url+' '+r.w+'w').join(', '),imageSizes:sizes,fetchPriority:'high'})
  }
  const section=({match:'matches',review:'reviews',hero:'heroes'})[page]||page
  const art=['arena','dream','star'].includes(theme)
  const style=name=>hint('/src/'+name+'.css','style')
  const font=name=>hint('/public/assets/fonts/'+name+'.woff2','font',{type:'font/woff2',crossOrigin:'anonymous'})
  const modules=WJ_MODULES
  function chunks(which,kind,chapter,opening=false){
    if(which==='settings')return modules.settings
    if(which==='home')return []
    const groups=[]
    if(chapter&&['arena','star'].includes(kind)){
      groups.push('art/chapter')
      if(kind==='arena')groups.push('art/arena-opening')
    }
    if(!opening){
      if(kind==='arena'||kind==='dream')groups.push('art/'+kind+'-interior')
      if(['training','matches'].includes(which)){
        groups.push('performance/pages',which==='training'?'performance/training':'performance/records')
        if(which==='training'&&['arena','dream'].includes(kind))groups.push('performance/training-'+kind+'-art')
      }else groups.push('library/pages')
    }
    return [...new Set(groups.flatMap(key=>modules[key]||[]))]
  }
  function hints(){
    const chapter=section===page&&!parts[1]
    const opening=chapter&&['star','arena'].includes(theme)&&location.search.includes('homeEntry=')
    for(const script of chunks(section,theme,chapter,opening))hint(script,'script',{rel:'modulepreload'})
    if(chapter&&['arena','star'].includes(theme)&&!['settings','home'].includes(page)){
      style('art/chapter')
      if(theme==='arena')style('art/arena-opening')
    }
    if(!opening&&['training','matches','settings'].includes(page))style('management/management')
    if(!opening&&theme==='arena'&&['training','heroes','reviews'].includes(page)){
      hint('/public/assets/scenery/arena-stage-finals-hall'+(matchMedia('(max-width: 960px)').matches?'-960':'')+'.webp','image')
    }
    font('noto-sans-sc-ui')
    if(art)font(theme==='star'?'noto-serif-star':'zcool-'+theme)
    if(page==='settings')style('settings')
    else{
      style('art/home')
      if(theme==='star')style('art/star')
      if(page==='home'){
        if(theme==='arena'||theme==='dream')style('art/'+theme+'-home')
        const photos=WJ_HOME_ART
        if(theme==='arena'||theme==='dream'){
          const path='/public/assets/scenery/'+(theme==='arena'?'arena-stage-finals':'dream-garden')
          picture([{url:path+'-960.webp',w:960},{url:path+'.webp',w:1672}],'100vw')
          picture(photos[theme],theme==='arena'?'(max-width: 899.98px) min(100vw, 560px), min(57vw, 1540px)':'clamp(242px, min(26.8vw, 51svh), 704px)')
        }
        if(theme==='star')picture(small?photos.phone:photos.star,small?'100vw':'max(100vw, calc((100svh - 110px) * 1.78))')
      }else if(!opening){
        if(art)style(theme==='star'?'art/star-chapter':'art/'+theme+'-interior')
        if(['training','matches'].includes(section))style('performance/pages')
        else style('library/pages')
        if(section==='training'){
          style('performance/training')
          if(theme!=='dream')style(theme==='arena'?'performance/training-arena':'performance/training-star-minimal')
        }else if(section==='matches')style('performance/record-sheets')
      }
    }
    if(small)style('mobile/mobile')
  }
  // Check the prior visit before a speculative image request can fill a missing entry.
  if(mode)hints();else probe.then(hints);
  function progress(n){
    value=Math.max(value,Math.round(n));
    if(!bar)return;
    bar.style.setProperty('--fraction',value+'%');
    bar.setAttribute('aria-valuenow',String(value));
  }
  function message(){
    if(!screen)return;
    if(!failed&&!slow&&!mode){screen.querySelector('.wj-status').hidden=true;return;}
    screen.querySelector('.wj-status').hidden=false;
    screen.dataset.mode=failed?'error':slow?'slow':mode;
    const state=document.querySelector('#wj-state'),tip=document.querySelector('#wj-tip');
    state.textContent=failed?'未能完成加载':slow?'当前加载时间较长，请耐心等待。':mode==='cold'?'首次加载中':'加载中，请稍候。';
    tip.textContent=failed?'请检查网络连接，重新加载此页面。':!slow&&mode==='cold'?'首次加载可能耗时较长，请耐心等待。':'';
    retry.hidden=!failed;
    document.getElementById('wj-home').hidden=!failed||!location.hash.slice(2);
    if(failed)retry.focus({preventScroll:true});
  }
  const longWait=setTimeout(()=>{slow=true;message();},6500);
  const timeout=setTimeout(fail,60000);
  function finish(){
    clearTimeout(longWait);clearTimeout(timeout);
    window.removeEventListener('error',assetError,true);
  }
  function fail(){
    if(shown||failed)return;
    failed=true;
    finish();
    try{localStorage.removeItem(current);}catch{}
    message();
  }
  function assetError({target}){
    if(target?.matches?.('script[data-app],link[rel=stylesheet]')&&(!target.media||matchMedia(target.media).matches))fail();
  }
  window.addEventListener('error',assetError,true);
  function init(){
    if(screen || !document.getElementById('wj-start'))return;
    mobileStyles();
    phone.addEventListener('change',mobileStyles);
    screen=document.getElementById('wj-start');
    bar=screen.querySelector('[role=progressbar]');
    retry=document.getElementById('wj-again');
    retry.href=location.href;
    retry.onclick=e=>{e.preventDefault();location.reload();};
    document.getElementById('wj-home').onclick=e=>{e.preventDefault();history.replaceState(null,'','/');location.reload();};
    message();
    progress(8);
  }
  document.addEventListener('readystatechange',init);
  function visible(el){
    const r=el.getBoundingClientRect();
    return r.width>0 && r.height>0 && r.bottom>0 && r.top<innerHeight && r.right>0 && r.left<innerWidth &&
      getComputedStyle(el).visibility!=='hidden';
  }
  async function decoded(image){
    if(image.loading==='lazy')image.loading='eager';
    try{await image.decode();}
    catch{
      if(!image.complete)await image.decode();
      if(!image.naturalWidth)throw Error('绘画未能解码');
    }
    if(image.classList.contains('paint'))image.classList.add('paint-ready');
    if(image.closest('.arena-opening'))image.classList.add('ao-ready');
  }
  function stylesReady(){
    const list=[...document.querySelectorAll('link[rel="stylesheet"][href]')].filter(el=>!el.media||matchMedia(el.media).matches);
    return Promise.all(list.filter(item=>!item.sheet).map(item=>new Promise((resolve,reject)=>{
      item.addEventListener('load',resolve,{once:true});
      item.addEventListener('error',reject,{once:true});
    })));
  }
  async function fonts(){
    if(!document.fonts)return;
    await document.fonts.ready;
    if([...document.fonts].some(f=>f.status==='error'))throw Error('字体读取失败');
  }
  function backgroundList(elements){
    const urls=new Set();
    for(const el of elements){
      if(!(el instanceof HTMLElement)||!visible(el))continue;
      for(const pseudo of [null,'::before','::after']){
        const paint=getComputedStyle(el,pseudo);
        if(pseudo && (paint.content==='none'||paint.content==='normal'||paint.display==='none'))continue;
        for(const fill of [paint.backgroundImage,paint.maskImage]){
          if(!fill||!fill.includes('url('))continue;
          for(const [,url] of fill.matchAll(/url\("([^"]+)"\)/g)){
            if(!url.startsWith(location.origin+'/')||url.includes('#'))continue;
            urls.add(url);
          }
        }
      }
    }
    return urls;
  }
  async function show(isCurrent){
    init();
    if(shown||failed||!screen||!isCurrent())return;
    progress(32);
    await stylesReady();
    await frame();
    if(!isCurrent())return;
    const diagrams=[...document.querySelectorAll('.lib-diagram-placeholder')].filter(visible);
    if(diagrams.length){
      await Promise.all(diagrams.map(node=>node.loadDiagram?.()));
      await frame();
      if(!isCurrent()||failed)return;
    }
    const images=[...document.images].filter(el=>el.currentSrc||el.src||el.srcset)
      .filter(el=>visible(el)||el.matches('.arena-environment, .star-wallpaper, .ao-environment'));
    const files=new Set(images.map(el=>el.currentSrc||el.src).filter(Boolean));
    const bg=backgroundList(document.querySelectorAll('body, #header, #main, #main *:not(svg *,option,td,th,tr), #footer'));
    const tasks=[...images.map(decoded),fonts(),probe];
    for(const url of bg){
      if(files.has(url))continue;
      const image=new Image();
      image.src=url;
      files.add(url);tasks.push(decoded(image));
    }
    let done=0;
    progress(40);
    await Promise.all(tasks.map(async p=>{
      await p;
      if(isCurrent()&&!failed)progress(40+55*(++done/tasks.length));
    }));
    if(!isCurrent()||failed)return;
    await frame();
    progress(100);
    await frame();
    if(!isCurrent()||failed)return;
    shown=true;
    finish();
    root.dataset.boot='ready';
    for(const el of document.querySelectorAll('body > [inert]'))el.inert=false;
    const clean=()=>{screen?.remove();screen=null;bar=null;retry=null;delete root.dataset.boot;};
    if(root.dataset.motion==='reduced')clean();
    else{
      screen.addEventListener('transitionend',event=>{if(event.target===screen)clean();});
      setTimeout(clean,520);
    }
    performance.mark('wj-first-screen');
    window.dispatchEvent(new Event('wj-ready'));
  }
  window.wjBoot={version,chunks,httpCache:!!visited?.http,entryKey:current,get cacheHit(){return mode==='warm';},get active(){return !shown;},progress,show,fail};
})();
