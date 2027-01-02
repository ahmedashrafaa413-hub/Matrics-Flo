
import { getPlatformConnection } from "./platformConnections";
import { getMetaToken } from "./metaToken";
import { fetchMetaInsights } from "./metaInsights.mjs";
import { getSnapchatToken } from "./snapchatToken";
import { getTikTokToken } from "./tiktokToken";
import { fetchTikTokAdvertisers, buildTikTokApiUrl } from "./tiktokApi.mjs";
import { getGoogleAdsConnection } from "./googleAdsConnection";
import { readGoogleSpend } from "./googleAdsReporting.mjs";
import { collectSpend, finiteAmount, spendRange, snapSpendPayload } from "./unifiedSpend.mjs";
import { savedTotals } from "./snapchatTotals.mjs";
import { readSnapchatTotals } from "./snapchatTotalsData";
import { snapFetch } from "./snapchatApi";
import { snapchatTimeRange } from "./mcpDateRange.mjs";

async function jsonFetch(url, options) {
  const response = await fetch(url, { ...options, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000) });
  const data = await response.json();
  if (!response.ok || !data) throw new Error("Provider unavailable");
  return data;
}
async function accountConnection(request, provider, accountId) {
  const { connection } = await getPlatformConnection({ request, provider, accountId, requireConnected: false });
  if (!connection || connection.account_id !== accountId) throw new Error("Account is not connected to this workspace");
  return connection;
}
export async function unifiedSpendForRequest(request, selection, preset) {
  const range = spendRange(preset);
  const adapters = {
    meta: async accountId => {
      const account = await accountConnection(request, "meta", accountId);
      const token = await getMetaToken(request);
      const result = await fetchMetaInsights({ token, accountId, level: "account", since: range.since, until: range.until, datePreset: preset });
      return { spend: result.summary?.spend, currency: result.currency || account.account_currency,
        name: account.account_name, timezone: account.metadata?.timezone, complete: true,
        clicks: result.summary?.clicks, impressions: result.summary?.impressions, purchases: result.summary?.purchases, sales: result.summary?.purchase_value ?? result.summary?.revenue,
        attribution: "إعدادات إسناد حساب Meta" };
    },
    snapchat: async accountId => {
      if (!/^[a-f0-9-]{36}$/i.test(accountId)) throw new Error("Invalid Snapchat account");
      const [account, token] = await Promise.all([accountConnection(request, "snapchat", accountId), getSnapchatToken(request)]);
      const { startTime, endTime } = snapchatTimeRange(range);
      const params = new URLSearchParams({ granularity: "TOTAL", fields: "spend", start_time: startTime, end_time: endTime });
      // Spend is one live call. Conversions need a call per campaign, so they come from
      // the last saved answer; the page asks /api/snapchat/totals for a new one.
      const [data, metrics] = await Promise.all([
        // snapFetch waits and retries when Snapchat is busy, which is likely right after a totals refresh.
        snapFetch("https://adsapi.snapchat.com/v1/adaccounts/" + accountId + "/stats?" + params, token).then(result => {
          if (result.ok && result.data) return result.data;
          console.error(`[unified-spend] snapchat spend failed status=${result.status}`);
          throw new Error("Provider unavailable");
        }),
        readSnapchatTotals({ workspaceId: account.workspace_id, accountId, ...range })
          .then(rows => {
            const saved = savedTotals(rows, range, account.metadata?.timezone);
            return { ...saved.totals, metrics_status: saved.status, metrics_as_of: saved.as_of };
          })
          .catch(() => ({ metrics_status: "unavailable", metrics_error: "تعذر تحميل تحويلات Snapchat؛ الصرف مستقل ومتاح" }))
      ]);
      return { ...metrics, attribution: "7 أيام نقر / يوم مشاهدة — وقت التحويل", spend: snapSpendPayload(data), currency: account.account_currency, name: account.account_name, timezone: "Asia/Riyadh", complete: true };
    },
    tiktok: async accountId => {
      if (!/^\d{8,30}$/.test(accountId)) throw new Error("Invalid TikTok account");
      const token = await getTikTokToken(request);
      if (!token) throw new Error("TikTok is not connected");
      const allowed = await fetchTikTokAdvertisers(token);
      if (!allowed.some(account => String(account.id) === accountId)) throw new Error("TikTok account is not authorized");
      const info = await jsonFetch(buildTikTokApiUrl("advertiser/info", { advertiser_ids: [accountId], fields: ["advertiser_id", "name", "currency", "timezone"] }), { headers: { "Access-Token": token } });
      if (Number(info.code || 0) !== 0) throw new Error("TikTok account metadata unavailable");
      const account = info.data?.list?.find(row => String(row.advertiser_id) === accountId);
      if (!account?.currency) throw new Error("TikTok currency unavailable");
      let spend = 0, clicks = 0, impressions = 0, purchases = 0, sales = 0, pages = 1;
      let metricsComplete = true;
      const deadline = Date.now() + 20000;
      for (let page = 1; page <= pages; page++) {
        if (page > 20 || Date.now() > deadline) throw new Error("TikTok spend report incomplete");
        const data = await jsonFetch(buildTikTokApiUrl("report/integrated/get", {
          advertiser_id: accountId, service_type: "AUCTION", report_type: "BASIC", data_level: "AUCTION_CAMPAIGN",
          dimensions: ["campaign_id"], metrics: ["spend", "clicks", "impressions", "complete_payment", "total_complete_payment_rate"], start_date: range.since, end_date: range.until, page, page_size: 1000
        }), { headers: { "Access-Token": token } });
        if (Number(data.code || 0) !== 0 || !Array.isArray(data.data?.list)) throw new Error("TikTok spend unavailable");
        const totalPage = Number(data.data.page_info?.total_page);
        if (!Number.isInteger(totalPage) || totalPage < 0) throw new Error("TikTok pagination unavailable");
        pages = Math.max(1, totalPage);
        for (const row of data.data.list) {
          const value = finiteAmount(row.metrics?.spend);
          if (value === null) throw new Error("TikTok spend field unavailable");
          spend += value;
          const m = row.metrics || {};
          if ([m.clicks, m.impressions, m.complete_payment, m.total_complete_payment_rate].some(v => finiteAmount(v) === null)) metricsComplete = false;
          clicks += finiteAmount(m.clicks) || 0;
          impressions += finiteAmount(m.impressions) || 0;
          purchases += finiteAmount(m.complete_payment) || 0;
          sales += finiteAmount(m.total_complete_payment_rate) || 0;
        }
      }
      return { spend, ...(metricsComplete ? { clicks, impressions, purchases, sales, metrics_status: "complete" } : { metrics_status: "unavailable", metrics_error: "لم ترجع TikTok حقول التحويلات كاملة" }), attribution: "مشتريات الموقع — إعدادات إسناد TikTok للحساب", currency: account.currency, name: account.name, timezone: account.timezone, complete: true };
    },
    google_ads: async accountId => {
      const { connection } = await getGoogleAdsConnection(request);
      if (!connection) throw new Error("Google Ads not connected");
      return readGoogleSpend({ token: connection.access_token, accountId, managerId: selection.google_manager || "", range, includeMetrics: true });
    }
  };
  const bounded = Object.fromEntries(Object.entries(adapters).map(([key, adapter]) => [key, async id => {
    let timer;
    try { return await Promise.race([adapter(id), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Spend source timed out")), 50000); })]); }
    finally { clearTimeout(timer); }
  }]));
  return collectSpend({ selection, adapters: bounded, range });
}
