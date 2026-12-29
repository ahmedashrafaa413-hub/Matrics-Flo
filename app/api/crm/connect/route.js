// Saves the CRM address for the active workspace, after proving it answers
// with real store totals. The address is a credential: never echoed back.
import { NextResponse } from "next/server";
import { assertTrustedMutation } from "../../../../lib/requestSecurity.mjs";
import { getActiveWorkspaceContext } from "../../../../lib/platformConnections";
import { fetchCrmStore, validateCrmEndpoint } from "../../../../lib/crmStore.mjs";
import { CRM_STORE_NAME, saveCrmConnection } from "../../../../lib/crmConnection";
import { presetRange } from "../../../../lib/mcpDateRange.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

const reply = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "private, no-store" } });

export async function POST(request) {
  try {
    assertTrustedMutation(request);
    const { workspace } = await getActiveWorkspaceContext(request);
    if (!["owner", "admin"].includes(workspace.role)) return reply({ success: false, error: "Workspace administrator required" }, 403);
    const body = await request.json().catch(() => null);
    const endpoint = validateCrmEndpoint(typeof body?.endpoint === "string" && body.endpoint.length <= 512 ? body.endpoint : "");
    const store = await fetchCrmStore({ endpoint, ...presetRange("yesterday") });
    await saveCrmConnection({ request, endpoint });
    return reply({ success: true, store_name: CRM_STORE_NAME, yesterday: { orders: store.totals.valid_orders, revenue: store.totals.revenue } });
  } catch (error) {
    // Only errors raised with a status carry a message written for the user.
    return reply({ success: false, error: error.status ? error.message : "Unable to save the CRM connection" }, error.status || 500);
  }
}
