export {positions} from '../shared/definitions.mjs';
export {metrics,normalized,readSettlement,rankScore} from '../shared/stats.mjs';
export const champions=Object.create(null);
export const signedLP=n=>Number.isFinite(n) ? (n>0?'+':'')+n.toLocaleString('zh-CN',{maximumFractionDigits:1}) : '—';
// Resolve stable match-to-article links against this account's review library.
// A stale ID, draft or general game note is not a completed match review.
export function completedReviews(match,articles) {
  const ids=new Set(match.reviewIds);
  return articles.filter(a=>ids.has(a.id) && a.status==='completed' &&
    (!a.section || a.section==='reviews') && (!a.account || a.account===match.account) &&
    (!Array.isArray(a.matches) || a.matches.some(g=>(typeof g==='string'?g:g?.id)===match.id)));
}
export function matchState(m) {
  return (m.reviewStatus==='已复盘'||m.completedReviews?.length) ? '已复盘' : '待复盘';
}
