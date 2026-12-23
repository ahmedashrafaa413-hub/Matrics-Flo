// Snapchat changes for the MetricsFlo MCP server: PROPOSE (AI) and EXECUTE
// (owner, after approval with the PIN on /snap-approvals).
//
// Tokens come from the workspace's own Snapchat OAuth connection (Ahmed's own
// Snapchat app, client id/secret in Vercel, tokens encrypted in Supabase).
// Nothing goes through a third-party login service.

import { createSupabaseAdminClient } from "./supabaseServer";
import { getSnapchatTokenForWorkspace } from "./snapchatToken";
import { fetchEntityChangeLogs } from "./snapchatApi";
import { parseChangeLogEntry } from "./snapchatChangeLog.mjs";
import {
  CONTROLLED_BID_STRATEGIES,
  STATUS_LEVELS,
  STATUSES,
  adCopy,
  parseStartDate,
  adsquadCopy,
  checkActivation,
  checkAddedBudget24h,
  checkBidChange,
  checkBudgetChange,
  checkDuplicate,
  forUpdate,
  fromMicro,
  parseAmount,
  readWritePolicy,
  sameState,
  stateOf,
  toMicro,
  undoArgs,
  writeBlockReason
} from "./snapchatWritePolicy.mjs";

const API = "https://adsapi.snapchat.com/v1";
const ID_RE = /^[A-Za-z0-9-]{1,64}$/;
const PLURAL = { campaign: "campaigns", adsquad: "adsquads", ad: "ads" };
const SINGULAR = { campaign: "campaign", adsquad: "adsquad", ad: "ad" };
const TABLE = "snapchat_change_requests";

export class WriteRefused extends Error {}

function cleanId(value, name) {
  const v = typeof value === "string" ? value.trim() : "";
  if (!ID_RE.test(v)) throw new WriteRefused(`Invalid ${name}`);
  return v;
}

function cleanText(value, name, max = 375) {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v || v.length > max || /[\u0000-\u001f]/.test(v)) throw new WriteRefused(`${name} must be 1-${max} characters`);
  return v;
}

// Network call. Writes are never retried: a write that fails in transit is
// reported as "outcome unknown" so it is not sent twice.
async function snap(method, path, token, body) {
  let res;
  try {
    res = await fetch(`${API}${path}`, {
      method,
      cache: "no-store",
      headers: { Authorization: `Bearer ${token}`, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(25_000)
    });
  } catch (error) {
    return { ok: false, status: 0, transport: true, error: error?.message || "request failed" };
  }
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, data, raw: data ? null : text.slice(0, 300) };
}

function unwrap(r, level) {
  if (!r.ok) {
    const msg = r.transport ? r.error : (r.data?.debug_message || r.data?.display_message || r.raw || `HTTP ${r.status}`);
    throw new Error(`Snapchat ${r.status || "network"} error: ${String(msg).slice(0, 300)}`);
  }
  const rows = r.data?.[PLURAL[level]] || [];
  return rows.map((row) => {
    if (row.sub_request_status && row.sub_request_status !== "SUCCESS") {
      throw new Error(`Snapchat refused: ${row.sub_request_error_reason || row.error_message || row.sub_request_status}`);
    }
    return row[SINGULAR[level]];
  });
}

async function getEntity(level, id, token) {
  const [entity] = unwrap(await snap("GET", `/${PLURAL[level]}/${encodeURIComponent(id)}`, token), level);
  if (!entity) throw new WriteRefused(`${level} ${id} was not found`);
  return entity;
}

async function listAds(adsquadId, token) {
  const r = await snap("GET", `/adsquads/${encodeURIComponent(adsquadId)}/ads?limit=200`, token);
  return unwrap(r, "ad");
}

// Walks up to the ad account and refuses anything outside it.
async function loadInAccount(level, id, accountId, token) {
  const entity = await getEntity(level, id, token);
  let adsquad = null;
  let campaign = null;
  if (level === "ad") adsquad = await getEntity("adsquad", entity.ad_squad_id, token);
  if (level === "adsquad") adsquad = entity;
  if (level === "campaign") campaign = entity;
  else campaign = await getEntity("campaign", adsquad.campaign_id, token);
  if (campaign.ad_account_id !== accountId) throw new WriteRefused(`${level} ${id} is not in ad account ${accountId}`);
  return { entity, adsquad, campaign };
}

async function recentChanges(level, id, token, hours = 72) {
  const since = new Date(Date.now() - hours * 3600_000).toISOString();
  const r = await fetchEntityChangeLogs({ level, entityId: id, token, since, maxPages: 6 });
  if (!r.ok) return { ok: false, all: [], entries: [] };
  const all = r.entries
    .map(parseChangeLogEntry)
    .filter((e) => Date.parse(e.at) >= Date.parse(since))
    .sort((a, b) => Date.parse(b.at) - Date.parse(a.at))
    .map((e) => ({ at: e.at, by: e.changed_by, via: e.via, changes: e.changes.map((c) => ({ field: c.field, before: c.before, after: c.after })) }));
  // `all` feeds the safety checks; only the display list is shortened.
  return { ok: true, all, entries: all.slice(0, 15), truncated: Boolean(r.truncated) };
}

// Lowest daily budget seen in the last 24 hours (before and after values of
// every budget edit, from anyone).
function budgetBaseline24h(entries, current) {
  const since = Date.now() - 24 * 3600_000;
  let low = current;
  for (const e of entries) {
    if (Date.parse(e.at) < since) continue;
    for (const c of e.changes) {
      if (c.field !== "daily_budget") continue;
      for (const v of [c.before, c.after]) if (typeof v === "number" && v > 0) low = Math.min(low, v);
    }
  }
  return low;
}

async function addedBudgetLast24h(admin, accountId) {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data, error } = await admin
    .from(TABLE)
    .select("added_daily_budget")
    .eq("ad_account_id", accountId)
    .in("status", ["applied", "executing", "unknown"])
    .gte("applied_at", since);
  if (error) throw new Error(`Change log unavailable: ${error.message}`);
  return (data || []).reduce((s, r) => s + Number(r.added_daily_budget || 0), 0);
}

function policyOrThrow() {
  try {
    return readWritePolicy();
  } catch (e) {
    throw new WriteRefused(`Snapchat changes are off because a safety setting is invalid: ${e.message}`);
  }
}

export function writeStatus(accountId) {
  try {
    const policy = readWritePolicy();
    return { policy, blocked: accountId ? writeBlockReason(policy, accountId) : (policy.enabled ? null : writeBlockReason(policy, "")) };
  } catch (e) {
    return { policy: null, blocked: `Invalid safety setting: ${e.message}` };
  }
}

// Builds the proposal for one change. Reads only; writes nothing to Snapchat.
async function buildProposal({ policy, accountId, args, token, admin }) {
  const kind = args.kind;
  const warnings = [];
  let errors = [];
  let proposal;

  if (kind === "adsquad_budget") {
    const id = cleanId(args.adsquad_id, "adsquad_id");
    const after = parseAmount(args.daily_budget, "daily_budget");
    const { entity, campaign } = await loadInAccount("adsquad", id, accountId, token);
    if (entity.lifetime_budget_micro && !entity.daily_budget_micro) throw new WriteRefused("This ad squad uses a lifetime budget; only daily budgets can be changed here.");
    const before = fromMicro(entity.daily_budget_micro);
    const history = await recentChanges("adsquad", id, token);
    if (!history.ok || history.truncated) throw new WriteRefused("Snapchat change history for this ad squad could not be read completely, so the 24-hour budget limit cannot be checked. Try again later.");
    const check = checkBudgetChange(policy, { before, after, baseline24h: budgetBaseline24h(history.all, before), status: entity.status });
    errors = check.errors; warnings.push(...check.warnings);
    proposal = {
      kind, level: "adsquad", entity, campaign, history, params: { adsquad_id: id, daily_budget: after },
      after: { daily_budget_micro: toMicro(after) }, added: check.added_daily_budget,
      summary: `Daily budget ${before} -> ${after} on ad squad "${entity.name}" (campaign "${campaign.name}")`
    };
  } else if (kind === "adsquad_bid") {
    const id = cleanId(args.adsquad_id, "adsquad_id");
    const { entity, campaign } = await loadInAccount("adsquad", id, accountId, token);
    const beforeStrategy = entity.bid_strategy || (entity.auto_bid ? "AUTO_BID" : "LOWEST_COST_WITH_MAX_BID");
    const afterStrategy = args.bid_strategy === undefined ? beforeStrategy : String(args.bid_strategy);
    const bid = afterStrategy === "AUTO_BID" ? null : parseAmount(args.bid, "bid");
    const before = fromMicro(entity.bid_micro);
    const history = await recentChanges("adsquad", id, token);
    const check = checkBidChange(policy, { before, after: bid, beforeStrategy, afterStrategy });
    errors = check.errors; warnings.push(...check.warnings);
    proposal = {
      kind, level: "adsquad", entity, campaign, history, params: { adsquad_id: id, bid, bid_strategy: afterStrategy },
      after: { bid_strategy: afterStrategy, bid_micro: bid === null ? null : toMicro(bid) }, added: 0,
      summary: `Bid ${beforeStrategy} ${before ?? "-"} -> ${afterStrategy} ${bid ?? "(no bid)"} on ad squad "${entity.name}" (campaign "${campaign.name}")`
    };
  } else if (kind === "status") {
    const level = args.level;
    if (!STATUS_LEVELS.includes(level)) throw new WriteRefused(`level must be one of ${STATUS_LEVELS.join(", ")}`);
    if (!STATUSES.includes(args.status)) throw new WriteRefused("status must be ACTIVE or PAUSED");
    const id = cleanId(args.entity_id, "entity_id");
    const { entity, adsquad, campaign } = await loadInAccount(level, id, accountId, token);
    let startingBudgets = [];
    if (args.status === "ACTIVE" && entity.status !== "ACTIVE") {
      let starting = [];
      if (level === "adsquad" && campaign.status === "ACTIVE") starting = [entity];
      if (level === "campaign") {
        const r = await snap("GET", `/campaigns/${encodeURIComponent(id)}/adsquads?limit=1000`, token);
        if (r.ok && r.data?.paging?.next_link) throw new WriteRefused("This campaign has more ad squads than one page; activate its ad squads one by one.");
        starting = unwrap(r, "adsquad").filter((s) => s.status === "ACTIVE");
      }
      // Without a daily budget the spend that starts is not bounded by these caps.
      const unbounded = starting.filter((s) => !(Number(s.daily_budget_micro) > 0));
      if (unbounded.length) throw new WriteRefused(`Turning this on would start ad squad(s) without a daily budget (lifetime budget): ${unbounded.map((s) => s.name || s.id).join(", ")}. Activate those in Ads Manager yourself.`);
      startingBudgets = starting.map((s) => fromMicro(s.daily_budget_micro));
    }
    const history = await recentChanges(level, id, token);
    const check = checkActivation(policy, { level, currentStatus: entity.status, newStatus: args.status, startingBudgets });
    errors = check.errors; warnings.push(...check.warnings);
    const where = level === "campaign" ? "" : ` (campaign "${campaign.name}"${level === "ad" ? `, ad squad "${adsquad.name}"` : ""})`;
    proposal = {
      kind, level, entity, campaign, history, params: { level, entity_id: id, status: args.status },
      after: { status: args.status }, added: check.added_daily_budget,
      summary: `${level} "${entity.name}"${where}: ${entity.status} -> ${args.status}${check.added_daily_budget ? ` (starts ${check.added_daily_budget}/day)` : ""}`
    };
  } else if (kind === "duplicate_adsquad") {
    const id = cleanId(args.adsquad_id, "adsquad_id");
    const name = cleanText(args.name, "name");
    const dailyBudget = parseAmount(args.daily_budget, "daily_budget");
    const { entity, campaign } = await loadInAccount("adsquad", id, accountId, token);
    const sourceStrategy = entity.bid_strategy || "LOWEST_COST_WITH_MAX_BID";
    const bidStrategy = args.bid_strategy === undefined ? sourceStrategy : String(args.bid_strategy);
    const bid = bidStrategy === "AUTO_BID" ? null : parseAmount(args.bid, "bid");
    const ads = (await listAds(id, token)).filter((a) => a.status !== "DELETED");
    let adIds;
    if (args.ad_ids === undefined) adIds = ads.filter((a) => a.status === "ACTIVE").map((a) => a.id);
    else if (Array.isArray(args.ad_ids)) adIds = [...new Set(args.ad_ids.map((x) => cleanId(x, "ad_ids")))];
    else throw new WriteRefused("ad_ids must be a list of ad ids");
    const startAt = parseStartDate(args.start_date);
    const startDate = startAt ? args.start_date : null;
    if (startDate && campaign.status !== "ACTIVE") throw new WriteRefused(`The campaign "${campaign.name}" is not active, so a scheduled copy would not start. Turn the campaign on first, or leave start_date out.`);
    const check = checkDuplicate(policy, {
      startDate, placementKnown: Boolean(entity.placement_v2),
      dailyBudget, bid, bidStrategy, adIds, sourceAdIds: ads.map((a) => a.id),
      sourceHasLifetimeBudget: Boolean(entity.lifetime_budget_micro && !entity.daily_budget_micro)
    });
    errors = check.errors; warnings.push(...check.warnings);
    if (sourceStrategy === "AUTO_BID" && bidStrategy !== "AUTO_BID") warnings.push("The source is on Auto Bid; the copy will use a controlled bid instead.");
    const picked = ads.filter((a) => adIds.includes(a.id));
    proposal = {
      kind, level: "adsquad", entity, campaign, history: await recentChanges("adsquad", id, token),
      params: { adsquad_id: id, name, daily_budget: dailyBudget, bid, bid_strategy: bidStrategy, ad_ids: adIds, ...(startDate ? { start_date: startDate } : {}) },
      after: { name, status: startDate ? "ACTIVE" : "PAUSED", ...(startDate ? { start_time: startAt.toISOString() } : {}), daily_budget_micro: toMicro(dailyBudget), bid_strategy: bidStrategy, bid_micro: bid === null ? null : toMicro(bid), ads: picked.map((a) => ({ id: a.id, name: a.name })) },
      added: check.added_daily_budget,
      summary: `Copy ad squad "${entity.name}" (campaign "${campaign.name}") as "${name}" at ${dailyBudget}/day, ${bidStrategy} ${bid ?? ""}, with ${picked.length} ad(s), ${startDate ? `ON, starting ${startDate} 00:00 Riyadh` : "PAUSED"}`
    };
  } else {
    throw new WriteRefused(`kind must be one of adsquad_budget, adsquad_bid, status, duplicate_adsquad (or use snap_propose_undo)`);
  }

  const already = await addedBudgetLast24h(admin, accountId);
  errors.push(...checkAddedBudget24h(policy, { alreadyAdded24h: already, adding: proposal.added }));
  const recentPeople = proposal.history.all.filter((e) => Date.parse(e.at) >= Date.now() - 24 * 3600_000);
  if (recentPeople.length) warnings.unshift(`This item was edited ${recentPeople.length} time(s) in the last 24 hours (see recent_changes). Check them before approving (Ahmed's rule).`);
  if (!proposal.history.ok) warnings.unshift("Snapchat change history could not be read; check it in Ads Manager before approving.");
  return { ...proposal, errors, warnings, alreadyAdded24h: already };
}

function publicRow(row, origin) {
  return {
    change_id: row.id,
    status: row.status,
    kind: row.kind,
    summary: row.summary,
    reason: row.reason,
    entity: { level: row.entity_level, id: row.entity_id, name: row.entity_name, campaign: row.campaign_name },
    before: row.before,
    after: row.after,
    added_daily_budget: Number(row.added_daily_budget || 0),
    currency: row.currency,
    warnings: row.warnings,
    recent_changes: row.recent_changes,
    created_at: row.created_at,
    expires_at: row.expires_at,
    ...(row.applied_at ? { applied_at: row.applied_at } : {}),
    ...(row.result ? { result: row.result } : {}),
    ...(row.error ? { error: row.error } : {}),
    ...(row.undo_of ? { undo_of: row.undo_of } : {}),
    ...(row.status === "pending" && origin ? { approve_url: `${origin}/snap-approvals?id=${row.id}` } : {})
  };
}

// MCP: create a pending change. Never touches Snapchat beyond reads.
export async function proposeSnapchatChange({ workspaceId, accountId, args, currency, origin, undoOf = null }) {
  const policy = policyOrThrow();
  const blocked = writeBlockReason(policy, accountId);
  if (blocked) throw new WriteRefused(blocked);
  const token = await getSnapchatTokenForWorkspace(workspaceId);
  if (!token) throw new WriteRefused("Snapchat is not connected for this workspace.");
  const admin = createSupabaseAdminClient();
  const p = await buildProposal({ policy, accountId, args, token, admin });
  const reason = typeof args.reason === "string" ? args.reason.trim().slice(0, 600) : null;
  if (p.errors.length) {
    return { success: false, refused: true, summary: p.summary, errors: p.errors, warnings: p.warnings, recent_changes: p.history.entries };
  }
  const before = stateOf(p.entity);
  const row = {
    workspace_id: workspaceId,
    ad_account_id: accountId,
    kind: p.kind,
    entity_level: p.level,
    entity_id: p.entity.id,
    entity_name: p.entity.name || null,
    campaign_name: p.campaign?.name || null,
    params: p.params,
    before: { ...before, daily_budget: fromMicro(before.daily_budget_micro), bid: fromMicro(before.bid_micro) },
    after: p.after,
    state: before,
    summary: p.summary,
    reason,
    warnings: p.warnings,
    recent_changes: p.history.entries,
    added_daily_budget: p.added,
    currency: currency || null,
    undo_of: undoOf,
    expires_at: new Date(Date.now() + policy.approvalTtlHours * 3600_000).toISOString()
  };
  const { data, error } = await admin.from(TABLE).insert(row).select("*").single();
  if (error) throw new Error(`Could not save the proposal: ${error.message}`);
  return {
    success: true,
    status: "pending_owner_approval",
    message: "Nothing was changed on Snapchat. The owner must open approve_url and approve with the PIN. Claude cannot approve it.",
    ...publicRow(data, origin)
  };
}

export async function proposeSnapchatUndo({ workspaceId, accountId, changeId, currency, origin, reason }) {
  const admin = createSupabaseAdminClient();
  const { data: applied, error } = await admin.from(TABLE).select("*").eq("id", changeId).eq("workspace_id", workspaceId).maybeSingle();
  if (error) throw new Error(error.message);
  if (!applied || applied.ad_account_id !== accountId) throw new WriteRefused("Change not found for this ad account.");
  if (applied.status !== "applied") throw new WriteRefused(`Only applied changes can be undone (this one is ${applied.status}).`);
  const args = { ...undoArgs(applied), reason: reason || `Undo of ${changeId}` };
  return proposeSnapchatChange({ workspaceId, accountId, args, currency, origin, undoOf: changeId });
}

export async function listSnapchatChanges({ workspaceId, accountId = "", status = "", limit = 20, origin }) {
  const admin = createSupabaseAdminClient();
  let q = admin.from(TABLE).select("*").eq("workspace_id", workspaceId).order("created_at", { ascending: false }).limit(Math.min(Math.max(1, limit), 100));
  if (accountId) q = q.eq("ad_account_id", accountId);
  if (status) q = q.eq("status", status);
  const { data, error } = await q;
  if (error) throw new Error(`Change log unavailable: ${error.message}`);
  const now = Date.now();
  return (data || []).map((r) => publicRow(r.status === "pending" && Date.parse(r.expires_at) < now ? { ...r, status: "expired" } : r, origin));
}

// ---- Owner side (approval page) -------------------------------------------

async function finish(admin, id, updates) {
  const { data, error } = await admin.from(TABLE).update(updates).eq("id", id).select("*").single();
  if (error) throw new Error(`Change log update failed: ${error.message}`);
  return data;
}

export async function rejectSnapchatChange({ admin, row, userId }) {
  const { data, error } = await admin.from(TABLE)
    .update({ status: "rejected", decided_at: new Date().toISOString(), decided_by: userId })
    .eq("id", row.id).eq("status", "pending").select("*").maybeSingle();
  if (error) throw new Error(error.message);
  if (!data) throw new WriteRefused("This change is no longer pending.");
  return data;
}

// Runs an approved change. Re-reads everything first: if the item moved since
// the preview, or a limit would now be broken, nothing is sent.
export async function executeSnapchatChange({ admin, row, userId }) {
  if (Date.parse(row.expires_at) < Date.now()) {
    await admin.from(TABLE).update({ status: "expired" }).eq("id", row.id).eq("status", "pending");
    throw new WriteRefused("This proposal expired. Ask Claude for a fresh one.");
  }
  const policy = policyOrThrow();
  const blocked = writeBlockReason(policy, row.ad_account_id);
  if (blocked) throw new WriteRefused(blocked);

  // Claim it atomically so a double click cannot run it twice.
  const { data: claimed, error: claimError } = await admin.from(TABLE)
    .update({ status: "executing", decided_at: new Date().toISOString(), decided_by: userId, applied_at: new Date().toISOString() })
    .eq("id", row.id).eq("status", "pending").select("*").maybeSingle();
  if (claimError) throw new Error(claimError.message);
  if (!claimed) throw new WriteRefused("This change is no longer pending.");

  const token = await getSnapchatTokenForWorkspace(row.workspace_id);
  if (!token) return finish(admin, row.id, { status: "failed", error: "Snapchat is not connected" });

  let fresh;
  try {
    fresh = await buildProposal({ policy, accountId: row.ad_account_id, args: { kind: row.kind, ...row.params }, token, admin });
  } catch (e) {
    return finish(admin, row.id, { status: "failed", error: `Re-check failed, nothing sent: ${e.message}` });
  }
  if (!sameState(fresh.entity, row.state)) {
    return finish(admin, row.id, { status: "stale", error: "The item changed on Snapchat after the preview, so nothing was sent. Ask Claude for a fresh proposal." });
  }
  // The budget that would start must still be what the owner saw (a campaign's
  // ad squads can change without the campaign itself changing).
  const previewAdded = Number(row.added_daily_budget || 0);
  if (Math.abs(fresh.added - previewAdded) > 0.005) {
    return finish(admin, row.id, { status: "stale", error: `The daily budget this would start changed from ${previewAdded} to ${fresh.added} after the preview, so nothing was sent. Ask Claude for a fresh proposal.` });
  }
  // The 24h cap counted this row itself as "executing"; take it out again.
  const errors = fresh.errors.filter((e) => !e.startsWith("This adds "));
  errors.push(...checkAddedBudget24h(policy, { alreadyAdded24h: fresh.alreadyAdded24h - previewAdded, adding: fresh.added }));
  if (errors.length) return finish(admin, row.id, { status: "failed", error: `Refused at approval time, nothing sent: ${errors.join(" ")}` });

  try {
    const result = await apply(row, fresh, token);
    return finish(admin, row.id, { status: "applied", applied_at: new Date().toISOString(), result });
  } catch (e) {
    const unknown = /network/i.test(e.message);
    return finish(admin, row.id, { status: unknown ? "unknown" : "failed", error: unknown ? `Outcome unknown (not re-sent): ${e.message}. Check Ads Manager.` : e.message });
  }
}

async function apply(row, fresh, token) {
  const { kind, params } = row;
  const entity = fresh.entity;
  if (kind === "adsquad_budget") {
    const body = { adsquads: [{ ...forUpdate(entity), daily_budget_micro: toMicro(params.daily_budget) }] };
    const [updated] = unwrap(await snap("PUT", `/campaigns/${encodeURIComponent(entity.campaign_id)}/adsquads`, token, body), "adsquad");
    return { daily_budget: fromMicro(updated?.daily_budget_micro) };
  }
  if (kind === "adsquad_bid") {
    const obj = { ...forUpdate(entity), bid_strategy: params.bid_strategy };
    if (params.bid_strategy === "AUTO_BID") delete obj.bid_micro; else obj.bid_micro = toMicro(params.bid);
    const [updated] = unwrap(await snap("PUT", `/campaigns/${encodeURIComponent(entity.campaign_id)}/adsquads`, token, { adsquads: [obj] }), "adsquad");
    return { bid_strategy: updated?.bid_strategy, bid: fromMicro(updated?.bid_micro) };
  }
  if (kind === "status") {
    const obj = { ...forUpdate(entity), status: params.status };
    const path = params.level === "campaign" ? `/adaccounts/${encodeURIComponent(entity.ad_account_id)}/campaigns`
      : params.level === "adsquad" ? `/campaigns/${encodeURIComponent(entity.campaign_id)}/adsquads`
      : `/adsquads/${encodeURIComponent(entity.ad_squad_id)}/ads`;
    const [updated] = unwrap(await snap("PUT", path, token, { [PLURAL[params.level]]: [obj] }), params.level);
    return { status: updated?.status };
  }
  if (kind === "duplicate_adsquad") {
    const copy = adsquadCopy(entity, { name: params.name, dailyBudget: params.daily_budget, bid: params.bid, bidStrategy: params.bid_strategy, startAt: parseStartDate(params.start_date) });
    const [created] = unwrap(await snap("POST", `/campaigns/${encodeURIComponent(entity.campaign_id)}/adsquads`, token, { adsquads: [copy] }), "adsquad");
    if (!created?.id) throw new Error("Snapchat did not return the new ad squad id");
    const ads = (await listAds(entity.id, token)).filter((a) => params.ad_ids.includes(a.id));
    const createdAds = [];
    for (const ad of ads) {
      try {
        const [newAd] = unwrap(await snap("POST", `/adsquads/${encodeURIComponent(created.id)}/ads`, token, { ads: [adCopy(ad, { adSquadId: created.id, status: params.start_date ? "ACTIVE" : "PAUSED" })] }), "ad");
        createdAds.push({ from: ad.id, id: newAd?.id, name: newAd?.name });
      } catch (e) {
        // Stop at the first failure and report exactly what exists.
        return { created_adsquad_id: created.id, created_ads: createdAds, partial: true, error: `Ad ${ad.id} failed: ${e.message}` };
      }
    }
    let status = created.status;
    if (params.start_date) {
      // Turned on last, so a half-made copy can never start. The create response
      // is the only place Snapchat returns placement_v2, so it is sent back as is.
      try {
        const [on] = unwrap(await snap("PUT", `/campaigns/${encodeURIComponent(entity.campaign_id)}/adsquads`, token, { adsquads: [{ ...forUpdate(created), status: "ACTIVE" }] }), "adsquad");
        status = on?.status;
      } catch (e) {
        return { created_adsquad_id: created.id, created_adsquad_status: "PAUSED", created_ads: createdAds, partial: true, error: `The copy exists but could not be turned on: ${e.message}` };
      }
    }
    return { created_adsquad_id: created.id, created_adsquad_status: status, ...(params.start_date ? { start_date: params.start_date } : {}), created_ads: createdAds };
  }
  throw new Error(`Unknown kind ${kind}`);
}

export { CONTROLLED_BID_STRATEGIES };
