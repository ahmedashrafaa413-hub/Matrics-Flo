
import test from "node:test";
import assert from "node:assert/strict";
import { googleSearch, readGoogleSpend } from "../lib/googleAdsReporting.mjs";
test("Google report pagination is not mistaken for complete spend", async () => {
  await assert.rejects(googleSearch({ token: "secret", customerId: "1234567890", query: "SELECT metrics.cost_micros FROM customer",
    fetchImpl: async () => ({ ok: true, json: async () => ({ results: [], nextPageToken: "more" }) }) }), /incomplete/);
});
test("Google cost micros and original account currency are preserved", async () => {
  const previous = globalThis.fetch;
  globalThis.fetch = async (url, options) => {
    if (url.includes("listAccessibleCustomers")) return { ok: true, json: async () => ({ resourceNames: ["customers/1234567890"] }) };
    const query = JSON.parse(options.body).query;
    return { ok: true, json: async () => ({ results: query.includes("metrics.cost_micros") ? [{ metrics: { costMicros: "12500000" } }] : [{ customer: { currencyCode: "USD", descriptiveName: "Test customer", timeZone: "Asia/Riyadh", manager: false } }] }) };
  };
  try {
    const result = await readGoogleSpend({ token: "secret", accountId: "1234567890", range: { since: "2026-12-01", until: "2026-12-28" } });
    assert.equal(result.spend, 12.5);
    assert.equal(result.currency, "USD");
    await assert.rejects(readGoogleSpend({ token: "secret", accountId: "9999999999", range: { since: "2026-12-01", until: "2026-12-28" } }), /not accessible/);
  } finally { globalThis.fetch = previous; }
});

test("Google purchases exclude nonpurchase conversion actions and preserve monetary units", async () => {
  const original = globalThis.fetch;
  let filtered = false;
  globalThis.fetch = async (url, options) => {
    if (url.includes("listAccessibleCustomers")) return { ok: true, json: async () => ({ resourceNames: ["customers/1234567890"] }) };
    const q = JSON.parse(options.body).query;
    let results;
    if (q.includes("conversion_action_category")) {
      filtered = q.includes("= 'PURCHASE'");
      results = [{ metrics: { conversions: 2.5, conversionsValue: 350 } }];
    } else if (q.includes("cost_micros")) results = [{ metrics: { costMicros: "100000000", clicks: "30", impressions: "500" } }];
    else results = [{ customer: { currencyCode: "SAR", manager: false } }];
    return { ok: true, json: async () => ({ results }) };
  };
  try {
    const result = await readGoogleSpend({ token: "secret", accountId: "1234567890", range: { since: "2026-12-01", until: "2026-12-28" }, includeMetrics: true });
    assert.equal(filtered, true);
    assert.equal(result.sales, 350);
    assert.equal(result.spend, 100);
    assert.equal(result.purchases, 2.5);
    assert.equal(result.clicks, 30);
  } finally { globalThis.fetch = original; }
});
