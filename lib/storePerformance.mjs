import { summarizeSallaOrders, orderDay } from "./sallaLive.mjs";
import { spendInSAR } from "./unifiedSpend.mjs";
export function storePerformance(orders, { since, until, complete, currency = "SAR" }) {
  const summary = summarizeSallaOrders(orders, { since, until });
  const currencies = new Set(orders.map(o => o.currency || o.total?.currency || o.amounts?.total?.currency || currency));
  const supported = currencies.size <= 1 && spendInSAR(0, [...currencies][0] || currency) !== null;
  const unit = [...currencies][0] || currency;
  const available = complete && supported;
  return { success: true, source: "live", data_status: available ? "complete" : "partial", complete: available,
    fetched_at: new Date().toISOString(), date_range: { since, until }, currency: "SAR",
    total_sales: available ? spendInSAR(summary.totals.revenue, unit) : null,
    total_revenue: available ? spendInSAR(summary.totals.revenue, unit) : null,
    total_orders: available ? summary.totals.valid_orders : null,
    average_order_value: available ? spendInSAR(summary.totals.avg_order_value, unit) : null,
    excluded_orders: summary.totals.void_orders,
    error: available ? null : "بيانات سلة جزئية؛ تعذر اكتمال الصفحات أو تحويل العملة",
    daily: summary.daily.map(row => ({ ...row, revenue: spendInSAR(row.revenue, unit) })) };
}
export function sallaHourly(orders, { today, yesterday, complete }) {
  const rows = Array.from({ length: 24 }, (_, hour) => ({ hour, today_sales: complete ? 0 : null, yesterday_sales: complete ? 0 : null, today_orders: complete ? 0 : null, yesterday_orders: complete ? 0 : null }));
  if (!complete) return rows;
  for (const order of orders) {
    const day = orderDay(order);
    const prefix = day === today ? "today" : day === yesterday ? "yesterday" : null;
    const raw = order?.date?.date || order?.created_at?.date || order?.date || order?.created_at || "";
    const match = String(raw).match(/[T ](\d{2}):/);
    if (!prefix || !match || !rows[Number(match[1])]) continue;
    const single = summarizeSallaOrders([order]).totals;
    rows[Number(match[1])][prefix + "_sales"] += spendInSAR(single.revenue, order.currency || order.total?.currency || "SAR") ?? 0;
    rows[Number(match[1])][prefix + "_orders"] += single.valid_orders;
  }
  return rows;
}
