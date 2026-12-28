
import { NextResponse } from "next/server";
import { getGoogleAdsConnection } from "../../../../lib/googleAdsConnection";
import { googleAdsJson } from "../../../../lib/googleAdsApi.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  try {
    const { workspace, connection } = await getGoogleAdsConnection(request);
    if (!connection) return NextResponse.json({ success: false, error: "Google Ads is not connected" }, { status: 404 });
    const accounts = await googleAdsJson("customers:listAccessibleCustomers", { accessToken: connection.access_token, developerToken: process.env.GOOGLE_ADS_DEVELOPER_TOKEN });
    return NextResponse.json({ success: true, workspace_id: workspace.id, data: accounts, coverage: "direct_access_only", note: "Manager child-account discovery and performance reporting are not enabled yet." });
  } catch (error) { return NextResponse.json({ success: false, error: "Unable to list Google Ads accounts. Check access and developer token approval." }, { status: error.status || 502 }); }
}
