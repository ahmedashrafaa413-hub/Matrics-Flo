
import { NextResponse } from "next/server";
import { getPlatformConnection } from "../../../../lib/platformConnections";
import { googleAdsConfiguration, GOOGLE_ADS_ACCOUNT_ID } from "../../../../lib/googleAdsApi.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  try {
    const { workspace, connection } = await getPlatformConnection({ request, provider: "google_ads", accountId: GOOGLE_ADS_ACCOUNT_ID, requireConnected: false });
    return NextResponse.json({ success: true, workspace_id: workspace.id, connected: Boolean(connection), can_manage: ["owner", "admin"].includes(workspace.role), ...googleAdsConfiguration() });
  } catch (error) { return NextResponse.json({ success: false, error: "Google Ads status unavailable" }, { status: error.status || 500 }); }
}
