import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { trustedPerformanceOrigin, workspaceCookie } from "../../../../lib/performanceRequest.mjs";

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

async function buildOverview(request) {
  const params = new URL(request.url).searchParams;
  const preset = params.get("date_preset") || "last_30d";
  const query = new URLSearchParams(params);
  const baseUrl = getBaseUrl(request);
  const [ads, store] = await Promise.all([
    fetchJson(baseUrl + "/api/performance/spend?" + query, request, 55000),
    fetchJson(baseUrl + "/api/salla/summary?date_preset=" + encodeURIComponent(preset), request, 50000)
  ]);
  const report = ads.success ? ads.data : null;
  const spendRows = report?.rows || ["Meta Ads", "Snapchat Ads", "TikTok Ads", "Google Ads"].map(source => ({ source, spend: null, data_status: "unavailable", error: "تعذر جلب بيانات المنصة" }));
  const sources = spendRows.map(row => ({
    ...row, type: "ads", spend_status: row.data_status, spend_error: row.error,
    clicks: row.clicks ?? null, purchases: row.purchases ?? null, sales: row.sales ?? null,
    cost_per_purchase: row.purchases > 0 && row.spend !== null ? row.spend / row.purchases : null,
    roas: row.sales !== null && row.sales !== undefined && row.spend > 0 ? row.sales / row.spend : null
  }));
  const totals = report?.totals || { available: null, total: null, complete: false, included: [], missing: ["meta", "snapchat", "tiktok", "google_ads"] };
  const storeData = store.success ? store.data : null;
  const storeName = storeData?.source === "crm" ? "CRM" : "Salla";
  const storeAvailable = storeData?.complete === true;
  const sum = key => sources.every(row => row[key] !== null && row[key] !== undefined) ? sources.reduce((n, row) => n + row[key], 0) : null;
  const attributed = sum("sales"), purchases = sum("purchases"), clicks = sum("clicks");
  const actualSales = storeAvailable ? storeData.total_sales : null;
  const actualOrders = storeAvailable ? storeData.total_orders : null;
  const summary = {
    total_sales: actualSales, total_purchases: actualOrders, sales_source: storeAvailable ? storeName : "unavailable",
    total_ads_spend: totals.total, available_ads_spend: totals.available, total_ads_sales: attributed,
    platform_attributed_sales: attributed, platform_attributed_purchases: purchases,
    total_clicks: clicks, total_organic_sales: null, total_other_sales: null,
    actual_roas: actualSales !== null && totals.total > 0 ? actualSales / totals.total : null,
    ads_roas: attributed !== null && totals.total > 0 ? attributed / totals.total : null,
    cost_per_purchase: actualOrders > 0 && totals.total !== null ? totals.total / actualOrders : null,
    average_order_value: storeAvailable ? storeData.average_order_value : null
  };
  sources.push({ source: "Total", type: "total", spend: totals.available, clicks, purchases, sales: attributed,
    cost_per_purchase: purchases > 0 && totals.total !== null ? totals.total / purchases : null, roas: summary.ads_roas });
  return NextResponse.json({
    success: true, version: "performance-overview-v5-live-sales", data_status: totals.complete && storeAvailable && attributed !== null ? "complete" : "partial",
    base_currency: "SAR", date_preset: preset, summary, sources,
    store: { ...storeData, error: storeData?.error || store.error || null },
    spend_sources: spendRows, spend_totals: totals,
    debug: [...spendRows.map(row => ({ source: row.source, success: row.data_status === "complete" && ["complete", "stale", "pending"].includes(row.metrics_status), error: row.error || row.metrics_error || null })),
      { source: storeName, success: storeAvailable, error: storeData?.error || store.error || null }],
    note: "سلة (مباشرة أو عن طريق الـCRM) مصدر مبيعات المتجر والطلبات، مع استبعاد الملغي والمسترجع. جدول الإعلانات يعرض ما تنسبه كل منصة لنفسها؛ قد تتداخل المشتريات بين المنصات ولا تساوي مبيعات المتجر. العملات SAR وUSD فقط؛ USD × 3.75. TikTok وGoogle حسب إعدادات إسناد الحساب وSnapchat على 7/1."
  }, { headers: { "Cache-Control": "private, no-store" } });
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
