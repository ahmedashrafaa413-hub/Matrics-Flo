
import { googleAdsJson } from "./googleAdsApi.mjs";
export async function googleSearch({ token, customerId, query, managerId = "", fetchImpl = fetch }) {
  if (!/^\d{10}$/.test(customerId) || (managerId && !/^\d{10}$/.test(managerId))) throw new Error("Invalid Google Ads customer");
  const response = await fetchImpl("https://googleads.googleapis.com/v26/customers/" + customerId + "/googleAds:search", {
    method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(18000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...(managerId ? { "login-customer-id": managerId } : {}) },
    body: JSON.stringify({ query })
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || data.error) throw new Error("Google Ads reporting unavailable");
  if (data.nextPageToken) throw new Error("Google Ads report incomplete");
  if (data.results !== undefined && !Array.isArray(data.results)) throw new Error("Invalid Google Ads report");
  return data.results || [];
}
export async function discoverGoogleReportingAccounts(token) {
  const direct = await googleAdsJson("customers:listAccessibleCustomers", { accessToken: token });
  let incomplete = false;
  const results = [];
  // Bounded batches; never persist discovered accounts outside the authorized workspace.
  for (let i = 0; i < direct.length && i < 40; i += 4) {
    const batch = await Promise.all(direct.slice(i, i + 4).map(async account => {
      try {
        const meta = await googleSearch({ token, customerId: account.id,
          query: "SELECT customer.id, customer.descriptive_name, customer.currency_code, customer.time_zone, customer.manager FROM customer LIMIT 1" });
        const customer = meta[0]?.customer;
        if (!customer) throw new Error();
        const own = { id: account.id, name: customer.descriptiveName || account.id, currency: customer.currencyCode, timezone: customer.timeZone, manager: Boolean(customer.manager), manager_id: "" };
        if (!own.manager) return [own];
        try {
          const clients = await googleSearch({ token, customerId: account.id,
            query: "SELECT customer_client.id, customer_client.descriptive_name, customer_client.currency_code, customer_client.time_zone, customer_client.manager FROM customer_client WHERE customer_client.manager = FALSE" });
          return [own, ...clients.map(row => ({ id: String(row.customerClient.id), name: row.customerClient.descriptiveName || String(row.customerClient.id), currency: row.customerClient.currencyCode, timezone: row.customerClient.timeZone, manager: false, manager_id: account.id }))];
        } catch { incomplete = true; return [own]; }
      } catch { incomplete = true; return [{ ...account, currency: null, manager: false, metadata_unavailable: true }]; }
    }));
    results.push(...batch.flat());
  }
  if (direct.length > 40) incomplete = true;
  const unique = new Map();
  for (const account of results) if (!unique.has(account.id) || !account.manager_id) unique.set(account.id, account);
  return { accounts: [...unique.values()], incomplete };
}
export async function readGoogleSpend({ token, accountId, managerId = "", range, includeMetrics = false }) {
  if (!/^\d{10}$/.test(accountId) || (managerId && !/^\d{10}$/.test(managerId))) throw new Error("Invalid Google Ads account");
  const direct = await googleAdsJson("customers:listAccessibleCustomers", { accessToken: token });
  const accessible = new Set(direct.map(account => account.id));
  if (managerId) {
    if (!accessible.has(managerId)) throw new Error("Manager is not accessible");
    const children = await googleSearch({ token, customerId: managerId, query: "SELECT customer_client.id FROM customer_client WHERE customer_client.id = " + accountId });
    if (!children.some(row => String(row.customerClient?.id) === accountId)) throw new Error("Customer is not in manager");
  } else if (!accessible.has(accountId)) throw new Error("Customer is not accessible");
  if (!/^\d{10}$/.test(accountId) || !/^\d{4}-\d{2}-\d{2}$/.test(range.since) || !/^\d{4}-\d{2}-\d{2}$/.test(range.until)) throw new Error("Invalid report scope");
  const between = "segments.date BETWEEN '" + range.since + "' AND '" + range.until + "'";
  // Three independent reports, asked for together. Only the purchases may fail on their own.
  const [metadata, rows, conversions] = await Promise.all([googleSearch({ token, customerId: accountId, managerId,
    query: "SELECT customer.id, customer.currency_code, customer.time_zone, customer.descriptive_name, customer.manager FROM customer LIMIT 1" }),
  googleSearch({ token, customerId: accountId, managerId,
    query: "SELECT metrics.cost_micros, metrics.clicks, metrics.impressions FROM customer WHERE " + between }),
  includeMetrics ? googleSearch({ token, customerId: accountId, managerId,
    query: "SELECT segments.conversion_action_category, metrics.conversions, metrics.conversions_value FROM customer WHERE " + between + " AND segments.conversion_action_category = 'PURCHASE'" }).catch(() => null) : null]);
  const customer = metadata[0]?.customer;
  if (!customer || customer.manager) throw new Error("Select an advertising customer rather than a manager");
  if (rows.some(row => row.metrics?.costMicros === undefined || !Number.isFinite(Number(row.metrics.costMicros)))) throw new Error("Missing Google spend");
  let metrics = {};
  if (includeMetrics) {
    try {
      if (!conversions) throw new Error("Google purchases unavailable");
      const sum = (list, key) => {
        if (list.some(row => row.metrics?.[key] === undefined || !Number.isFinite(Number(row.metrics[key])))) throw new Error("Missing Google metric");
        return list.reduce((s, row) => s + Number(row.metrics[key]), 0);
      };
      metrics = { clicks: sum(rows, "clicks"), impressions: sum(rows, "impressions"), purchases: sum(conversions, "conversions"), sales: sum(conversions, "conversionsValue"), metrics_status: "complete",
        attribution: "تحويلات الشراء الأساسية — إعدادات إسناد Google Ads" };
    } catch { metrics = { metrics_status: "unavailable", metrics_error: "تعذر جلب تحويلات شراء Google Ads؛ الصرف متاح" }; }
  }
  return { ...metrics, spend: rows.reduce((sum, row) => sum + Number(row.metrics.costMicros) / 1000000, 0), currency: customer.currencyCode, timezone: customer.timeZone, name: customer.descriptiveName, complete: true };
}
