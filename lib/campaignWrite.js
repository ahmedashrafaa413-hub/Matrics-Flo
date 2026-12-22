// New campaigns for the MetricsFlo MCP server: PROPOSE (AI) and CREATE (owner,
// after approval with the PIN on /campaign-approvals). Tokens come from the
// workspace's own Snapchat, Meta and TikTok connections.

import { createSupabaseAdminClient } from "./supabaseServer";
import { getSnapchatTokenForWorkspace } from "./snapchatToken";
import { getMetaTokenForWorkspace } from "./metaToken";
import { getTikTokTokenForWorkspace } from "./tiktokToken";
import { parsePinHash } from "./snapchatWritePolicy.mjs";
import { LIMITS, SpecError, createBlockReason, parseSpec, refreshStart } from "./campaignSpec.mjs";
import { createCampaign, listAssets, preparePlan } from "./campaignPlatforms.mjs";

const TABLE = "ad_campaign_requests";
const APPROVAL_HOURS = 6;
const TOKENS = { snapchat: getSnapchatTokenForWorkspace, meta: getMetaTokenForWorkspace, tiktok: getTikTokTokenForWorkspace };

export { SpecError };

export function createStatus(platform = "", accountId = "") {
  return createBlockReason({ platform, accountId, pinConfigured: Boolean(parsePinHash(process.env.SNAPCHAT_APPROVAL_PIN_HASH)) });
}

async function tokenFor(platform, workspaceId) {
  const token = await TOKENS[platform](workspaceId);
  if (!token) throw new SpecError(`${platform} is not connected for this workspace.`);
  return token;
}

function statusOf(row) {
  if (row.status === "pending" && Date.parse(row.expires_at) < Date.now()) return "expired";
  // The function that ran it is gone; what exists is in `result`.
  if (row.status === "executing" && Date.parse(row.decided_at) < Date.now() - 5 * 60_000) return "unknown";
  return row.status;
}

function publicRow(row, origin) {
  const status = statusOf(row);
  return {
    proposal_id: row.id, status, platform: row.platform, account_id: row.ad_account_id, account_name: row.account_name, currency: row.currency,
    campaign: row.preview, reason: row.reason, created_at: row.created_at, expires_at: row.expires_at,
    ...(row.finished_at ? { finished_at: row.finished_at } : {}),
    ...(row.result ? { result: row.result } : {}),
    ...(row.error ? { error: row.error } : status === "unknown" ? { error: "The run was cut off; check Ads Manager. Items listed in result exist." } : {}),
    ...(status === "pending" ? { approve_url: `${origin}/campaign-approvals?id=${row.id}` } : {})
  };
}

export async function listCampaignAssets({ workspaceId, platform, accountId }) {
  return listAssets({ platform, accountId, token: await tokenFor(platform, workspaceId) });
}

export async function proposeCampaign({ workspaceId, platform, account, campaign, reason, origin }) {
  const blocked = createStatus(platform, account.id);
  if (blocked) throw new SpecError(blocked);
  const { currency } = LIMITS[platform];
  if (account.currency !== currency) throw new SpecError(`The limits for ${platform} are in ${currency}, but this account uses ${account.currency || "an unknown currency"}.`);
  const spec = parseSpec(platform, campaign);
  const { plan, preview } = await preparePlan({ platform, accountId: account.id, spec, token: await tokenFor(platform, workspaceId) });
  const { data, error } = await createSupabaseAdminClient().from(TABLE).insert({
    workspace_id: workspaceId, platform, ad_account_id: account.id, account_name: account.name || null, currency, name: spec.name, preview, plan,
    reason: typeof reason === "string" ? reason.trim().slice(0, 600) || null : null,
    expires_at: new Date(Date.now() + APPROVAL_HOURS * 3600_000).toISOString()
  }).select("*").single();
  if (error) throw new Error(`Could not save the proposal: ${error.message}`);
  return {
    success: true,
    message: "Nothing was created. The owner must open approve_url and approve with the PIN; everything is then created paused. Claude cannot approve it.",
    ...publicRow(data, origin)
  };
}

export async function listCampaignProposals({ workspaceId, limit = 20, origin }) {
  const { data, error } = await createSupabaseAdminClient().from(TABLE).select("*").eq("workspace_id", workspaceId)
    .order("created_at", { ascending: false }).limit(limit);
  if (error) throw new Error(`Campaign proposals unavailable: ${error.message}`);
  return (data || []).map((row) => publicRow(row, origin));
}

// Closes a pending proposal without creating anything.
export async function closeProposal({ workspaceId, id, status, userId = null }) {
  const { data, error } = await createSupabaseAdminClient().from(TABLE)
    .update({ status, decided_at: new Date().toISOString(), decided_by: userId })
    .eq("id", id).eq("workspace_id", workspaceId).eq("status", "pending").select("id").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new SpecError("This proposal was not found or is no longer pending.");
  return { success: true, proposal_id: id, status };
}

// Owner side: creates exactly the plan that was shown.
export async function executeCampaign({ admin, row, userId }) {
  if (Date.parse(row.expires_at) < Date.now()) {
    await admin.from(TABLE).update({ status: "expired" }).eq("id", row.id).eq("status", "pending");
    throw new SpecError("This proposal expired. Ask for a fresh one.");
  }
  const blocked = createStatus(row.platform, row.ad_account_id);
  if (blocked) throw new SpecError(blocked);
  const token = await tokenFor(row.platform, row.workspace_id);

  // Claim it atomically so a double click cannot run it twice.
  const { data: claimed, error: claimError } = await admin.from(TABLE)
    .update({ status: "executing", decided_at: new Date().toISOString(), decided_by: userId })
    .eq("id", row.id).eq("status", "pending").select("*").maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) throw new SpecError("This proposal is no longer pending.");

  // A lost progress note must not stop the run halfway; the final save reports.
  const save = async (result) => { await admin.from(TABLE).update({ result }).eq("id", row.id); };
  const done = await createCampaign({ platform: row.platform, accountId: row.ad_account_id, plan: refreshStart(row.platform, claimed.plan), token, save });
  const { data, error } = await admin.from(TABLE)
    .update({ ...done, finished_at: new Date().toISOString() }).eq("id", row.id).select("*").single();
  if (error) throw new Error(`The run ended as "${done.status}" but the log could not be saved: ${error.message}`);
  return data;
}
