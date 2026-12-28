
import test from "node:test";
import assert from "node:assert/strict";
import { collectSpend, spendInSAR, spendRange, snapSpendPayload, SPEND_PLATFORMS } from "../lib/unifiedSpend.mjs";
const selection = { meta: "m", snapchat: "s", tiktok: "t", google_ads: "g" };
const range = { since: "2026-12-01", until: "2026-12-28" };
test("all platform amounts are converted once and the total equals their sum", async () => {
  const values = { meta: { spend: 10, currency: "USD" }, snapchat: { spend: 20, currency: "USD" }, tiktok: { spend: 30, currency: "SAR" }, google_ads: { spend: 40, currency: "SAR" } };
  const result = await collectSpend({ selection, range, adapters: Object.fromEntries(Object.entries(values).map(([key, value]) => [key, async () => value])) });
  assert.equal(result.rows.length, 4);
  assert.equal(result.rows[1].spend, 75);
  assert.equal(result.totals.total, 182.5);
  assert.equal(result.totals.available, 182.5);
  assert.equal(result.totals.complete, true);
});
test("failed and unselected sources are never zero or silently counted in a complete total", async () => {
  const result = await collectSpend({ selection: { meta: "m", snapchat: "s" }, range,
    adapters: { meta: async () => ({ spend: 0, currency: "SAR" }), snapchat: async () => { throw new Error("private provider details"); } } });
  assert.equal(result.rows[0].spend, 0);
  assert.equal(result.rows[1].spend, null);
  assert.equal(result.rows[2].data_status, "not_selected");
  assert.equal(result.totals.total, null);
  assert.equal(result.totals.available, 0);
  assert.equal(JSON.stringify(result).includes("private provider details"), false);
});
test("an unknown currency or truncated report prevents a full SAR total", async () => {
  assert.equal(spendInSAR(10, "UNKNOWN"), null);
  assert.equal(spendInSAR(null, "USD"), null);
  const result = await collectSpend({ selection, range, adapters: Object.fromEntries(SPEND_PLATFORMS.map(({ key }) => [key, async () => ({ spend: 10, currency: key === "tiktok" ? "EGP" : "SAR", complete: key !== "google_ads" })])) });
  assert.equal(result.rows[2].data_status, "currency_unavailable");
  assert.equal(result.rows[3].data_status, "partial");
  assert.equal(result.totals.total, null);
  assert.equal(result.totals.available, 20);
});
test("Snapchat live spend is micros; an absent cache or malformed reply cannot become zero", () => {
  assert.equal(snapSpendPayload({ total_stats: [{ total_stat: { stats: { spend: "123456789" } } }] }), 123.456789);
  assert.equal(snapSpendPayload({ total_stat: { stats: { spend: 0 } } }), 0);
  assert.throws(() => snapSpendPayload({ total_stats: [] }));
});
test("every supported preset uses an explicit inclusive calendar interval", () => {
  const now = new Date("2026-12-28T09:00:00Z");
  assert.deepEqual(spendRange("yesterday", now), { since: "2026-12-27", until: "2026-12-27" });
  assert.deepEqual(spendRange("this_month", now), { since: "2026-12-01", until: "2026-12-28" });
  assert.deepEqual(spendRange("last_90d", now), { since: "2026-09-30", until: "2026-12-28" });
  assert.throws(() => spendRange("invalid", now));
});
