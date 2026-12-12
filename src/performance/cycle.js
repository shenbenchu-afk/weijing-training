// A cycle references three fixed positions in formal history. There are no
// review flags or dates here. Both are read from the current records.
export const CYCLE_SIZE=3;
export const MAX_ROUND=999999;
export function emptyPlan(round=1) {
  return {round,matchIds:Array(CYCLE_SIZE).fill(null),revision:0};
}
export function validatePlan({round,matchIds,revision}={},available) {
  if(!Number.isSafeInteger(round)||round<1||round>MAX_ROUND)throw new TypeError('轮次请输入 1 至 999999 的整数。');
  if(!Number.isSafeInteger(revision)||revision<0)throw new TypeError('请重新读取当前训练安排。');
  if(!Array.isArray(matchIds)||matchIds.length!==CYCLE_SIZE)throw new TypeError('每轮训练有三个位置。');
  const selected=new Set();
  for(const id of matchIds){
    if(id===null)continue;
    if(typeof id!=='string'||!id.trim()||(available&&!available.has(id)))throw new TypeError('请从当前档案的正式战绩中选择对局。');
    if(selected.has(id))throw new TypeError('同一场对局不能重复选择。');
    selected.add(id);
  }
  return {round,matchIds:[...matchIds],revision};
}
export function trainingCycle(history,plan=emptyPlan()) {
  const selected=validatePlan(plan);
  const byId=new Map(history.map(m=>[m.id,m]));
  const slots=selected.matchIds.map(id=>byId.get(id)??null);
  return {...selected,slots,filled:slots.filter(Boolean).length,
    reviewed:slots.filter(m=>m?.reviewStatus==='已复盘'||m?.completedReviews?.length).length};
}
