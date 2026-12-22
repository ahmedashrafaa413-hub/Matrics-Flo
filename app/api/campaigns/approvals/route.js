// Owner-only approval endpoint for campaigns proposed by Claude. Same guards as
// Snapchat changes: browser session only, owner only, same-origin POST, PIN with
// 5 attempts per 15 minutes (the two pages share the PIN and the counter).
import { NextResponse } from "next/server";
import { ownerFromCookie } from "../../../../lib/approvalOwner";
import { assertTrustedMutation } from "../../../../lib/requestSecurity.mjs";
import { consumeRateLimit } from "../../../../lib/rateLimit.mjs";
import { createSupabaseAdminClient } from "../../../../lib/supabaseServer";
import { userHasWorkspaceAccess, getUserWorkspaces } from "../../../../lib/workspace";
import { verifyApprovalPin } from "../../../../lib/snapchatApprovalPin.mjs";
import { SpecError, closeProposal, createStatus, executeCampaign, listCampaignProposals } from "../../../../lib/campaignWrite";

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
    const lists = await Promise.all(workspaces.map((w) => listCampaignProposals({ workspaceId: w.id, limit: 50, origin })));
    const proposals = lists.flat().sort((a, b) => Date.parse(b.created_at) - Date.parse(a.created_at)).slice(0, 100);
    return json({ success: true, blocked_reason: createStatus(), proposals });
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
  if (!/^[0-9a-f-]{36}$/i.test(id) || !["approve", "reject"].includes(body?.decision)) return json({ success: false, error: "Invalid request" }, 400);

  const admin = createSupabaseAdminClient();
  const { data: row, error } = await admin.from("ad_campaign_requests").select("*").eq("id", id).maybeSingle();
  if (error) return json({ success: false, error: error.message }, 500);
  if (!row || !(await userHasWorkspaceAccess(user.id, row.workspace_id))) return json({ success: false, error: "Not found" }, 404);
  if (row.status !== "pending") return json({ success: false, error: `This proposal is ${row.status}.` }, 409);

  if (body.decision === "reject") {
    try { return json(await closeProposal({ workspaceId: row.workspace_id, id, status: "rejected", userId: user.id })); }
    catch (e) { return json({ success: false, error: e.message }, 409); }
  }

  // Wrong-PIN protection, fail closed.
  try {
    const quota = await consumeRateLimit({ scope: "snap_approval_pin", identity: user.id, limit: 5, windowSeconds: 900 });
    if (!quota.allowed) return json({ success: false, error: "Too many attempts. Wait 15 minutes." }, 429);
  } catch { return json({ success: false, error: "Rate limit storage unavailable" }, 503); }
  if (!verifyApprovalPin(typeof body.pin === "string" ? body.pin : "")) return json({ success: false, error: "Wrong PIN." }, 403);

  try {
    const done = await executeCampaign({ admin, row, userId: user.id });
    return json({ success: done.status === "created", status: done.status, result: done.result || null, error: done.error || null });
  } catch (e) {
    return json({ success: false, error: e.message }, e instanceof SpecError ? 409 : 500);
  }
}
