
import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { unifiedSpendForRequest } from "../../../../lib/unifiedSpendServer";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request) {
  try {
    const { workspace } = await getActiveWorkspace(request);
    const params = new URL(request.url).searchParams;
    if (params.has("workspace_id") && params.get("workspace_id") !== workspace.id) return NextResponse.json({ success: false, error: "Workspace mismatch" }, { status: 403 });
    const result = await unifiedSpendForRequest(request, {
      meta: params.get("meta_account_id"), snapchat: params.get("snapchat_account_id"),
      tiktok: params.get("tiktok_account_id"), google_ads: params.get("google_ads_account_id"), google_manager: params.get("google_manager_id")
    }, params.get("date_preset") || "last_30d");
    return NextResponse.json({ success: true, workspace_id: workspace.id, ...result }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return NextResponse.json({ success: false, error: "Spend report unavailable" }, { status: error.status || 502 }); }
}
