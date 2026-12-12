import {loadCatalog} from '../library/catalog.js';

export async function renderPerformance(ctx) {
  if(ctx.route==='training') {
    const skin=ctx.theme, load=path=>ctx.loadStyle('/src/performance/'+path,'interior');
    const art=skin==='arena'?import('./training-arena-art.js').then(m=>m.decorateArenaTraining)
      :skin==='dream'?import('./training-dream-art.js').then(m=>m.decorateDreamTraining):null;
    // Load in cascade order even when changing skins on an already mounted page.
    const sheets=Promise.all([load('training.css'),skin==='dream'?undefined:
      load(skin==='arena'?'training-arena.css':'training-star-minimal.css')]);
    const [{training},options,decorate]=await Promise.all([
      import('./training.js'),loadCatalog('champion'),art,sheets
    ]);
    return training(ctx,options,decorate);
  }
  const [{records,registerChampionNames,matchDetail},rows]=await Promise.all([
    import('./records.js'),loadCatalog('champion'),ctx.loadStyle('/src/performance/record-sheets.css','interior')
  ]);
  registerChampionNames(rows);
  if(ctx.route==='matches') return records(ctx);
  const catalog=Promise.all(['rune','item','spell'].map(async kind=>{
    const list=await loadCatalog(kind);
    return [kind,new Map(list.map(row=>[String(row.id),row]))];
  }));
  const [entries,reviews,match]=await Promise.all([
    catalog,ctx.library.listArticles(ctx.account,'reviews',{matchId:ctx.params[0]}),
    ctx.api.match(ctx.params[0]),ctx.loadStyle('/src/library/previews.css','interior')
  ]);
  return matchDetail(ctx,Object.fromEntries(entries),reviews,match);
}
