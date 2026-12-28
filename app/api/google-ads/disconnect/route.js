
import { NextResponse } from "next/server";
import { assertTrustedMutation } from "../../../../lib/requestSecurity.mjs";
import { getPlatformConnection, updatePlatformConnection } from "../../../../lib/platformConnections";
import { GOOGLE_ADS_ACCOUNT_ID } from "../../../../lib/googleAdsApi.mjs";
export async function POST(request) {
  try {
    assertTrustedMutation(request);
    const { workspace, connection } = await getPlatformConnection({ request, provider: "google_ads", accountId: GOOGLE_ADS_ACCOUNT_ID, requireConnected: false });
    if (!["owner", "admin"].includes(workspace.role)) return NextResponse.json({ success: false, error: "Workspace administrator required" }, { status: 403 });
    if (connection) await updatePlatformConnection({ workspaceId: workspace.id, connectionId: connection.id, updates: { is_active: false, access_token: null, refresh_token: null } });
    return NextResponse.json({ success: true });
  } catch (error) { return NextResponse.json({ success: false, error: "Unable to disconnect Google Ads" }, { status: error.status || 500 }); }
}
