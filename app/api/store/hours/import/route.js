// Saves store hours the browser added up from an orders file. A day in the file
// replaces what was stored for that day; other days are left alone.
import { NextResponse } from "next/server";
import { assertTrustedMutation } from "../../../../../lib/requestSecurity.mjs";
import { getCrmConnection } from "../../../../../lib/crmConnection";
import { fetchCrmStore } from "../../../../../lib/crmStore.mjs";
import { riyadhClock, validateImport } from "../../../../../lib/storeHours.mjs";
import { saveStoreDays } from "../../../../../lib/storeHoursData";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request) {
  try {
    assertTrustedMutation(request);
    const { workspace, crm } = await getCrmConnection(request);
    if (!["owner", "admin"].includes(workspace.role)) return reply({ success: false, error: "Workspace administrator required" }, 403);
    if (!crm) return reply({ success: false, error: "Connect the CRM first" }, 409);
    const days = validateImport((await request.json().catch(() => null))?.days, riyadhClock().day);
    if (!days.length) return reply({ success: false, error: "The file has no finished days" }, 400);
    // A file exported during its last day misses that day's later orders.
    const last = days.at(-1);
    const { totals } = await fetchCrmStore({ endpoint: crm.endpoint, since: last.day, until: last.day });
    const skipped = totals.orders > Number(last.orders_all || 0) ? days.pop().day : null;
    if (!days.length) return reply({ success: false, error: `${skipped} is not complete in the file` }, 400);
    await saveStoreDays(workspace.id, days);
    return reply({ success: true, days: days.length, first: days[0].day, last: days.at(-1).day, skipped });
  } catch (error) {
    if (!error.status) console.error(`[store-hours] import: ${error.message}`);
    return reply({ success: false, error: error.status ? error.message : "Unable to save the store hours" }, error.status || 500);
  }
}
