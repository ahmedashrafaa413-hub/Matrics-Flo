
import test from "node:test";
import assert from "node:assert/strict";
import { googleAdsJson, googleAdsConfiguration, validateOAuthContext } from "../lib/googleAdsApi.mjs";

test("Google Ads configuration exposes missing keys, never values", () => {
  const status = googleAdsConfiguration({ GOOGLE_CLIENT_ID: "private-client-id" });
  assert.equal(status.configured, false);
  assert.ok(status.missing.includes("GOOGLE_ADS_DEVELOPER_TOKEN"));
  assert.ok(!JSON.stringify(status).includes("private-client-id"));
});
test("OAuth context cannot cross users, workspaces or expiry boundaries", () => {
  const context = { userId: "u", workspaceId: "w", createdAt: 1000 };
  assert.equal(validateOAuthContext(context, { userId: "u", workspaceId: "w", now: 2000 }), true);
  for (const change of [{ userId: "other" }, { workspaceId: "other" }, { now: 601001 }, { now: 999 }]) {
    assert.equal(validateOAuthContext(context, { userId: "u", workspaceId: "w", now: 2000, ...change }), false);
  }
});
test("account discovery uses the fixed Google host and strips duplicate or malformed accounts", async () => {
  let seen;
  const accounts = await googleAdsJson("customers:listAccessibleCustomers", {
    accessToken: "test-token", developerToken: "test-developer",
    fetchImpl: async (url, options) => {
      seen = { url, options };
      return { ok: true, json: async () => ({ resourceNames: ["customers/1234567890", "customers/1234567890", "customers/bad"] }) };
    }
  });
  assert.equal(seen.url, "https://googleads.googleapis.com/v26/customers:listAccessibleCustomers");
  assert.equal(seen.options.headers["developer-token"], "test-developer");
  assert.equal(seen.options.redirect, "error");
  assert.deepEqual(accounts, [{ id: "1234567890", name: "1234567890", discovery: "direct_access" }]);
  assert.ok(!JSON.stringify(accounts).includes("test-token"));
});
test("discovery errors cannot return zero accounts or leak provider diagnostics", async () => {
  await assert.rejects(googleAdsJson("customers:listAccessibleCustomers", { accessToken: "a", developerToken: "b",
    fetchImpl: async () => ({ ok: false, status: 403, json: async () => ({ error: { message: "secret-details" } }) })
  }), { message: "Google Ads account discovery failed" });
  await assert.rejects(googleAdsJson("customers:listAccessibleCustomers", { accessToken: "a", developerToken: "b",
    fetchImpl: async () => ({ ok: true, json: async () => ({}) })
  }), /Invalid Google Ads account response/);
});
test("mutations and arbitrary paths cannot be called through discovery helper", async () => {
  let called = false;
  await assert.rejects(googleAdsJson("customers/123:mutate", { accessToken: "a", developerToken: "b", fetchImpl: async () => { called = true; } }), /Unsupported/);
  assert.equal(called, false);
});
