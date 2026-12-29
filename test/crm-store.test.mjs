import assert from "node:assert/strict";
import test from "node:test";
import { callCrmTool, crmStorePerformance, fetchCrmStore, normalizeCrmStoreAnalysis, validateCrmEndpoint } from "../lib/crmStore.mjs";
import { buildConnectionStatus } from "../lib/connectionStatus.mjs";

const SECRET = "0123456789abcdef0123456789abcdef";
const ENDPOINT = `https://crm.lord-men.com/mcp-sales/${SECRET}`;
const range = { since: "2026-12-01", until: "2026-12-14" };
const payload = {
  range: { applied: true, from: "2026-12-01", to: "2026-12-14", ordersInRange: 1727 },
  summary: [
    { label: "إجمالي الطلبات", value: 1709 }, { label: "إجمالي الإيراد", value: 500266 },
    { label: "نسبة الإلغاء", value: 0.004 }, { label: "نسبة المرتجعات", value: 0.0064 },
    { label: "سلات متروكة مفتوحة", value: 12 }, { label: "قيمة السلات المتروكة", value: 3400 }
  ],
  products: [{ name: "زيت", orders: 10, units: 14, revenue: 2800 }]
};

test("cancelled and returned orders are not subtracted twice, and rates are percentages", () => {
  const { totals, products, abandoned_carts } = normalizeCrmStoreAnalysis(payload, range);
  assert.equal(totals.orders, 1727);
  assert.equal(totals.valid_orders, 1709);
  assert.equal(totals.void_orders, 18);
  assert.equal(totals.avg_order_value, 292.72);
  assert.equal(totals.cancel_rate_pct, 0.4);
  assert.equal(totals.return_rate_pct, 0.64);
  assert.equal(products[0].units, 14);
  assert.deepEqual(abandoned_carts.in_range, { count: 12, value: 3400 });
});

test("a missing total or another period fails instead of showing zero or wrong sales", () => {
  assert.throws(() => normalizeCrmStoreAnalysis({ ...payload, summary: [] }, range), /no sales totals/);
  assert.throws(() => normalizeCrmStoreAnalysis(payload, { since: "2026-12-01", until: "2026-12-15" }), /another period/);
  assert.throws(() => normalizeCrmStoreAnalysis({ ...payload, range: { ...payload.range, applied: false } }, range), /another period/);
});

test("only the CRM's own address is accepted", () => {
  assert.equal(validateCrmEndpoint(` ${ENDPOINT} `), ENDPOINT);
  for (const bad of ["", "http://crm.lord-men.com/mcp-sales/" + SECRET, "https://crm.lord-men.com.evil.com/mcp-sales/" + SECRET,
    "https://crm.lord-men.com/other/" + SECRET, ENDPOINT + "?x=1", "https://a:b@crm.lord-men.com/mcp-sales/" + SECRET, "https://169.254.169.254/"]) {
    assert.throws(() => validateCrmEndpoint(bad), /Invalid CRM address/);
  }
});

function server(result, seen = []) {
  return async (url, options) => {
    const message = JSON.parse(options.body);
    seen.push({ url, options, message });
    const reply = message.method === "initialize" ? { protocolVersion: "2025-06-18" } : result;
    const body = message.id === undefined ? "" : `event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id: message.id, result: reply })}\n\n`;
    return { ok: true, status: 200, headers: new Headers({ "mcp-session-id": "s1" }), text: async () => body };
  };
}

test("the store is read over MCP with the session kept and the range passed", async () => {
  const seen = [];
  const store = await fetchCrmStore({ endpoint: ENDPOINT, ...range, fetchImpl: server({ content: [{ type: "text", text: JSON.stringify(payload) }] }, seen) });
  assert.equal(store.totals.revenue, 500266);
  assert.deepEqual(seen.map((s) => s.message.method), ["initialize", "notifications/initialized", "tools/call"]);
  assert.deepEqual(seen[2].message.params, { name: "store_analysis", arguments: { from: "2026-12-01", to: "2026-12-14" } });
  assert.equal(seen[2].options.headers["Mcp-Session-Id"], "s1");
  assert.equal(seen[2].options.redirect, "error");
  const overview = crmStorePerformance(store);
  assert.equal(overview.total_orders, 1709);
  assert.equal(overview.excluded_orders, 18);
  assert.equal(overview.source, "crm");
});

test("errors never contain the secret address", async () => {
  const cases = [
    async () => { throw new Error(`connect failed ${ENDPOINT}`); },
    async () => ({ ok: false, status: 404, headers: new Headers(), text: async () => ENDPOINT }),
    async () => ({ ok: true, status: 200, headers: new Headers(), text: async () => "{broken" })
  ];
  for (const fetchImpl of cases) {
    await assert.rejects(callCrmTool(ENDPOINT, "store_analysis", {}, { fetchImpl }), (error) => !error.message.includes(SECRET) && Boolean(error.status));
  }
});

test("the connection status shows the CRM store without its address", () => {
  const status = buildConnectionStatus([{ provider: "crm", account_id: "crm_default", account_name: "LORD Men's Care", access_token: ENDPOINT }]);
  assert.deepEqual(status.crm, { connected: true, store_name: "LORD Men's Care" });
  assert.ok(!JSON.stringify(status).includes(SECRET));
});
