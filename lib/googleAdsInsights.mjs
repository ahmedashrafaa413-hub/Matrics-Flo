// Google Ads performance at every level, and the account's change history,
// for the MCP tools. Read only: every call is a GAQL search.
//
// Purchases come from a second query filtered on the PURCHASE conversion
// category, because cost cannot be selected together with that segment and
// metrics.conversions alone can mix in add-to-cart or lead actions.

export const GOOGLE_LEVELS = ["account", "campaign", "ad_group", "asset_group", "ad", "keyword", "search_term"];
export const MAX_GOOGLE_DAILY_DAYS = 93;
// Google refuses a start on the exact edge of its 30-day window.
export const GOOGLE_CHANGE_DAYS = 29;
const MAX_PAGES = 5;

const CAMPAIGN = ["campaign.id", "campaign.name"];
const AD_GROUP = ["ad_group.id", "ad_group.name", ...CAMPAIGN];
// `keys` identify the entity and are the only fields the purchases query needs.
const LEVELS = {
  account: { from: "customer", keys: ["customer.id"], fields: ["customer.descriptive_name"] },
  campaign: {
    from: "campaign", keys: ["campaign.id"],
    fields: ["campaign.name", "campaign.status", "campaign.advertising_channel_type", "campaign.bidding_strategy_type",
      "campaign.target_roas.target_roas", "campaign.maximize_conversion_value.target_roas",
      "campaign.target_cpa.target_cpa_micros", "campaign.maximize_conversions.target_cpa_micros", "campaign_budget.amount_micros"]
  },
  ad_group: { from: "ad_group", keys: ["ad_group.id"], fields: ["ad_group.name", "ad_group.status", ...CAMPAIGN] },
  asset_group: { from: "asset_group", keys: ["asset_group.id"], fields: ["asset_group.name", "asset_group.status", ...CAMPAIGN] },
  ad: {
    from: "ad_group_ad", keys: ["ad_group_ad.ad.id", "ad_group.id"],
    fields: ["ad_group_ad.ad.name", "ad_group_ad.ad.type", "ad_group_ad.status", "ad_group_ad.ad.final_urls", "ad_group.name", ...CAMPAIGN]
  },
  keyword: {
    from: "keyword_view", keys: ["ad_group_criterion.criterion_id", "ad_group.id"],
    fields: ["ad_group_criterion.keyword.text", "ad_group_criterion.keyword.match_type", "ad_group_criterion.status", "ad_group.name", ...CAMPAIGN]
  },
  search_term: { from: "search_term_view", keys: ["search_term_view.search_term", "ad_group.id"], fields: ["search_term_view.status", "ad_group.name", ...CAMPAIGN] }
};

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const digits = (value, name) => {
  if (!/^\d{1,20}$/.test(value)) throw new Error(`Invalid ${name}`);
  return value;
};
const between = ({ since, until }) => {
  if (!DATE.test(since || "") || !DATE.test(until || "")) throw new Error("Invalid report range");
  return `segments.date BETWEEN '${since}' AND '${until}'`;
};
const lower = (value) => (value ? String(value).toLowerCase() : null);
const num = (value) => (Number.isFinite(Number(value)) ? Number(value) : 0);
const round = (value) => Math.round(value * 100) / 100;
const money = (micros) => (micros === undefined || micros === null ? null : round(num(micros) / 1e6));

// Google's own reason (policy, access level, bad field), never the request.
function googleError(data, status) {
  const error = (Array.isArray(data) ? data[0] : data)?.error;
  const detail = error?.details?.flatMap((d) => d?.errors || [])[0];
  const message = String(detail?.message || error?.message || "request failed").slice(0, 300);
  return Object.assign(new Error(`Google Ads: ${message} (HTTP ${status})`), { status });
}

export async function googleSearchAll({ token, customerId, managerId = "", query, fetchImpl = fetch }) {
  if (!/^\d{10}$/.test(customerId) || (managerId && !/^\d{10}$/.test(managerId))) throw new Error("Invalid Google Ads customer");
  const results = [];
  let pageToken = "";
  for (let page = 0; page < MAX_PAGES; page++) {
    const response = await fetchImpl(`https://googleads.googleapis.com/v26/customers/${customerId}/googleAds:search`, {
      method: "POST", cache: "no-store", redirect: "error", signal: AbortSignal.timeout(20000),
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(managerId ? { "login-customer-id": managerId } : {}) },
      body: JSON.stringify({ query, ...(pageToken ? { pageToken } : {}) })
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data || data.error) throw googleError(data, response.status);
    results.push(...(data.results || []));
    pageToken = data.nextPageToken || "";
    if (!pageToken) return results;
  }
  throw new Error("Google Ads: report too large; use a shorter range or campaign_id");
}

export function buildInsightsQueries({ level, range, daily = false, campaignId = "" }) {
  const spec = LEVELS[level];
  if (!spec) throw new Error("Invalid level");
  const day = daily ? ["segments.date"] : [];
  const where = [between(range)];
  if (campaignId) {
    if (level === "account") throw new Error("campaign_id does not apply to level account");
    where.push(`campaign.id = ${digits(campaignId, "campaign_id")}`);
  }
  const build = (fields, extra) => `SELECT ${fields.join(", ")} FROM ${spec.from} WHERE ${[...where, extra].join(" AND ")}`;
  return {
    performance: build([...spec.keys, ...spec.fields, "metrics.cost_micros", "metrics.impressions", "metrics.clicks", ...day], "metrics.impressions > 0"),
    // A filter on campaign.id needs that field in SELECT.
    purchases: build([...new Set([...spec.keys, ...(campaignId ? ["campaign.id"] : [])]), "segments.conversion_action_category", "metrics.conversions", "metrics.conversions_value", ...day],
      "segments.conversion_action_category = 'PURCHASE'")
  };
}

const camel = (path) => path.split(".").map((part) => part.replace(/_(\w)/g, (_, c) => c.toUpperCase()));
const read = (row, path) => camel(path).reduce((value, key) => value?.[key], row);
const keyOf = (level, row) => LEVELS[level].keys.map((path) => read(row, path) ?? "").join("~");

function describe(level, row) {
  const campaign = row.campaign || {}, group = row.adGroup || {};
  const parentCampaign = { campaign_id: String(campaign.id || ""), campaign_name: campaign.name || "" };
  const parents = { ad_group_id: String(group.id || ""), ad_group_name: group.name || "", ...parentCampaign };
  if (level === "account") return { id: String(row.customer?.id || ""), name: row.customer?.descriptiveName || "" };
  if (level === "campaign") {
    const roas = campaign.targetRoas?.targetRoas || campaign.maximizeConversionValue?.targetRoas;
    const cpa = campaign.targetCpa?.targetCpaMicros || campaign.maximizeConversions?.targetCpaMicros;
    return {
      id: String(campaign.id || ""), name: campaign.name || "", status: lower(campaign.status),
      channel: lower(campaign.advertisingChannelType), bidding_strategy: lower(campaign.biddingStrategyType),
      daily_budget: money(row.campaignBudget?.amountMicros),
      target_roas_pct: roas ? round(num(roas) * 100) : null, target_cpa: num(cpa) ? money(cpa) : null
    };
  }
  if (level === "ad_group") return { id: String(group.id || ""), name: group.name || "", status: lower(group.status), ...parentCampaign };
  if (level === "asset_group") return { id: String(row.assetGroup?.id || ""), name: row.assetGroup?.name || "", status: lower(row.assetGroup?.status), ...parentCampaign };
  if (level === "ad") {
    const ad = row.adGroupAd?.ad || {};
    return { id: String(ad.id || ""), name: ad.name || "", type: lower(ad.type), status: lower(row.adGroupAd?.status), final_url: ad.finalUrls?.[0] || null, ...parents };
  }
  if (level === "keyword") {
    const criterion = row.adGroupCriterion || {};
    return { id: String(criterion.criterionId || ""), name: criterion.keyword?.text || "", match_type: lower(criterion.keyword?.matchType), status: lower(criterion.status), ...parents };
  }
  return { name: row.searchTermView?.searchTerm || "", status: lower(row.searchTermView?.status), ...parents };
}

// purchases stay null, not zero, when the conversions query failed.
function metrics(t, hasPurchases) {
  return {
    spend: round(t.spend), impressions: t.impressions, clicks: t.clicks,
    ctr: t.impressions ? round((t.clicks / t.impressions) * 100) : 0,
    cpc: t.clicks ? round(t.spend / t.clicks) : 0,
    purchases: hasPurchases ? round(t.purchases) : null,
    purchase_value: hasPurchases ? round(t.value) : null,
    roas: hasPurchases && t.spend ? round(t.value / t.spend) : null,
    cpa: hasPurchases && t.purchases ? round(t.spend / t.purchases) : null
  };
}

// Blanks every purchase figure of an account line or a totals block whose
// purchases could not be read, so unknown never looks like a measured zero.
export function withoutPurchases(line) {
  const blank = {};
  for (const key of ["purchases", "revenue", "revenue_sar", "roas", "cpa"]) if (key in line) blank[key] = null;
  return { ...line, ...blank };
}

export function summarizeInsights({ level, performance, purchases, daily = false }) {
  const zero = () => ({ spend: 0, impressions: 0, clicks: 0, purchases: 0, value: 0 });
  const total = zero();
  const entities = new Map();
  const add = (row, change) => {
    const key = keyOf(level, row);
    if (!entities.has(key)) entities.set(key, { info: null, sum: zero(), days: new Map() });
    const entity = entities.get(key);
    change(total);
    change(entity.sum);
    const date = daily && row.segments?.date;
    if (date) {
      if (!entity.days.has(date)) entity.days.set(date, zero());
      change(entity.days.get(date));
    }
    return entity;
  };
  for (const row of performance) {
    const m = row.metrics || {};
    const entity = add(row, (t) => { t.spend += num(m.costMicros) / 1e6; t.impressions += num(m.impressions); t.clicks += num(m.clicks); });
    entity.info ||= describe(level, row);
  }
  for (const row of purchases || []) {
    const m = row.metrics || {};
    add(row, (t) => { t.purchases += num(m.conversions); t.value += num(m.conversionsValue); });
  }
  const known = Boolean(purchases);
  const rows = [...entities.entries()].map(([key, { info, sum, days }]) => ({
    ...(info || { id: key.split("~")[0], name: "", note: "Purchases credited in this period without impressions in it" }),
    ...metrics(sum, known),
    ...(daily ? { daily: [...days].sort(([a], [b]) => a.localeCompare(b)).map(([date, t]) => ({ date, ...metrics(t, known) })) } : {})
  })).sort((a, b) => b.spend - a.spend);
  return { summary: metrics(total, known), rows };
}

export async function fetchGoogleInsights({ token, account, level, range, daily = false, campaignId = "", fetchImpl }) {
  const queries = buildInsightsQueries({ level, range, daily, campaignId });
  const search = (query) => googleSearchAll({ token, customerId: account.id, managerId: account.manager_id || "", query, ...(fetchImpl ? { fetchImpl } : {}) });
  const [performance, purchases] = await Promise.allSettled([search(queries.performance), search(queries.purchases)]);
  if (performance.status === "rejected") throw performance.reason;
  const known = purchases.status === "fulfilled";
  return {
    ...summarizeInsights({ level, performance: performance.value, purchases: known ? purchases.value : null, daily }),
    ...(known ? {} : { purchases_error: purchases.reason.message })
  };
}

export function buildChangesQuery({ range, campaignId = "", limit }) {
  between(range); // validates the dates
  const campaign = campaignId ? ` AND campaign.id = ${digits(campaignId, "campaign_id")}` : "";
  return "SELECT change_event.change_date_time, change_event.change_resource_type, change_event.resource_change_operation, change_event.client_type, " +
    "change_event.changed_fields, change_event.old_resource, change_event.new_resource, campaign.id, campaign.name, ad_group.id, ad_group.name FROM change_event " +
    `WHERE change_event.change_date_time >= '${range.since} 00:00:00' AND change_event.change_date_time <= '${range.until} 23:59:59'` +
    `${campaign} ORDER BY change_event.change_date_time DESC LIMIT ${limit}`;
}

// changedFields is a comma-separated mask such as "amountMicros,targetRoas.targetRoas".
export function normalizeChange(row) {
  const event = row.changeEvent || {};
  const resource = (side) => Object.values(side || {})[0] || {};
  const before = resource(event.oldResource), after = resource(event.newResource);
  const paths = String(Array.isArray(event.changedFields) ? event.changedFields.join(",") : event.changedFields || "").split(",").map((p) => p.trim()).filter(Boolean);
  const value = (source, path) => {
    const found = camel(path).reduce((v, key) => v?.[key], source);
    return found === undefined ? null : /micros$/i.test(path) ? money(found) : found;
  };
  return {
    time: event.changeDateTime || null,
    type: lower(event.changeResourceType),
    operation: lower(event.resourceChangeOperation),
    made_with: lower(event.clientType),
    campaign_id: row.campaign?.id ? String(row.campaign.id) : null,
    campaign_name: row.campaign?.name || null,
    ...(num(row.adGroup?.id) ? { ad_group_id: String(row.adGroup.id), ad_group_name: row.adGroup.name || null } : {}),
    changes: paths.map((path) => ({ field: path.replace(/([a-z])([A-Z])/g, "$1_$2").toLowerCase().replace(/_micros$/, ""), old: value(before, path), new: value(after, path) }))
      .filter((c) => c.field !== "resource_name")
  };
}

export async function fetchGoogleChanges({ token, account, range, campaignId = "", limit = 500, fetchImpl }) {
  const rows = await googleSearchAll({ token, customerId: account.id, managerId: account.manager_id || "", query: buildChangesQuery({ range, campaignId, limit }), ...(fetchImpl ? { fetchImpl } : {}) });
  return { changes: rows.map(normalizeChange), complete: rows.length < limit };
}
