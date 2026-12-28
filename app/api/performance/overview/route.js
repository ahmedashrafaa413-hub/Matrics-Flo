import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { trustedPerformanceOrigin, workspaceCookie } from "../../../../lib/performanceRequest.mjs";
import { safeNumber, safeDivide, toSAR } from "../../../../lib/currency";
import { buildPerformanceSummary } from "../../../../lib/performanceSummary.mjs";
import { sourceAvailability, applyPerformanceAvailability } from "../../../../lib/performanceAvailability.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function getBaseUrl(request) {
  return trustedPerformanceOrigin();
}

function getCookieHeader(request) {
  return request.headers.get("cookie") || "";
}

async function fetchJson(url, request, timeoutMs = 20000) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const cookieHeader = getCookieHeader(request);

    const response = await fetch(url, {
      method: "GET",
      cache: "no-store",
      redirect: "error",
      headers: {
        Accept: "application/json",
        ...(cookieHeader ? { Cookie: cookieHeader } : {})
      },
      signal: controller.signal
    });

    const text = await response.text();

    let data = null;

    try {
      data = JSON.parse(text);
    } catch {
      return {
        success: false,
        error: "Invalid response from data source",
        status: response.status,
        data: null
      };
    }

    if (!response.ok || data?.success === false) {
      return {
        success: false,
        error:
          data?.error?.message ||
          data?.error ||
          `Request failed: ${response.status}`,
        status: response.status,
        data
      };
    }

    return {
      success: true,
      data
    };
  } catch (error) {
    return {
      success: false,
      error:
        error?.name === "AbortError"
          ? "انتهت مهلة تحميل المصدر"
          : error.message,
      data: null
    };
  } finally {
    clearTimeout(timeout);
  }
}

function normalizeSource({
  source,
  type = "ads",
  spend = null,
  spendCurrency = "SAR",
  clicks = null,
  purchases = null,
  sales = null,
  salesCurrency = "SAR",
  impressions = null
}) {
  const metric = value => value === null || value === undefined || value === "" || !Number.isFinite(Number(value)) ? null : Number(value);
  const spendOriginal = metric(spend);
  const salesOriginal = metric(sales);

  const spendSAR = spendOriginal === null ? null : toSAR(spendOriginal, spendCurrency);
  const salesSAR = salesOriginal === null ? null : toSAR(salesOriginal, salesCurrency);

  const normalizedClicks = metric(clicks);
  const normalizedPurchases = metric(purchases);

  return {
    source,
    type,
    currency: "SAR",

    spend: spendSAR,
    spend_original: spendOriginal,
    spend_currency: spendCurrency,

    clicks: normalizedClicks,
    impressions: metric(impressions),
    purchases: normalizedPurchases,

    cost_per_purchase: spendSAR !== null && normalizedPurchases > 0 ? spendSAR / normalizedPurchases : null,

    sales: salesSAR,
    sales_original: salesOriginal,
    sales_currency: salesCurrency,

    roas: salesSAR !== null && spendSAR > 0 ? salesSAR / spendSAR : null
  };
}

function getMetaSummary(metaResult) {
  return metaResult.data?.summary || metaResult.data?.data?.[0] || {};
}

function getSnapchatSummary(snapResult) {
  return snapResult.data?.summary || {};
}

function getSallaSummary(sallaResult) {
  return sallaResult.data?.summary || sallaResult.data || {};
}

function getSelectedAccountCurrency(accountId, source, fallback) {
  const found = source.find((account) => account.id === accountId);
  return found?.currency || found?.account_currency || fallback;
}

async function buildOverview(request) {
  const { searchParams } = new URL(request.url);

  const baseUrl = getBaseUrl(request);

  const datePreset = searchParams.get("date_preset") || "last_30d";

  const metaAccountId = searchParams.get("meta_account_id") || "";
  const snapchatAccountId = searchParams.get("snapchat_account_id") || "";

  let metaCurrency = searchParams.get("meta_currency") || "USD";
  let snapchatCurrency = searchParams.get("snapchat_currency") || "USD";
  const sallaCurrency = searchParams.get("salla_currency") || "SAR";

  const sources = [];
  const debug = [];

  const [metaAccountsResult, snapAccountsResult] = await Promise.all([
    fetchJson(`${baseUrl}/api/meta/accounts`, request),
    fetchJson(`${baseUrl}/api/snapchat/accounts`, request)
  ]);

  const metaAccounts = Array.isArray(metaAccountsResult.data?.data)
    ? metaAccountsResult.data.data
    : [];

  if (metaAccountId) {
    metaCurrency = getSelectedAccountCurrency(
      metaAccountId,
      metaAccounts,
      metaCurrency
    );
  }

  const snapAccounts = Array.isArray(snapAccountsResult.data?.data)
    ? snapAccountsResult.data.data
    : [];

  if (snapchatAccountId) {
    snapchatCurrency = getSelectedAccountCurrency(
      snapchatAccountId,
      snapAccounts,
      snapchatCurrency
    );
  }

  const metaPromise = metaAccountId
    ? fetchJson(
        `${baseUrl}/api/meta/insights` +
          `?account_id=${encodeURIComponent(metaAccountId)}` +
          `&level=account` +
          `&date_preset=${encodeURIComponent(datePreset)}`,
        request
      )
    : Promise.resolve({ success: false, error: "لم يتم اختيار حساب Meta", data: null });

  const snapPromise = snapchatAccountId
    ? fetchJson(
        `${baseUrl}/api/snapchat/data` +
          `?account_id=${encodeURIComponent(snapchatAccountId)}` +
          `&level=account` +
          `&date_preset=${encodeURIComponent(datePreset)}`,
        request
      )
    : Promise.resolve({ success: false, error: "لم يتم اختيار حساب Snapchat", data: null });

  const sallaPromise = fetchJson(
    `${baseUrl}/api/salla/summary?date_preset=${encodeURIComponent(datePreset)}`,
    request
  );

  const spendParams = new URLSearchParams({ date_preset: datePreset });
  for (const key of ["meta_account_id", "snapchat_account_id", "tiktok_account_id", "google_ads_account_id", "google_manager_id"]) {
    if (searchParams.get(key)) spendParams.set(key, searchParams.get(key));
  }
  const [metaResult, snapResult, sallaResult, spendResult] = await Promise.all([
    metaPromise, snapPromise, sallaPromise,
    fetchJson(baseUrl + "/api/performance/spend?" + spendParams, request, 35000)
  ]);

  if (metaAccountId) {

    debug.push({
      source: "Meta Ads",
      success: metaResult.success,
      error: metaResult.error || null,
      assumed_currency: metaCurrency
    });

    const summary = getMetaSummary(metaResult);

    sources.push(
      normalizeSource({
        source: "Meta Ads",
        type: "ads",
        spend: summary.spend,
        spendCurrency:
          summary.currency || summary.account_currency || metaCurrency,
        clicks: summary.clicks ?? summary.inline_link_clicks,
        impressions: summary.impressions,
        purchases: summary.purchases,
        sales: summary.purchase_value ?? summary.revenue,
        salesCurrency:
          summary.currency || summary.account_currency || metaCurrency
      })
    );
  } else {
    debug.push({
      source: "Meta Ads",
      success: false,
      error: "No Meta account selected",
      assumed_currency: metaCurrency
    });

    sources.push(
      normalizeSource({
        source: "Meta Ads",
        type: "ads",
        spendCurrency: metaCurrency,
        salesCurrency: metaCurrency
      })
    );
  }

  if (snapchatAccountId) {
    debug.push({
      source: "Snapchat Ads",
      success: snapResult.success,
      error: snapResult.error || null,
      partial_data: snapResult.data?.partial_data || false,
      rate_limited: snapResult.data?.rate_limited || false,
      assumed_currency: snapchatCurrency
    });

    const summary = getSnapchatSummary(snapResult);

    sources.push(
      normalizeSource({
        source: "Snapchat Ads",
        type: "ads",
        spend: summary.spend,
        spendCurrency:
          summary.currency || summary.account_currency || snapchatCurrency,
        clicks: summary.swipes ?? summary.clicks,
        impressions: summary.impressions,
        purchases: summary.purchases,
        sales: summary.revenue ?? summary.purchase_value,
        salesCurrency:
          summary.currency || summary.account_currency || snapchatCurrency
      })
    );
  } else {
    debug.push({
      source: "Snapchat Ads",
      success: false,
      error: "No Snapchat account selected",
      assumed_currency: snapchatCurrency
    });

    sources.push(
      normalizeSource({
        source: "Snapchat Ads",
        type: "ads",
        spendCurrency: snapchatCurrency,
        salesCurrency: snapchatCurrency
      })
    );
  }

  debug.push({
    source: "Salla",
    success: sallaResult.success,
    error: sallaResult.error || null,
    assumed_currency: sallaCurrency
  });

  const sallaSummary = getSallaSummary(sallaResult);

  const sallaTotalSales =
    safeNumber(sallaSummary.total_sales ?? sallaSummary.sales ?? sallaSummary.revenue);

  const sallaOrders =
    safeNumber(sallaSummary.total_orders ?? sallaSummary.orders ?? sallaSummary.purchases);

  const sallaSalesSAR = toSAR(sallaTotalSales, sallaCurrency);

  // Organic/other revenue is not measurable by subtracting overlapping platform attribution.
  sources.push(normalizeSource({ source: "Salla Organic / Other", type: "organic" }));

  const totalAdsSpendSAR = sources
    .filter((row) => row.type === "ads")
    .reduce((sum, row) => sum + safeNumber(row.spend), 0);

  const totalClicks = sources.reduce(
    (sum, row) => sum + safeNumber(row.clicks),
    0
  );

  const totalPurchases = sources.reduce(
    (sum, row) => sum + safeNumber(row.purchases),
    0
  );

  const totalSalesSAR =
    sallaSalesSAR ||
    sources.reduce((sum, row) => sum + safeNumber(row.sales), 0);

  const totalRow = normalizeSource({
    source: "Total",
    type: "total",
    spend: totalAdsSpendSAR,
    spendCurrency: "SAR",
    clicks: totalClicks,
    purchases: totalPurchases,
    sales: totalSalesSAR,
    salesCurrency: "SAR"
  });

  const rows = [...sources, totalRow];

  const states = {
    "Meta Ads": sourceAvailability(metaResult, Boolean(metaAccountId)),
    "Snapchat Ads": sourceAvailability(snapResult, Boolean(snapchatAccountId)),
    "Salla": sourceAvailability(sallaResult)
  };
  const valid = value => value !== undefined && value !== null && value !== "" && Number.isFinite(Number(value));
  const salesAvailable = states.Salla === "complete" && valid(sallaSummary.total_sales ?? sallaSummary.sales ?? sallaSummary.revenue);
  const purchasesAvailable = states.Salla === "complete" && valid(sallaSummary.total_orders ?? sallaSummary.orders ?? sallaSummary.purchases);
  const availability = applyPerformanceAvailability(buildPerformanceSummary(rows, {
    actualSalesAvailable: sallaResult.success, actualSales: sallaSalesSAR, actualPurchases: sallaOrders
  }), rows, states, { salesAvailable, purchasesAvailable });
  const complete = salesAvailable && purchasesAvailable && availability.summary.total_ads_spend !== null && availability.summary.total_ads_sales !== null && Object.values(states).every(state => state === "complete" || state === "not_selected");
  const liveSpend = spendResult.success ? spendResult.data : null;
  const spendRows = liveSpend?.rows || ["Meta Ads", "Snapchat Ads", "TikTok Ads", "Google Ads"].map(source => ({ source, spend: null, data_status: "unavailable", error: "تعذر تحميل الصرف" }));
  const finalRows = availability.sources.filter(row => row.type !== "total");
  for (const spend of spendRows) {
    let row = finalRows.find(row => row.source === spend.source);
    if (!row) { row = { source: spend.source, type: "ads", sales: null, purchases: null, clicks: null, impressions: null, cost_per_purchase: null, roas: null }; finalRows.push(row); }
    if (spend.source === "Snapchat Ads" && (!snapResult.data?.last_synced_at || Math.abs(Number(row.spend || 0) - Number(spend.spend || 0)) > 0.02)) {
      for (const metric of ["sales", "purchases", "clicks", "impressions", "cost_per_purchase", "roas"]) row[metric] = null;
    }
    Object.assign(row, { spend: spend.spend, spend_original: spend.spend_original, spend_currency: spend.spend_currency,
      currency: "SAR", account_id: spend.account_id, account_name: spend.account_name, spend_status: spend.data_status, spend_error: spend.error,
      timezone: spend.timezone, fetched_at: spend.fetched_at });
  }
  const spendTotals = liveSpend?.totals || { available: null, total: null, complete: false, included: [], missing: ["meta", "snapchat", "tiktok", "google_ads"] };
  const finalSummary = { ...availability.summary, total_ads_spend: spendTotals.total, available_ads_spend: spendTotals.available,
    total_ads_sales: null, platform_attributed_sales: null, ads_roas: null, total_clicks: null,
    actual_roas: salesAvailable && spendTotals.total > 0 ? sallaSalesSAR / spendTotals.total : null,
    cost_per_purchase: purchasesAvailable && sallaOrders > 0 && spendTotals.total !== null ? spendTotals.total / sallaOrders : null };
  finalRows.push({ source: "Total", type: "total", currency: "SAR", spend: spendTotals.available, spend_status: spendTotals.complete ? "complete" : "partial",
    sales: finalSummary.total_sales, purchases: finalSummary.total_purchases, clicks: null, roas: finalSummary.actual_roas, cost_per_purchase: finalSummary.cost_per_purchase });
  return NextResponse.json({
    success: true, data_status: complete && spendTotals.complete ? "complete" : "partial",
    version: "performance-overview-v4-availability",
    base_currency: "SAR", date_preset: datePreset,
    exchange_rates: { USD_SAR: 3.75 },
    summary: finalSummary, sources: finalRows, source_status: states, debug,
    spend_totals: spendTotals, spend_sources: spendRows,
    note: "الصرف يعرض Meta وSnapchat وTikTok وGoogle Ads بالريال. التحويل: USD × 3.75، وSAR دون تحويل؛ العملات الأخرى تحتاج سعرًا معتمدًا. تواريخ الفترة حسب توقيت الحساب لكل منصة. مبيعات الإعلانات الإجمالية غير مكتملة لحين دعم تحويلات كل المنصات." + (spendTotals.complete ? "" : " مجموع الصرف المتاح جزئي؛ راجع الحسابات والمنصات المستبعدة.")
  });
}

export async function GET(request) {
  try {
    const { workspace } = await getActiveWorkspace(request);
    const explicitWorkspaceId = new URL(request.url).searchParams.get("workspace_id");
    if (explicitWorkspaceId && explicitWorkspaceId !== workspace.id) {
      return NextResponse.json({ success: false, error: "Requested workspace must match the active workspace" }, { status: 403 });
    }
    const headers = new Headers(request.headers);
    headers.set("cookie", workspaceCookie(request.headers.get("cookie"), workspace.id));
    return await buildOverview(new Request(request, { headers }));
  } catch (error) {
    return NextResponse.json({ success: false, error: "Performance overview unavailable" }, { status: error.status || 500 });
  }
}
