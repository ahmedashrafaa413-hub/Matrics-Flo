
import { getPlatformConnection } from "./platformConnections";
import { getMetaToken } from "./metaToken";
import { fetchMetaInsights } from "./metaInsights.mjs";
import { getSnapchatToken } from "./snapchatToken";
import { getTikTokToken } from "./tiktokToken";
import { fetchTikTokAdvertisers, buildTikTokApiUrl } from "./tiktokApi.mjs";
import { getGoogleAdsConnection } from "./googleAdsConnection";
import { readGoogleSpend } from "./googleAdsReporting.mjs";
import { collectSpend, finiteAmount, spendRange, snapSpendPayload } from "./unifiedSpend.mjs";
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
        name: account.account_name, timezone: account.metadata?.timezone, complete: true };
    },
    snapchat: async accountId => {
      if (!/^[a-f0-9-]{36}$/i.test(accountId)) throw new Error("Invalid Snapchat account");
      const account = await accountConnection(request, "snapchat", accountId);
      const token = await getSnapchatToken(request);
      const { startTime, endTime } = snapchatTimeRange(range);
      const params = new URLSearchParams({ granularity: "TOTAL", fields: "spend", start_time: startTime, end_time: endTime });
      const data = await jsonFetch("https://adsapi.snapchat.com/v1/adaccounts/" + accountId + "/stats?" + params,
        { headers: { Authorization: "Bearer " + token } });
      return { spend: snapSpendPayload(data), currency: account.account_currency, name: account.account_name, timezone: "Asia/Riyadh", complete: true };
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
      let spend = 0, pages = 1;
      const deadline = Date.now() + 20000;
      for (let page = 1; page <= pages; page++) {
        if (page > 20 || Date.now() > deadline) throw new Error("TikTok spend report incomplete");
        const data = await jsonFetch(buildTikTokApiUrl("report/integrated/get", {
          advertiser_id: accountId, service_type: "AUCTION", report_type: "BASIC", data_level: "AUCTION_CAMPAIGN",
          dimensions: ["campaign_id"], metrics: ["spend"], start_date: range.since, end_date: range.until, page, page_size: 1000
        }), { headers: { "Access-Token": token } });
        if (Number(data.code || 0) !== 0 || !Array.isArray(data.data?.list)) throw new Error("TikTok spend unavailable");
        const totalPage = Number(data.data.page_info?.total_page);
        if (!Number.isInteger(totalPage) || totalPage < 0) throw new Error("TikTok pagination unavailable");
        pages = Math.max(1, totalPage);
        for (const row of data.data.list) {
          const value = finiteAmount(row.metrics?.spend);
          if (value === null) throw new Error("TikTok spend field unavailable");
          spend += value;
        }
      }
      return { spend, currency: account.currency, name: account.name, timezone: account.timezone, complete: true };
    },
    google_ads: async accountId => {
      const { connection } = await getGoogleAdsConnection(request);
      if (!connection) throw new Error("Google Ads not connected");
      return readGoogleSpend({ token: connection.access_token, accountId, managerId: selection.google_manager || "", range });
    }
  };
  const bounded = Object.fromEntries(Object.entries(adapters).map(([key, adapter]) => [key, async id => {
    let timer;
    try { return await Promise.race([adapter(id), new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("Spend source timed out")), 26000); })]); }
    finally { clearTimeout(timer); }
  }]));
  return collectSpend({ selection, adapters: bounded, range });
}
