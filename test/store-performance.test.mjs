import test from "node:test";
import assert from "node:assert/strict";
import { storePerformance, sallaHourly } from "../lib/storePerformance.mjs";
import { collectSpend } from "../lib/unifiedSpend.mjs";
const orders = [
  { date: { date: "2026-12-28 12:15:00" }, currency: "SAR", total: { amount: 200 }, status: { slug: "completed" } },
  { date: { date: "2026-12-28 12:20:00" }, currency: "SAR", total: { amount: 50 }, status: { slug: "canceled" } },
  { date: { date: "2026-12-27 03:15:00" }, currency: "SAR", total: { amount: 100 }, status: { slug: "completed" } }
];
test("store sales exclude void orders and never come from advertising claims", () => {
  const result = storePerformance(orders, { since: "2026-12-28", until: "2026-12-28", complete: true });
  assert.equal(result.total_sales, 200);
  assert.equal(result.total_revenue, 200);
  assert.equal(result.total_orders, 1);
  assert.equal(result.average_order_value, 200);
  assert.equal(result.excluded_orders, 1);
  assert.equal(storePerformance([], { complete: true }).total_sales, 0);
  assert.equal(storePerformance(orders, { complete: false }).total_sales, null);
});
test("hourly store revenue uses the same sale exclusions and Riyadh hours", () => {
  const result = sallaHourly(orders, { today: "2026-12-28", yesterday: "2026-12-27", complete: true });
  assert.equal(result[12].today_sales, 200);
  assert.equal(result[12].today_orders, 1);
  assert.equal(result[3].yesterday_sales, 100);
  assert.equal(sallaHourly([], { complete: false })[0].today_sales, null);
});
test("ad metrics convert revenue to SAR and preserve missing metrics separately from spend", async () => {
  const result = await collectSpend({ selection: { meta: "test" }, adapters: { meta: async () => ({ spend: 10, sales: 30, purchases: 2, clicks: 4, currency: "USD" }) } });
  assert.equal(result.rows[0].spend, 37.5);
  assert.equal(result.rows[0].sales, 112.5);
  assert.equal(result.rows[0].purchases, 2);
  assert.equal(result.rows[0].metrics_status, "complete");
  assert.equal(result.rows[1].spend, null);
});

test("unsupported store currency never becomes a SAR sale", () => {
  const result = storePerformance([{ ...orders[0], currency: "EUR" }], { complete: true });
  assert.equal(result.complete, false);
  assert.equal(result.total_sales, null);
});
