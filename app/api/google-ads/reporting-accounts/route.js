
import { NextResponse } from "next/server";
import { getGoogleAdsConnection } from "../../../../lib/googleAdsConnection";
import { discoverGoogleReportingAccounts } from "../../../../lib/googleAdsReporting.mjs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request) {
  try {
    const { workspace, connection } = await getGoogleAdsConnection(request);
    if (!connection) return NextResponse.json({ success: false, error: "Google Ads is not connected" }, { status: 404 });
    const result = await discoverGoogleReportingAccounts(connection.access_token);
    return NextResponse.json({ success: true, workspace_id: workspace.id, data: result.accounts, incomplete: result.incomplete }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return NextResponse.json({ success: false, error: "Google Ads accounts unavailable; check API access" }, { status: error.status || 502 }); }
}
