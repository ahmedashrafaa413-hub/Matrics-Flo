// Called by the database's hourly job (see 202612290001_store_hours.sql): records
// the store's running total for the day, so the hours can be worked out later.
import { NextResponse } from "next/server";
import { getCrmConnectionForWorkspace } from "../../../../../lib/crmConnection";
import { fetchCrmStore } from "../../../../../lib/crmStore.mjs";
import { readingSlot } from "../../../../../lib/storeHours.mjs";
import { crmWorkspaces, hasReading, isJobSecret, saveReading } from "../../../../../lib/storeHoursData";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function POST(request) {
  try {
    if (!(await isJobSecret("store_hours_job", request.headers.get("x-job-secret") || ""))) return reply({ success: false }, 401);
    const slot = readingSlot();
    const results = await Promise.allSettled((await crmWorkspaces()).map(async (workspaceId) => {
      if (await hasReading(workspaceId, slot)) return;
      const crm = await getCrmConnectionForWorkspace(workspaceId);
      if (!crm) return;
      const { totals } = await fetchCrmStore({ endpoint: crm.endpoint, since: slot.day, until: slot.day });
      await saveReading(workspaceId, slot, { orders: totals.valid_orders, revenue: totals.revenue });
    }));
    const failed = results.filter((r) => r.status === "rejected");
    for (const { reason } of failed) console.error(`[store-hours] ${slot.day} ${slot.closed_hours}: ${reason?.message}`);
    return reply({ success: !failed.length }, failed.length ? 502 : 200);
  } catch (error) {
    console.error(`[store-hours] ${error.message}`);
    return reply({ success: false }, 500);
  }
}
