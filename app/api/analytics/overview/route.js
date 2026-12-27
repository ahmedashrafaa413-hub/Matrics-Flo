import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { buildAnalyticsSnapshot, normalizeCampaign } from "../../../../lib/analyticsEngine.mjs";

export const dynamic = "force-dynamic";

const PREVIOUS_PRESET = {
  today: "yesterday"
};

async function readJson(url, cookie) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetch(url, { cache: "no-store", redirect: "error", signal: controller.signal, headers: cookie ? { Cookie: cookie } : {} });
    const data = await response.json();
    return { success: response.ok && data?.success !== false && !["partial", "incomplete", "error"].includes(data?.data_status), status: response.status, data };
  } catch (error) {
    return { success: false, status: 502, data: null, error: error.name === "AbortError" ? "Source timed out" : "Source unavailable" };
  } finally { clearTimeout(timer); }
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const trustedOrigin = process.env.VERCEL_ENV === "preview" && process.env.VERCEL_URL
      ? "https://" + process.env.VERCEL_URL
      : process.env.NODE_ENV === "production" ? "https://www.metricsflo.com" : "http://localhost:3000";
    const baseUrl = trustedOrigin;
    const datePreset = url.searchParams.get("date_preset") || "last_30d";
    const { workspace } = await getActiveWorkspace(request);
    const explicitWorkspaceId = url.searchParams.get("workspace_id");
    if (explicitWorkspaceId && explicitWorkspaceId !== workspace.id) {
      return NextResponse.json({ success: false, error: "Requested workspace must match the active workspace" }, { status: 403 });
    }
    // Pin downstream calls to the authorized workspace, including when the incoming cookie is absent.
    const cookie = (request.headers.get("cookie") || "").split(";")
      .map(part => part.trim()).filter(part => part && !part.startsWith("metricsflo_active_workspace="))
      .concat("metricsflo_active_workspace=" + encodeURIComponent(workspace.id)).join("; ");
    const previousPreset = PREVIOUS_PRESET[datePreset] || null;
    const metaAccountId = url.searchParams.get("meta_account_id") || "";
    const snapchatAccountId = url.searchParams.get("snapchat_account_id") || "";

    const performanceUrl = (preset) => {
      const params = new URLSearchParams({ date_preset: preset, salla_currency: "SAR" });
      if (metaAccountId) params.set("meta_account_id", metaAccountId);
      if (snapchatAccountId) params.set("snapchat_account_id", snapchatAccountId);
      return `${baseUrl}/api/performance/overview?${params}`;
    };

    const requests = [
      readJson(performanceUrl(datePreset), cookie),
      previousPreset
        ? readJson(performanceUrl(previousPreset), cookie)
        : Promise.resolve({ success: false, data: null, unavailable: true }),
      metaAccountId
        ? readJson(`${baseUrl}/api/meta/insights?account_id=${encodeURIComponent(metaAccountId)}&level=campaign&date_preset=${encodeURIComponent(datePreset)}`, cookie)
        : Promise.resolve({ success: false, data: null }),
      snapchatAccountId
        ? readJson(`${baseUrl}/api/snapchat/data?account_id=${encodeURIComponent(snapchatAccountId)}&level=campaign&date_preset=${encodeURIComponent(datePreset)}&page_size=200`, cookie)
        : Promise.resolve({ success: false, data: null }),
      readJson(`${baseUrl}/api/ga/overview?range=${datePreset === "today" ? "today" : datePreset === "yesterday" ? "yesterday" : datePreset === "last_7d" ? "7daysAgo" : "30daysAgo"}`, cookie),
      readJson(`${baseUrl}/api/ga/realtime`, cookie)
    ];
    const [current, previous, meta, snapchat, ga, realtime] = await Promise.all(requests);
    const campaigns = [
      ...(meta.data?.data || []).map((row) => normalizeCampaign(row, "Meta Ads")),
      ...(snapchat.data?.rows || []).map((row) => normalizeCampaign(row, "Snapchat Ads"))
    ].filter((row) => row.id || row.name);
    const sources = [
      { source: "Meta Ads", connected: Boolean(metaAccountId), success: meta.success },
      { source: "Snapchat Ads", connected: Boolean(snapchatAccountId), success: snapchat.success },
      { source: "Salla", connected: true, success: current.success },
      { source: "GA4", connected: true, success: ga.success }
    ];
    const freshness = {
      snapchatConnected: Boolean(snapchatAccountId),
      snapchatLastSyncedAt: snapchat.data?.last_synced_at || null
    };
    const analytics = buildAnalyticsSnapshot({
      current: current.data?.summary || {},
      previous: previous.data?.summary || {},
      campaigns,
      sources,
      freshness
    });

    return NextResponse.json({
      success: true,
      data_status: current.success && (!previousPreset || previous.success) && (!metaAccountId || meta.success) && (!snapchatAccountId || snapchat.success) && ga.success && realtime.success ? "complete" : "partial",
      workspace: { id: workspace.id, name: workspace.name },
      date_preset: datePreset,
      comparison_preset: previousPreset,
      current: current.data?.summary || null,
      previous: previous.data?.summary || null,
      platforms: current.data?.sources || [],
      campaigns,
      ga4: ga.success ? ga.data?.metrics || null : null,
      realtime: realtime.success ? realtime.data?.realtime || null : null,
      freshness,
      ...analytics
    });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message || "Analytics unavailable" }, { status: error.status || 500 });
  }
}
