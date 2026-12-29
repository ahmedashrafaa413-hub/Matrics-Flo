import assert from "node:assert/strict";
import test from "node:test";
import { GOOGLE_LEVELS, buildChangesQuery, buildInsightsQueries, fetchGoogleInsights, googleSearchAll, normalizeChange, summarizeInsights, withoutPurchases } from "../lib/googleAdsInsights.mjs";

const range = { since: "2026-12-20", until: "2026-12-28" };
const account = { id: "8874438464", manager_id: "" };
const reply = (results, extra = {}) => ({ ok: true, status: 200, json: async () => ({ results, ...extra }) });

test("cost is never selected together with the conversion category", () => {
  for (const level of GOOGLE_LEVELS) {
    const { performance, purchases } = buildInsightsQueries({ level, range });
    assert.ok(performance.includes("metrics.cost_micros") && !performance.includes("conversion_action_category"));
    assert.ok(purchases.includes("= 'PURCHASE'") && !purchases.includes("cost_micros") && !purchases.includes("impressions"));
  }
  const scoped = buildInsightsQueries({ level: "keyword", range, campaignId: "123" });
  assert.match(scoped.purchases, /SELECT [^W]*campaign\.id.*WHERE.*campaign\.id = 123/);
  assert.throws(() => buildInsightsQueries({ level: "campaign", range, campaignId: "1 OR 1=1" }), /Invalid campaign_id/);
  assert.throws(() => buildChangesQuery({ range: { since: "x'", until: "2026-12-28" }, limit: 5 }), /Invalid report range/);
});

const campaign = { id: "1", name: "Shopping", status: "ENABLED", advertisingChannelType: "SHOPPING", biddingStrategyType: "TARGET_ROAS", targetRoas: { targetRoas: 4.5 } };
const cost = (date, micros) => ({ campaign, campaignBudget: { amountMicros: "700000000" }, segments: { date }, metrics: { costMicros: micros, impressions: "100", clicks: "10" } });

test("campaign rows join spend with purchases and show the target ROAS as a percent", () => {
  const { rows, summary } = summarizeInsights({
    level: "campaign", daily: true,
    performance: [cost("2026-12-21", "50000000"), cost("2026-12-20", "50000000")],
    purchases: [{ campaign: { id: "1" }, segments: { date: "2026-12-20" }, metrics: { conversions: 2, conversionsValue: 400 } }]
  });
  assert.equal(rows.length, 1);
  assert.equal(rows[0].target_roas_pct, 450);
  assert.equal(rows[0].daily_budget, 700);
  assert.equal(rows[0].roas, 4);
  assert.deepEqual(rows[0].daily.map((d) => [d.date, d.purchases]), [["2026-12-20", 2], ["2026-12-21", 0]]);
  assert.equal(summary.cpa, 50);
});

test("purchases are null, not zero, when Google refuses the conversions query", async () => {
  const result = await fetchGoogleInsights({
    token: "t", account, level: "campaign", range,
    fetchImpl: async (url, options) => options.body.includes("PURCHASE")
      ? { ok: false, status: 400, json: async () => ({ error: { message: "bad", details: [{ errors: [{ message: "Segment not allowed" }] }] } }) }
      : reply([cost("2026-12-20", "50000000")])
  });
  assert.equal(result.summary.spend, 50);
  assert.equal(result.summary.purchases, null);
  assert.equal(result.summary.roas, null);
  assert.match(result.purchases_error, /Segment not allowed/);
  assert.deepEqual(withoutPurchases({ spend: 50, purchases: 0, revenue: 0, roas: 0 }), { spend: 50, purchases: null, revenue: null, roas: null });
});

test("every page is read, and an endless report fails", async () => {
  let calls = 0;
  const rows = await googleSearchAll({ token: "t", customerId: account.id, managerId: "1234567890", query: "q",
    fetchImpl: async (url, options) => { calls++; assert.equal(options.headers["login-customer-id"], "1234567890"); return JSON.parse(options.body).pageToken ? reply([2]) : reply([1], { nextPageToken: "n" }); } });
  assert.deepEqual(rows, [1, 2]);
  assert.equal(calls, 2);
  await assert.rejects(googleSearchAll({ token: "t", customerId: account.id, query: "q", fetchImpl: async () => reply([1], { nextPageToken: "n" }) }), /too large/);
});

test("an edit shows old and new values, with micros as money", () => {
  const event = (changeEvent) => normalizeChange({ campaign: { id: "7", name: "PMax" }, adGroup: { id: "0" }, changeEvent });
  const roas = event({
    changeDateTime: "2026-12-26 12:59:27", changeResourceType: "CAMPAIGN", clientType: "GOOGLE_ADS_WEB_CLIENT", resourceChangeOperation: "UPDATE",
    oldResource: { campaign: { targetRoas: { targetRoas: 5.5 } } }, newResource: { campaign: { targetRoas: { targetRoas: 4.5 } } }, changedFields: "targetRoas.targetRoas"
  });
  assert.deepEqual(roas.changes, [{ field: "target_roas.target_roas", old: 5.5, new: 4.5 }]);
  assert.equal(roas.ad_group_id, undefined);
  const budget = event({ changeResourceType: "CAMPAIGN_BUDGET", oldResource: { campaignBudget: { amountMicros: "150000000" } }, newResource: { campaignBudget: { amountMicros: "250000000" } }, changedFields: "amountMicros" });
  assert.deepEqual(budget.changes, [{ field: "amount", old: 150, new: 250 }]);
});
