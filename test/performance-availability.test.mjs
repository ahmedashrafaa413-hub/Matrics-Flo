import test from "node:test";
import assert from "node:assert/strict";
import { sourceAvailability, applyPerformanceAvailability, createRequestGate } from "../lib/performanceAvailability.mjs";
const rows = [{ source: "Meta Ads", type: "ads", sales: 0, spend: 10, clicks: 0 }, { source: "Snapchat Ads", type: "ads", sales: 50, spend: 10, clicks: 3 }, { source: "Salla Organic / Other", type: "organic", sales: 50 }, { source: "Total", type: "total" }];
const summary = { total_sales: 100, total_purchases: 2, total_ads_spend: 20, total_ads_sales: 50, total_clicks: 3 };
test("zero is distinct from failed or partial source data", () => {
  assert.equal(sourceAvailability({ success: true, data: { summary: { revenue: 0 } } }), "complete");
  assert.equal(sourceAvailability({ success: true, data: { partial_data: true } }), "partial");
  assert.equal(sourceAvailability({ success: false, data: null }), "unavailable");
  assert.equal(sourceAvailability(null, false), "not_selected");
});
test("failed store does not replace store sales with ad attribution", () => {
  const result = applyPerformanceAvailability(summary, rows, { "Meta Ads": "complete", "Snapchat Ads": "complete" }, { salesAvailable: false, purchasesAvailable: false });
  assert.equal(result.summary.total_sales, null);
  assert.equal(result.summary.actual_roas, null);
  assert.equal(result.summary.ads_roas, 2.5);
  assert.equal(result.summary.total_organic_sales, null);
});
test("partial ad source hides affected totals and values while retaining valid sources", () => {
  const result = applyPerformanceAvailability(summary, rows, { "Meta Ads": "complete", "Snapchat Ads": "partial" }, { salesAvailable: true, purchasesAvailable: true });
  assert.equal(result.sources[0].sales, 0);
  assert.equal(result.sources[1].sales, null);
  assert.equal(result.summary.total_ads_spend, null);
  assert.equal(result.summary.total_sales, 100);
  assert.equal(result.summary.ads_roas, null);
});
test("missing field in a successful source cannot produce a complete metric", () => {
  const result = applyPerformanceAvailability(summary, [{ source: "Meta Ads", type: "ads", spend: null, sales: 0 }], { "Meta Ads": "complete" }, { salesAvailable: true, purchasesAvailable: true });
  assert.equal(result.summary.total_ads_spend, null);
});
test("an older request finishing last cannot overwrite the latest request", async () => {
  const gate = createRequestGate();
  const first = gate.begin();
  const second = gate.begin();
  assert.equal(gate.accepts(first), false);
  assert.equal(gate.accepts(second), true);
  gate.invalidate();
  assert.equal(gate.accepts(second), false);
});
