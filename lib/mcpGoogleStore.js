// Google Ads and store data for the MCP server, for a workspace the caller
// has already been authorized for.
import { accountLine, getAdAccounts, getTikTokInsightsForWorkspace, totals } from "./mcpWorkspaceData";
import { mapWithConcurrency } from "./mcpConnections.mjs";
import { presetRange } from "./mcpDateRange.mjs";
import { getGoogleAdsConnectionForWorkspace } from "./googleAdsConnection";
import { discoverGoogleReportingAccounts } from "./googleAdsReporting.mjs";
import { GOOGLE_CHANGE_DAYS, fetchGoogleChanges, fetchGoogleInsights, withoutPurchases } from "./googleAdsInsights.mjs";
import { getCrmConnectionForWorkspace } from "./crmConnection";
import { fetchCrmStore } from "./crmStore.mjs";
import { averageHours, riyadhClock } from "./storeHours.mjs";
import { getStoreHours } from "./storeHoursData";
import { getSallaConnectionForWorkspace } from "./sallaToken";
import { fetchSallaOrders, summarizeSallaOrders } from "./sallaLive.mjs";
import { toSAR } from "./currency";

async function googleAccounts(workspaceId) {
  const connection = await getGoogleAdsConnectionForWorkspace(workspaceId);
  if (!connection?.access_token) return null;
  const { accounts, incomplete } = await discoverGoogleReportingAccounts(connection.access_token);
  return { token: connection.access_token, accounts: accounts.filter((a) => !a.manager && !a.metadata_unavailable), incomplete };
}

export async function listGoogleAccountsForWorkspace(workspaceId) {
  try {
    const google = await googleAccounts(workspaceId);
    if (!google) return { connected: false, accounts: [] };
    return {
      connected: true,
      accounts: google.accounts.map(({ id, name, currency, timezone }) => ({ id, name, currency, timezone })),
      ...(google.incomplete ? { discovery_error: "Some Google Ads accounts could not be read" } : {})
    };
  } catch (error) {
    return { connected: true, accounts: [], discovery_error: error.message };
  }
}

async function googleAccount(workspaceId, accountId) {
  const google = await googleAccounts(workspaceId);
  if (!google) throw new Error("Google Ads is not connected for this workspace.");
  const account = google.accounts.find((a) => a.id === accountId);
  if (!account) throw new Error(`account ${accountId} is not readable with the connected Google login. Use list_ad_accounts to see valid IDs.`);
  return { token: google.token, account };
}

const accountInfo = (account) => ({ account_id: account.id, account_name: account.name, currency: account.currency, timezone: account.timezone });

export async function getGoogleInsightsForWorkspace({ workspaceId, accountId, datePreset, range, level, campaignId, daily, limit }) {
  const { token, account } = await googleAccount(workspaceId, accountId);
  const { since, until } = range || presetRange(datePreset);
  const { rows, ...result } = await fetchGoogleInsights({ token, account, level, range: { since, until }, daily, campaignId });
  return { ...accountInfo(account), start_date: since, end_date: until, ...result, rows_total: rows.length, rows: rows.slice(0, limit) };
}

export async function getGoogleChangesForWorkspace({ workspaceId, accountId, datePreset, range, campaignId, limit, now = new Date() }) {
  const wanted = range || presetRange(datePreset, now);
  const oldest = new Date(Date.parse(presetRange("today", now).since) - (GOOGLE_CHANGE_DAYS - 1) * 86400000).toISOString().slice(0, 10);
  if (wanted.until < oldest) throw new Error(`Google keeps edits for ${GOOGLE_CHANGE_DAYS} days only; the oldest day available is ${oldest}.`);
  const since = wanted.since < oldest ? oldest : wanted.since;
  const { token, account } = await googleAccount(workspaceId, accountId);
  const result = await fetchGoogleChanges({ token, account, range: { since, until: wanted.until }, campaignId, limit });
  return {
    ...accountInfo(account), start_date: since, end_date: wanted.until, ...result,
    ...(since !== wanted.since ? { note: `Google has no edits before ${oldest}; the requested start was moved to it.` } : {}),
    ...(result.complete ? {} : { limit_note: "More edits exist; raise limit or shorten the range." })
  };
}

// The CRM wins when it is connected. If it fails, the call fails: the Salla
// connection may be another store.
export async function getStoreSalesForWorkspace({ workspaceId, datePreset, range }) {
  const { since, until } = range || presetRange(datePreset);
  const crm = await getCrmConnectionForWorkspace(workspaceId);
  if (crm) {
    const { daily, ...store } = await fetchCrmStore({ endpoint: crm.endpoint, since, until });
    return { source: "crm", store_name: crm.store_name, currency: "SAR", ...store };
  }
  const connection = await getSallaConnectionForWorkspace(workspaceId);
  if (!connection?.access_token) throw new Error("no store is connected. Connect the CRM or Salla on the Connections page.");
  const result = await fetchSallaOrders({ accessToken: connection.access_token, since, until, timeBudgetMs: 35000 });
  return {
    source: "salla", store_name: connection.account_name || "Salla", currency: connection.account_currency || "SAR",
    complete: result.complete, date_range: { since, until }, ...summarizeSallaOrders(result.orders, { since, until })
  };
}

// One reply stays readable: past this many days only averages are returned.
export const MAX_HOURLY_DAYS = 93;

export async function getStoreHoursForWorkspace({ workspaceId, datePreset, range }) {
  const wanted = range || presetRange(datePreset), today = riyadhClock().day;
  const since = wanted.since, until = wanted.until > today ? today : wanted.until;
  const crm = await getCrmConnectionForWorkspace(workspaceId);
  if (!crm) throw new Error("hours need the CRM. Connect it on the Connections page.");
  let live = null, live_error;
  if (until === today) {
    try {
      const { totals } = await fetchCrmStore({ endpoint: crm.endpoint, since: today, until: today });
      live = { orders: totals.valid_orders, revenue: totals.revenue };
    } catch (error) { live_error = `The current hour is missing: ${error.message}`; }
  }
  const days = await getStoreHours({ workspaceId, since, until, live });
  // The hour still running would pull the averages down.
  const finished = days.filter(({ day }) => day < today);
  return {
    source: "crm", store_name: crm.store_name, currency: "SAR", timezone: "Asia/Riyadh", date_range: { since, until },
    note: "hours: 24 [orders, revenue] pairs, hour 0 to 23; null = unknown, not zero. Cancelled and returned orders are left out. source orders = exact order times; readings = differences between hourly totals.",
    ...(live_error ? { live_error } : {}),
    days_without_hours: days.filter(({ hours }) => !hours.some(Boolean)).map(({ day }) => day),
    averages: averageHours(finished),
    ...(days.length > MAX_HOURLY_DAYS ? { days_note: `Ask for ${MAX_HOURLY_DAYS} days or less to get each day.` } : { days: days.filter(({ hours }) => hours.some(Boolean)) })
  };
}

// Starts the TikTok, Google and store reads; resolves to a function that
// combines them with the Meta + Snapchat overview once that is ready.
export async function getAllPlatformsForWorkspace({ workspaceId, datePreset, range }) {
  const errors = [];
  const fails = (platform, account) => (error) => {
    errors.push({ platform, ...(account ? { account_id: account.id, account_name: account.name } : {}), error: error.message });
    return null;
  };
  // Every read has its own limit so the request stays inside its 60 seconds.
  const within = (task, ms = 45000) => {
    let timer;
    return Promise.race([task, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error("timed out")), ms); })]).finally(() => clearTimeout(timer));
  };
  const dates = range || presetRange(datePreset);

  const tiktokTask = within((async () => {
    const { tiktok } = await getAdAccounts(workspaceId, { discoverLive: false });
    const lines = await mapWithConcurrency(tiktok.accounts, 4, (account) =>
      getTikTokInsightsForWorkspace({ workspaceId, accountId: account.id, datePreset, level: "campaign", range })
        .then((result) => {
          if (!result.success) throw new Error(result.message);
          return accountLine({ platform: "tiktok", account, summary: { ...result.summary, currency: account.currency || result.summary?.currency } });
        })
        .catch(fails("tiktok", account)));
    return lines.filter(Boolean);
  })()).catch(fails("tiktok"));

  const googleTask = within((async () => {
    const google = await googleAccounts(workspaceId);
    if (!google) throw new Error("Google Ads is not connected for this workspace.");
    if (google.incomplete) fails("google_ads")(new Error("Some Google Ads accounts could not be read"));
    const lines = await mapWithConcurrency(google.accounts, 4, (account) =>
      fetchGoogleInsights({ token: google.token, account, level: "account", range: { since: dates.since, until: dates.until } })
        .then(({ summary, purchases_error }) => {
          if (purchases_error) fails("google_ads", account)(new Error(`purchases missing: ${purchases_error}`));
          const line = accountLine({ platform: "google_ads", account, summary: { ...summary, currency: account.currency } });
          return purchases_error ? withoutPurchases(line) : line;
        })
        .catch(fails("google_ads", account)));
    return lines.filter(Boolean);
  })()).catch(fails("google_ads"));

  const storeTask = within(getStoreSalesForWorkspace({ workspaceId, datePreset, range })).catch(fails("store"));
  const [tiktok, google, store] = await Promise.all([tiktokTask, googleTask, storeTask]);

  return (overview) => {
    const lines = [...overview.accounts, ...(tiktok || []), ...(google || [])].sort((a, b) => b.spend_sar - a.spend_sar);
    const adsMissing = overview.errors.some((e) => e.platform !== "ga4") || errors.some((e) => e.platform !== "store");
    const sum = (list) => (list.some((line) => line.purchases === null) ? withoutPurchases(totals(list)) : totals(list));
    return {
      ads_complete: !adsMissing,
      totals: sum(lines),
      by_platform: { ...overview.by_platform, tiktok: totals(tiktok || []), google_ads: sum(google || []) },
      accounts: lines,
      store: store && {
        source: store.source, store_name: store.store_name, complete: store.complete, currency: store.currency,
        orders: store.totals.valid_orders, revenue: store.totals.revenue, revenue_sar: toSAR(store.totals.revenue, store.currency),
        average_order_value: store.totals.avg_order_value
      },
      errors,
      notes: [
        "accounts can belong to different brands. Compare the store only with the ad accounts of the same brand.",
        "null purchases, revenue, roas or cpa means a platform's purchases could not be read (see errors); spend is still right.",
        "Platforms claim overlapping purchases; their sum is not store orders.",
        "TikTok and Google use the attribution set in each account."
      ]
    };
  };
}
