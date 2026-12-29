const BASE_URL = "https://business-api.tiktok.com/open_api";

export function buildTikTokApiUrl(path, params = {}, version = "v1.3") {
  const cleanPath = String(path).replace(/^\/+|\/+$/g, "");
  const url = new URL(`${BASE_URL}/${version}/${cleanPath}/`);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  return url.toString();
}

export async function fetchTikTokApi({ path, token, params = {}, version = "v1.3" }) {
  const response = await fetch(buildTikTokApiUrl(path, params, version), {
    cache: "no-store",
    headers: { "Access-Token": token }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || Number(payload.code || 0) !== 0) {
    throw new Error(payload.message || `TikTok API request failed (HTTP ${response.status})`);
  }
  return payload;
}

export async function fetchTikTokAdvertisers(token, fallbackIds = []) {
  let advertiserIds = Array.from(new Set(fallbackIds.map(String).filter(Boolean)));
  if (!advertiserIds.length) {
    const appId = process.env.TIKTOK_APP_ID || "";
    if (!appId) throw new Error("TIKTOK_APP_ID is not configured");
    const result = await fetchTikTokApi({
      path: "oauth2/advertiser/get",
      token,
      params: { app_id: appId, secret: process.env.TIKTOK_APP_SECRET || "" }
    });
    advertiserIds = (result.data?.list || result.data?.advertiser_ids || [])
      .map((item) => String(item.advertiser_id || item.id || item))
      .filter(Boolean);
  }
  if (!advertiserIds.length) return [];

  try {
    const info = await fetchTikTokApi({
      path: "advertiser/info",
      token,
      params: {
        advertiser_ids: advertiserIds,
        fields: ["advertiser_id", "name", "status", "currency", "timezone"]
      }
    });
    return (info.data?.list || []).map((account) => ({
      id: String(account.advertiser_id),
      name: account.name || String(account.advertiser_id),
      currency: account.currency || "USD",
      status: account.status || "",
      timezone: account.timezone || ""
    }));
  } catch {
    return advertiserIds.map((id) => ({ id, name: id, currency: "USD" }));
  }
}

const REPORT_METRICS = [
  "spend", "impressions", "clicks", "ctr", "cpc", "cpm", "reach", "frequency",
  "complete_payment", "cost_per_complete_payment", "total_complete_payment_rate",
  "complete_payment_roas"
];

const NAME_METRIC = {
  campaign: "campaign_name",
  adgroup: "adgroup_name",
  ad: "ad_name"
};

const DIMENSION = {
  campaign: "campaign_id",
  adgroup: "adgroup_id",
  ad: "ad_id"
};

function numeric(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

const PARENT_METRICS = { campaign: [], adgroup: ["campaign_name"], ad: ["campaign_name", "adgroup_name"] };

export async function fetchTikTokReport({ token, advertiserId, level = "campaign", startDate, endDate, retryDelayMs = 1200 }) {
  const dimension = DIMENSION[level] || DIMENSION.campaign;
  const parents = PARENT_METRICS[level] || [];
  const metrics = [NAME_METRIC[level] || NAME_METRIC.campaign, ...parents, ...REPORT_METRICS];
  const items = [];
  let pageInfo = null;
  for (let page = 1; page <= 20; page++) {
    const url = buildTikTokApiUrl("report/integrated/get", {
      advertiser_id: String(advertiserId),
      service_type: "AUCTION",
      report_type: "BASIC",
      data_level: `AUCTION_${level === "adgroup" ? "ADGROUP" : level.toUpperCase()}`,
      dimensions: [dimension],
      metrics,
      start_date: startDate,
      end_date: endDate,
      page,
      page_size: 1000
    });
    const read = async () => {
      const response = await fetch(url, { cache: "no-store", headers: { "Access-Token": token }, signal: AbortSignal.timeout(25_000) });
      return { response, payload: await response.json().catch(() => ({})) };
    };
    let { response, payload } = await read();
    // "App ... reaches the QPS limit 10" counts every request of the TikTok app in that second. Wait it out once.
    if (/QPS limit/i.test(payload.message || "")) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      ({ response, payload } = await read());
    }
    if (!response.ok || Number(payload.code || 0) !== 0) {
      throw Object.assign(new Error(payload.message || "TikTok report request failed"), {
        status: response.status || 502,
        requestId: payload.request_id || ""
      });
    }
    items.push(...(payload.data?.list || []));
    pageInfo = payload.data?.page_info || null;
    if (page >= Number(pageInfo?.total_page || 1)) break;
  }
  if (Number(pageInfo?.total_page || 1) > 20) throw new Error("TikTok report incomplete");
  const rows = items.map((item) => {
    const dimensions = item.dimensions || {};
    const values = item.metrics || {};
    const spend = numeric(values.spend);
    const purchases = numeric(values.complete_payment);
    // TikTok names its monetary purchase-value field total_complete_payment_rate.
    const revenue = numeric(values.total_complete_payment_rate);
    return {
      id: String(dimensions[dimension] || values[dimension] || ""),
      name: values[NAME_METRIC[level]] || dimensions[NAME_METRIC[level]] || String(dimensions[dimension] || "Unnamed"),
      ...Object.fromEntries(parents.map((key) => [key, values[key] || null])),
      spend,
      impressions: numeric(values.impressions),
      clicks: numeric(values.clicks),
      reach: numeric(values.reach),
      frequency: numeric(values.frequency),
      purchases,
      revenue,
      roas: numeric(values.complete_payment_roas) || (spend ? revenue / spend : 0),
      cpa: numeric(values.cost_per_complete_payment) || (purchases ? spend / purchases : 0),
      ctr: numeric(values.ctr),
      cpc: numeric(values.cpc),
      cpm: numeric(values.cpm)
    };
  });
  const summary = rows.reduce((total, row) => {
    for (const key of ["spend", "impressions", "clicks", "reach", "purchases", "revenue"]) total[key] += numeric(row[key]);
    return total;
  }, { spend: 0, impressions: 0, clicks: 0, reach: 0, purchases: 0, revenue: 0 });
  summary.roas = summary.spend ? summary.revenue / summary.spend : 0;
  summary.cpa = summary.purchases ? summary.spend / summary.purchases : 0;
  summary.ctr = summary.impressions ? (summary.clicks / summary.impressions) * 100 : 0;
  summary.cpc = summary.clicks ? summary.spend / summary.clicks : 0;
  summary.cpm = summary.impressions ? (summary.spend / summary.impressions) * 1000 : 0;
  return { rows, summary, pageInfo };
}
