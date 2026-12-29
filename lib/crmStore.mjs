// Store numbers from the LORD CRM (the service behind the "CRM Connectors"
// MCP). The CRM keeps its own copy of the Salla store, updated by Salla
// webhooks, so it has the real store's orders even when MetricsFlo's own
// Salla OAuth points at another store.
//
// The endpoint URL carries its own secret path, so it is a credential: it is
// saved encrypted per workspace (lib/crmConnection.js) and must never be
// logged or returned to the browser. Only read-only tools are called.

const CRM_ORIGIN = "https://crm.lord-men.com";
const CRM_PATH = /^\/mcp-sales\/[A-Za-z0-9_-]{16,128}\/?$/;
const PROTOCOL_VERSION = "2025-06-18";
const MAX_RESPONSE = 2_000_000;

function crmError(message, status = 502) {
  return Object.assign(new Error(message), { status });
}

// Only the known CRM host is ever contacted with a pasted address.
export function validateCrmEndpoint(value) {
  let url;
  try { url = new URL(String(value || "").trim()); } catch { throw crmError("Invalid CRM address", 400); }
  if (url.origin !== CRM_ORIGIN || url.username || url.password || url.search || url.hash || !CRM_PATH.test(url.pathname)) {
    throw crmError("Invalid CRM address", 400);
  }
  return url.toString();
}

// Replies can be application/json or text/event-stream ("data: {...}").
export function parseRpcBody(text, id) {
  const trimmed = String(text || "").trim();
  const messages = [];
  if (trimmed.startsWith("{") || trimmed.startsWith("[")) {
    const parsed = JSON.parse(trimmed);
    messages.push(...(Array.isArray(parsed) ? parsed : [parsed]));
  } else {
    for (const block of trimmed.split(/\r?\n\r?\n/)) {
      const data = block.split(/\r?\n/).filter((line) => line.startsWith("data:")).map((line) => line.slice(5).trimStart()).join("\n");
      if (!data) continue;
      try { messages.push(JSON.parse(data)); } catch {}
    }
  }
  return messages.find((m) => m?.id === id) || null;
}

export async function callCrmTool(endpoint, name, args = {}, { fetchImpl = fetch, timeoutMs = 25000 } = {}) {
  const url = validateCrmEndpoint(endpoint);
  const signal = AbortSignal.timeout(timeoutMs);
  let sessionId = "";
  let version = PROTOCOL_VERSION;

  const post = async (message) => {
    const headers = { "Content-Type": "application/json", Accept: "application/json, text/event-stream" };
    if (sessionId) headers["Mcp-Session-Id"] = sessionId;
    if (message.method !== "initialize") headers["MCP-Protocol-Version"] = version;
    let response;
    let text;
    try {
      response = await fetchImpl(url, { method: "POST", headers, body: JSON.stringify(message), cache: "no-store", redirect: "error", signal });
      text = await response.text();
    } catch { throw crmError("The CRM did not respond"); }
    sessionId = response.headers?.get?.("mcp-session-id") || sessionId;
    if ([401, 403, 404].includes(response.status)) throw crmError("The CRM refused the saved address. Connect the CRM again.");
    if (!response.ok) throw crmError(`CRM request failed (HTTP ${response.status})`);
    if (text.length > MAX_RESPONSE) throw crmError("CRM response too large");
    if (message.id === undefined) return null;
    let reply;
    try { reply = parseRpcBody(text, message.id); } catch { reply = null; }
    if (!reply?.result) throw crmError("The CRM returned an unexpected reply");
    return reply.result;
  };

  const init = await post({
    jsonrpc: "2.0", id: 1, method: "initialize",
    params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "metricsflo", version: "1.0.0" } }
  });
  version = init.protocolVersion || version;
  await post({ jsonrpc: "2.0", method: "notifications/initialized" });
  const result = await post({ jsonrpc: "2.0", id: 2, method: "tools/call", params: { name, arguments: args } });
  if (result.isError) throw crmError(`CRM ${name} failed`);
  if (result.structuredContent) return result.structuredContent;
  try {
    return JSON.parse((result.content || []).find((c) => c?.type === "text")?.text);
  } catch {
    throw crmError(`CRM ${name} returned an unexpected reply`);
  }
}

const num = (value) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};
const pct = (fraction) => Math.round(num(fraction) * 10000) / 100;

// Maps a store_analysis payload onto the shape /api/salla/live returns, so
// the /salla page renders either source the same way.
//
// range.ordersInRange counts every order; the "إجمالي الطلبات" KPI and the
// revenue already leave out cancelled and returned orders. The rate KPIs are
// fractions (0.004 = 0.4%).
export function normalizeCrmStoreAnalysis(payload, { since, until } = {}) {
  const kpi = (label) => (payload?.summary || []).find((item) => item?.label === label)?.value;
  const valid = kpi("إجمالي الطلبات");
  const revenue = kpi("إجمالي الإيراد");
  const range = payload?.range || {};
  // A missing KPI or another period must fail, not turn into zero sales.
  if (!Number.isFinite(valid) || !Number.isFinite(revenue)) throw crmError("The CRM reply has no sales totals");
  if (range.applied !== true || range.from !== since || range.to !== until) throw crmError("The CRM returned another period");
  const orders = Math.max(num(range.ordersInRange), valid);
  const basket = payload.basket || {};
  const list = (rows, map) => (rows || []).map(map);

  return {
    totals: {
      orders,
      valid_orders: valid,
      void_orders: orders - valid,
      revenue,
      avg_order_value: valid ? Math.round((revenue / valid) * 100) / 100 : 0,
      multi_item_orders: num(basket.multiItemOrders),
      multi_item_pct: num(basket.multiItemPercent),
      repeat_rate_pct: pct(kpi("نسبة إعادة الشراء")),
      cancel_rate_pct: pct(kpi("نسبة الإلغاء")),
      return_rate_pct: pct(kpi("نسبة المرتجعات"))
    },
    // The CRM gives a monthly trend, not a daily one.
    daily: [],
    monthly: list(payload.monthly, (m) => ({ month: m.month, orders: num(m.count), revenue: num(m.revenue) })),
    statuses: list(payload.status, (s) => ({ name: s.name, count: num(s.count) })),
    payments: list(payload.payments, (p) => ({ name: p.name, count: num(p.count) })),
    products: list(payload.products, (p) => ({ name: p.name, orders: num(p.orders ?? p.count), units: num(p.units ?? p.qty), revenue: num(p.revenue) })),
    cities: list(payload.cities, (c) => ({ name: c.name, count: num(c.count), revenue: num(c.revenue) })),
    segments: list(payload.segments, (s) => ({ name: s.name, count: num(s.count) })),
    abandoned_carts: {
      in_range: { count: num(kpi("سلات متروكة مفتوحة")), value: num(kpi("قيمة السلات المتروكة")) },
      open_total: null,
      complete: true
    },
    complete: true,
    computed_at: payload.source?.computedAt || payload.generatedAt || null,
    last_store_event: payload.source?.lastSallaEvent || null,
    date_range: { since, until }
  };
}

export async function fetchCrmStore({ endpoint, since, until, fetchImpl, timeoutMs }) {
  const payload = await callCrmTool(endpoint, "store_analysis", { from: since, to: until }, { ...(fetchImpl ? { fetchImpl } : {}), ...(timeoutMs ? { timeoutMs } : {}) });
  return normalizeCrmStoreAnalysis(payload, { since, until });
}

// The overview's store block, same shape as storePerformance() for Salla.
export function crmStorePerformance(store) {
  return {
    success: true, source: "crm", data_status: "complete", complete: true,
    fetched_at: new Date().toISOString(), date_range: store.date_range, currency: "SAR",
    total_sales: store.totals.revenue, total_revenue: store.totals.revenue,
    total_orders: store.totals.valid_orders, average_order_value: store.totals.avg_order_value,
    excluded_orders: store.totals.void_orders, error: null, daily: []
  };
}
