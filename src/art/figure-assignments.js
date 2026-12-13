import {ROLE_NAMES} from '../shared/definitions.mjs';
// Each entry represents one source illustration, one functional view and one position.
// Shared backgrounds, equipment icons and portraits used to identify a hero
// are not decorative character illustrations.
const entries = [
  ['arena','首页','/','home','arena-home'],
  ['arena','06','/training','opening','arena-training-figure'],
  ['arena','07','/training','training-left','arena-training'],
  ['arena','08','/training','training-right','arena-orbs-overhead'],
  ['arena','11','/matches','opening','arena-matches-figure'],
  ['arena','16','/matches','main','arena-matches','left'],
  ['arena','12','/match/:id','main','arena-match','left'],
  ['arena','1000051440','/reviews','opening','arena-reviews-figure'],
  ['arena','09','/reviews','main','arena-review-duo','left'],
  ['arena','13','/reviews','companion','arena-training-knight-full','right'],
  ['arena','02','/review/:id','main','arena-chain-full','left'],
  ['arena','14','/review/:id','companion','arena-elements-full','right'],
  ['arena','15','/heroes','opening','arena-heroes-figure'],
  ['arena','04','/heroes','main','arena-heroes','left'],
  ['arena','01','/hero/:id/lane','main','arena-lane','left'],
  ['arena','05','/hero/:id','main','arena-review','left'],
  ['arena','03','/hero/:id/build','main','arena-blade-full','left'],

  ['dream','首页','/','home','dream-home-restored'],
  ['dream','玩偶','/','mascot','doll-body'],
  ['dream','02','/training','main','dream-training'],
  ['dream','06','/training','training-left','dream-insights'],
  ['dream','14','/training','training-right','dream-profile'],
  ['dream','13','/matches','main','dream-matches','left'],
  ['dream','07','/match/:id','main','dream-match','left'],
  ['dream','11','/reviews','main','dream-reviews','left'],
  ['dream','15','/reviews','companion','dream-settings','right'],
  ['dream','03','/reviews/insights','main','dream-review','left'],
  ['dream','01','/review/:id','main','dream-study','left'],
  ['dream','08','/heroes','main','dream-heroes','left'],
  ['dream','04','/hero/:id/lane','main','dream-lane','left'],
  ['dream','09','/hero/:id/lane/:opponent','main','dream-opponent','left'],
  ['dream','12','/hero/:id','main','dream-build','left'],
  ['dream','1000051506','/hero/:id','companion','dream-diana','right'],
  ['dream','05','/hero/:id/build','main','dream-article','left'],
  ['dream','10','/hero/:id/build','companion','dream-catalog','right']
];
export const figureAssignments=Object.freeze(entries.map(([theme,id,path,slot,key,side])=>
  Object.freeze({theme,id,path,slot,key,side})
));
const pages=new Map();
for(const row of figureAssignments){
  const address=row.theme+row.path;
  if(!pages.has(address))pages.set(address,new Map());
  if(pages.get(address).has(row.slot))throw new Error('重复的立绘位置 '+address+' '+row.slot);
  pages.get(address).set(row.slot,row);
}
// Art is keyed by screen, never by the id, index or title of a record. The
// same resolver is used for preloading, rendering and the artwork inventory.
function figurePath({theme,route,params=[]}) {
  if(route==='home')return '/';
  if(route==='review' || route==='match')return params.length===1 ? '/'+route+'/:id' : null;
  // Both lists are tabs on the same finals stage, including an empty list.
  if(theme==='arena' && route==='reviews' && params.length===1 && params[0]==='insights')return '/reviews';
  if(route==='hero') {
    const [,tab='article',record]=params;
    if(tab==='build')return '/hero/:id/build';
    if(tab==='lane'){
      const opponent=Object.hasOwn(ROLE_NAMES,record)?params[3]:record;
      return theme==='dream' && opponent ? '/hero/:id/lane/:opponent' : '/hero/:id/lane';
    }
    if(tab==='article')return '/hero/:id';
  }
  return '/'+[route,...params].join('/');
}
export function assignedFigure(ctx,slot='main') {
  return pages.get(ctx.theme+figurePath(ctx))?.get(slot) || null;
}
