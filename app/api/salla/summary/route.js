import { NextResponse } from "next/server";
import { getSallaConnection } from "../../../../lib/sallaToken";
import { fetchSallaOrders } from "../../../../lib/sallaLive.mjs";
import { storePerformance } from "../../../../lib/storePerformance.mjs";
import { spendRange } from "../../../../lib/unifiedSpend.mjs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request) {
  try {
    const { connection } = await getSallaConnection(request);
    if (!connection?.access_token) return NextResponse.json({ success: false, error: "NOT_CONNECTED" }, { status: 401 });
    const preset = new URL(request.url).searchParams.get("date_preset") || "last_30d";
    const range = spendRange(preset);
    const result = await fetchSallaOrders({ accessToken: connection.access_token, ...range, timeBudgetMs: 35000 });
    const summary = storePerformance(result.orders, { ...range, complete: result.complete, currency: connection.account_currency || "SAR" });
    return NextResponse.json({ ...summary, store_name: connection.account_name || "Salla", pages_fetched: result.pages }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return NextResponse.json({ success: false, error: "تعذر جلب طلبات سلة المباشرة؛ راجع الاتصال" }, { status: error.status || 502 }); }
}
