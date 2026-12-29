import { NextResponse } from "next/server";
import { assertTrustedMutation } from "../../../../lib/requestSecurity.mjs";
import { getActiveWorkspaceContext } from "../../../../lib/platformConnections";
import { disconnectCrm } from "../../../../lib/crmConnection";

export const dynamic = "force-dynamic";

export async function POST(request) {
  try {
    assertTrustedMutation(request);
    const { workspace } = await getActiveWorkspaceContext(request);
    if (!["owner", "admin"].includes(workspace.role)) return NextResponse.json({ success: false, error: "Workspace administrator required" }, { status: 403 });
    await disconnectCrm(request);
    return NextResponse.json({ success: true });
  } catch (error) {
    return NextResponse.json({ success: false, error: "Unable to disconnect the CRM" }, { status: error.status || 500 });
  }
}
