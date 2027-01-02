import { NextResponse } from "next/server";
import { getPlatformConnection } from "../../../../lib/platformConnections";
import { assertTrustedMutation } from "../../../../lib/requestSecurity.mjs";
import { getSnapchatToken } from "../../../../lib/snapchatToken";
import { refreshSnapchatTotals } from "../../../../lib/snapchatTotalsData";
import { spendRange } from "../../../../lib/unifiedSpend.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

// Brings the saved Snapchat totals of one preset up to date. It does nothing when they are current.
export async function POST(request) {
  try {
    assertTrustedMutation(request);
    const { account_id: accountId, date_preset: preset } = await request.json();
    const range = spendRange(preset || "last_30d");
    if (!/^[a-f0-9-]{36}$/i.test(String(accountId))) return NextResponse.json({ success: false, error: "Invalid Snapchat account" }, { status: 400 });
    const { workspace, connection } = await getPlatformConnection({ request, provider: "snapchat", accountId });
    const token = await getSnapchatToken(request);
    if (!token) return NextResponse.json({ success: false, error: "Snapchat is not connected" }, { status: 401 });
    const refreshed = await refreshSnapchatTotals({ workspaceId: workspace.id, accountId, token, timezone: connection.metadata?.timezone, range, timeBudgetMs: 100000 });
    return NextResponse.json({ success: true, refreshed }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    console.error(`[snapchat-totals] ${error.message}`);
    return NextResponse.json({ success: false, error: "Snapchat totals unavailable" }, { status: error.status || 502 });
  }
}
