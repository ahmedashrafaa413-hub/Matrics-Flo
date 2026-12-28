export const PERFORMANCE_METRICS = ["spend", "spend_original", "clicks", "impressions", "purchases", "cost_per_purchase", "sales", "sales_original", "roas"];
export function sourceAvailability(result, selected = true) {
  if (!selected) return "not_selected";
  if (!result?.success || !result.data) return "unavailable";
  if (result.data.partial_data || result.data.incomplete || ["partial", "incomplete", "error"].includes(result.data.data_status)) return "partial";
  return "complete";
}
export function applyPerformanceAvailability(summary, rows, states, { salesAvailable, purchasesAvailable }) {
  const next = { ...summary };
  const adRows = rows.filter(row => row.type === "ads");
  const complete = row => states[row.source] === "complete";
  const hasMetric = (row, metric) => row[metric] !== null && row[metric] !== undefined;
  const allAds = metric => adRows.some(complete) && adRows.filter(row => states[row.source] !== "not_selected").every(row => complete(row) && hasMetric(row, metric));
  if (!salesAvailable) { next.total_sales = null; next.sales_source = "unavailable"; }
  if (!purchasesAvailable) next.total_purchases = null;
  if (!allAds("spend")) next.total_ads_spend = null;
  if (!allAds("sales")) { next.total_ads_sales = null; next.platform_attributed_sales = null; }
  if (!allAds("clicks")) next.total_clicks = null;
  // Cross-platform attribution overlaps; subtraction cannot establish organic revenue.
  next.total_organic_sales = null;
  next.total_other_sales = null;
  const ratio = (top, bottom) => top !== null && bottom !== null && bottom > 0 ? top / bottom : null;
  next.actual_roas = ratio(next.total_sales, next.total_ads_spend);
  next.ads_roas = ratio(next.total_ads_sales, next.total_ads_spend);
  next.cost_per_purchase = ratio(next.total_ads_spend, next.total_purchases);
  const sources = rows.map(row => {
    if (row.type === "total") return { ...row, spend: next.total_ads_spend, sales: next.total_sales, purchases: next.total_purchases, clicks: next.total_clicks, roas: next.actual_roas, cost_per_purchase: next.cost_per_purchase };
    if (row.type === "organic" || row.type === "other" || !complete(row)) {
      return { ...row, data_status: states[row.source] || "unavailable", ...Object.fromEntries(PERFORMANCE_METRICS.map(key => [key, null])) };
    }
    return { ...row, data_status: "complete" };
  });
  return { summary: next, sources };
}
export function createRequestGate() {
  let current = 0;
  return { begin: () => ++current, invalidate: () => { ++current; }, accepts: id => id === current };
}
