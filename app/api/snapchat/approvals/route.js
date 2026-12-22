// Owner-only approval endpoint for Snapchat changes proposed by Claude.
//
// Why Claude cannot approve its own proposals:
//   1. Browser session cookie only. Any request carrying an Authorization
//      header (which is how the MCP connector authenticates) is refused.
//   2. Only the MetricsFlo owner (METRICSFLO_AI_OWNER_USER_ID).
//   3. Approving needs the approval PIN, which exists only as a PBKDF2 hash in
//      Vercel; wrong PINs are rate-limited (5 per 15 minutes).
//   4. Same-origin POST only (no cross-site form posts).
import { NextResponse } from "next/server";
import { ownerFromCookie } from "../../../../lib/approvalOwner";
import { assertTrustedMutation } from "../../../../lib/requestSecurity.mjs";
import { consumeRateLimit } from "../../../../lib/rateLimit.mjs";
import { createSupabaseAdminClient } from "../../../../lib/supabaseServer";
import { userHasWorkspaceAccess, getUserWorkspaces } from "../../../../lib/workspace";
import { verifyApprovalPin } from "../../../../lib/snapchatApprovalPin.mjs";
import { WriteRefused, executeSnapchatChange, listSnapchatChanges, rejectSnapchatChange, writeStatus } from "../../../../lib/snapchatWrite";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const json = (body, status = 200) => NextResponse.json(body, { status, headers: { "Cache-Control": "no-store" } });

export async function GET(request) {
  let user;
  try { user = await ownerFromCookie(request); } catch (e) { return json({ success: false, error: e.message }, e.status || 401); }
  try {
    const workspaces = await getUserWorkspaces(user.id);
    const origin = new URL(request.url).origin;
    const lists = await Promise.all(workspaces.map((w) => listSnapchatChanges({ workspaceId: w.id, limit: 50, origin })));
    const changes = lists.flat().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 100);
    const { blocked } = writeStatus("");
    return json({ success: true, writes_enabled: !blocked, writes_blocked_reason: blocked, changes });
  } catch (e) {
    return json({ success: false, error: e.message }, 500);
  }
}

export async function POST(request) {
  let user;
  try {
    assertTrustedMutation(request);
    user = await ownerFromCookie(request);
  } catch (e) { return json({ success: false, error: e.message }, e.status || 401); }

  let body;
  try {
    const raw = await request.text();
    if (raw.length > 2048) return json({ success: false, error: "Request too large" }, 413);
    body = JSON.parse(raw);
  } catch { return json({ success: false, error: "Invalid JSON" }, 400); }
  const id = typeof body?.id === "string" ? body.id.trim() : "";
  const decision = body?.decision;
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["approve", "reject"].includes(decision)) return json({ success: false, error: "Invalid request" }, 400);

  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin.from("snapchat_change_requests").select("*").eq("id", id).maybeSingle();
  if (error) return json({ success: false, error: error.message }, 500);
  if (!row || !(await userHasWorkspaceAccess(user.id, row.workspace_id))) return json({ success: false, error: "Not found" }, 404);
  if (row.status !== "pending") return json({ success: false, error: `This change is ${row.status}.` }, 409);

  if (decision === "reject") {
    try { await rejectSnapchatChange({ admin, row, userId: user.id }); return json({ success: true, status: "rejected" }); }
    catch (e) { return json({ success: false, error: e.message }, 409); }
  }

  // Wrong-PIN protection: 5 attempts per 15 minutes, fail closed.
  try {
    const quota = await consumeRateLimit({ scope: "snap_approval_pin", identity: user.id, limit: 5, windowSeconds: 900 });
    if (!quota.allowed) return json({ success: false, error: "Too many attempts. Wait 15 minutes." }, 429);
  } catch { return json({ success: false, error: "Rate limit storage unavailable" }, 503); }
  if (!verifyApprovalPin(typeof body.pin === "string" ? body.pin : "")) return json({ success: false, error: "Wrong PIN." }, 403);

  try {
    const done = await executeSnapchatChange({ admin, row, userId: user.id });
    return json({ success: done.status === "applied", status: done.status, result: done.result || null, error: done.error || null });
  } catch (e) {
    if (e instanceof WriteRefused) return json({ success: false, error: e.message }, 409);
    return json({ success: false, error: e.message }, 500);
  }
}
