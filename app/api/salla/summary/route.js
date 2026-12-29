import { NextResponse } from "next/server";
import { getSallaConnection } from "../../../../lib/sallaToken";
import { fetchSallaOrders } from "../../../../lib/sallaLive.mjs";
import { storePerformance } from "../../../../lib/storePerformance.mjs";
import { crmStorePerformance, fetchCrmStore } from "../../../../lib/crmStore.mjs";
import { getCrmConnection } from "../../../../lib/crmConnection";
import { spendRange } from "../../../../lib/unifiedSpend.mjs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function GET(request) {
  try {
    const preset = new URL(request.url).searchParams.get("date_preset") || "last_30d";
    const range = spendRange(preset);
    const { crm } = await getCrmConnection(request);
    if (crm) {
      try {
        const store = await fetchCrmStore({ endpoint: crm.endpoint, ...range, timeoutMs: 35000 });
        return NextResponse.json({ ...crmStorePerformance(store), store_name: crm.store_name }, { headers: { "Cache-Control": "private, no-store" } });
      } catch (error) {
        // Never fall back to the Salla connection: it may be another store.
        return NextResponse.json({ success: false, error: "تعذر جلب مبيعات المتجر من الـCRM؛ راجع الاتصال" }, { status: error.status || 502 });
      }
    }
    const { connection } = await getSallaConnection(request);
    if (!connection?.access_token) return NextResponse.json({ success: false, error: "NOT_CONNECTED" }, { status: 401 });
    const result = await fetchSallaOrders({ accessToken: connection.access_token, ...range, timeBudgetMs: 35000 });
    const summary = storePerformance(result.orders, { ...range, complete: result.complete, currency: connection.account_currency || "SAR" });
    return NextResponse.json({ ...summary, store_name: connection.account_name || "Salla", pages_fetched: result.pages }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) { return NextResponse.json({ success: false, error: "تعذر جلب طلبات سلة المباشرة؛ راجع الاتصال" }, { status: error.status || 502 }); }
}
