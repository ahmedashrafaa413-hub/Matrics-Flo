// Advisory only. Targets and evidence must be supplied by the workspace.
const n = v => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
const positive = v => n(v) > 0;
const clamp = v => Math.round(Math.max(0, Math.min(100,v)));
export function adEfficiency(row, targets) {
  const {spend,revenue,purchases} = row || {};
  if (row?.data_status !== "complete" || !positive(spend) || n(revenue) === null || n(purchases) === null || !positive(targets?.roas) || !positive(targets?.cpa) || row.currency !== targets.currency || !row.currency)
    return {score:null, recommendation:"insufficient_data"};
  const roas = revenue/spend, cpa = purchases > 0 ? spend/purchases : null;
  if (spend < targets.cpa || purchases < 3) return {score:null,roas,cpa,recommendation:spend >= 3*targets.cpa && purchases === 0 ? "review_no_conversions" : "collect_data"};
  const score = clamp(50*Math.min(1,roas/targets.roas)+50*Math.min(1,targets.cpa/cpa));
  return {score,roas,cpa,recommendation:roas>=targets.roas && cpa<=targets.cpa ? "review_scale" : "review_optimization"};
}
export function mediaBuyingOps(checks) {
  const keys=["tracking_verified","attribution_verified","budget_reviewed","naming_verified","creative_reviewed","account_access_verified"];
  const known=keys.filter(k=>typeof checks?.[k]==="boolean");
  return {score:known.length===keys.length?clamp(100*known.filter(k=>checks[k]).length/keys.length):null,coverage:known.length/keys.length,missing:keys.filter(k=>!known.includes(k))};
}
export function messageConsistency(checks) {
  const keys=["offer_matches","price_matches","product_matches","cta_matches","landing_page_matches"];
  const known=keys.filter(k=>typeof checks?.[k]==="boolean");
  return {score:known.length===keys.length?clamp(100*known.filter(k=>checks[k]).length/keys.length):null,coverage:known.length/keys.length,missing:keys.filter(k=>!known.includes(k))};
}
export function planDailyBudget({revenueTarget,targetRoas,days}) {
  if (!positive(revenueTarget)||!positive(targetRoas)||!Array.isArray(days)||!days.length||days.length>31||days.some(d=>!/^\d{4}-\d{2}-\d{2}$/.test(d.date)||!positive(d.weight))||new Set(days.map(d=>d.date)).size!==days.length) return null;
  const total=Math.round(revenueTarget/targetRoas*100), weight=days.reduce((s,d)=>s+d.weight,0);
  if (!Number.isSafeInteger(total)||!Number.isFinite(weight)) return null;
  let allocated=0;
  return {budget:total/100, targetRoas, days:days.map((d,i)=>{const next=i===days.length-1?total:Math.round(total*days.slice(0,i+1).reduce((s,x)=>s+x.weight,0)/weight);const budget=(next-allocated)/100;allocated=next;return {date:d.date,budget,revenueTarget:budget*targetRoas};})};
}
