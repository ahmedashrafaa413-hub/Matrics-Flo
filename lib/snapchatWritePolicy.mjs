// Safety rules for Snapchat changes proposed through the MetricsFlo MCP server.
//
// Pure functions only (no network, no database) so every rule is unit-tested.
// Design (see docs/snapchat-write-tools.md):
//   * Writes are OFF unless SNAPCHAT_WRITES_ENABLED=true and the ad account is
//     listed in SNAPCHAT_WRITE_ACCOUNT_IDS.
//   * The AI can only PROPOSE. A change runs only after the owner approves it
//     on the MetricsFlo approval page with a PIN the AI never sees.
//   * Hard money caps in account currency (USD for REAL FIETNES). Anything
//     above a cap is refused, never "warned and allowed".
//   * Ahmed's Snapchat rules: no Auto Bid, new ad squads at $40-60/day, max 4
//     ads per ad squad, new items start PAUSED, recent edits shown first.
//
// Some ideas (preview bound to state, caps per 24h, paused-by-default) follow
// the MIT-licensed github.com/Usame794/snapchat-ads-mcp; no code was copied.

export const BID_STRATEGIES = ["LOWEST_COST_WITH_MAX_BID", "TARGET_COST", "AUTO_BID"];
export const CONTROLLED_BID_STRATEGIES = ["LOWEST_COST_WITH_MAX_BID", "TARGET_COST"];
export const CHANGE_KINDS = ["adsquad_budget", "adsquad_bid", "status", "duplicate_adsquad", "undo"];
export const STATUS_LEVELS = ["campaign", "adsquad", "ad"];
export const STATUSES = ["ACTIVE", "PAUSED"];

const DEFAULTS = {
  SNAP_MAX_ADSQUAD_DAILY_BUDGET: 600,
  SNAP_MIN_DAILY_BUDGET: 20,
  SNAP_MAX_BUDGET_STEP_PCT: 50,
  SNAP_MAX_BUDGET_24H_PCT: 100,
  SNAP_MAX_BID: 40,
  SNAP_MAX_BID_STEP_PCT: 25,
  SNAP_MAX_ADDED_BUDGET_24H: 1000,
  SNAP_NEW_ADSQUAD_MIN_BUDGET: 40,
  SNAP_NEW_ADSQUAD_MAX_BUDGET: 60,
  SNAP_MAX_ADS_PER_ADSQUAD: 4,
  SNAP_APPROVAL_TTL_HOURS: 6,
  SNAP_LATE_EDIT_HOUR_RIYADH: 18
};

function readNumber(env, key, { min, max }) {
  const raw = env[key];
  if (raw === undefined || raw === null || String(raw).trim() === "") return DEFAULTS[key];
  const value = Number(String(raw).trim());
  // An invalid limit must never switch the limit off: fail closed.
  if (!Number.isFinite(value) || value < min || value > max) {
    throw new Error(`${key} must be a number between ${min} and ${max}`);
  }
  return value;
}

// Reads the write policy from the environment. Throws on any invalid value so
// writes stay disabled instead of running with a broken limit.
export function readWritePolicy(env = process.env) {
  const enabled = String(env.SNAPCHAT_WRITES_ENABLED || "").trim().toLowerCase() === "true";
  const accounts = String(env.SNAPCHAT_WRITE_ACCOUNT_IDS || "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (accounts.some((a) => !/^[A-Za-z0-9-]{1,64}$/.test(a))) throw new Error("SNAPCHAT_WRITE_ACCOUNT_IDS has an invalid account id");
  const policy = {
    enabled,
    accounts,
    pinConfigured: /^pbkdf2:\d+:[A-Za-z0-9+/=]+:[A-Za-z0-9+/=]+$/.test(String(env.SNAPCHAT_APPROVAL_PIN_HASH || "").trim()),
    allowAutoBid: String(env.SNAP_ALLOW_AUTO_BID || "").trim().toLowerCase() === "true",
    maxAdsquadDailyBudget: readNumber(env, "SNAP_MAX_ADSQUAD_DAILY_BUDGET", { min: 5, max: 100000 }),
    minDailyBudget: readNumber(env, "SNAP_MIN_DAILY_BUDGET", { min: 5, max: 100000 }),
    maxBudgetStepPct: readNumber(env, "SNAP_MAX_BUDGET_STEP_PCT", { min: 1, max: 300 }),
    maxBudget24hPct: readNumber(env, "SNAP_MAX_BUDGET_24H_PCT", { min: 1, max: 500 }),
    maxBid: readNumber(env, "SNAP_MAX_BID", { min: 0.01, max: 10000 }),
    maxBidStepPct: readNumber(env, "SNAP_MAX_BID_STEP_PCT", { min: 1, max: 300 }),
    maxAddedBudget24h: readNumber(env, "SNAP_MAX_ADDED_BUDGET_24H", { min: 0, max: 1000000 }),
    newAdsquadMinBudget: readNumber(env, "SNAP_NEW_ADSQUAD_MIN_BUDGET", { min: 5, max: 100000 }),
    newAdsquadMaxBudget: readNumber(env, "SNAP_NEW_ADSQUAD_MAX_BUDGET", { min: 5, max: 100000 }),
    maxAdsPerAdsquad: readNumber(env, "SNAP_MAX_ADS_PER_ADSQUAD", { min: 1, max: 20 }),
    approvalTtlHours: readNumber(env, "SNAP_APPROVAL_TTL_HOURS", { min: 0.25, max: 48 }),
    lateEditHourRiyadh: readNumber(env, "SNAP_LATE_EDIT_HOUR_RIYADH", { min: 0, max: 24 })
  };
  if (policy.minDailyBudget > policy.maxAdsquadDailyBudget) throw new Error("SNAP_MIN_DAILY_BUDGET is above SNAP_MAX_ADSQUAD_DAILY_BUDGET");
  if (policy.newAdsquadMinBudget > policy.newAdsquadMaxBudget) throw new Error("SNAP_NEW_ADSQUAD_MIN_BUDGET is above SNAP_NEW_ADSQUAD_MAX_BUDGET");
  if (policy.newAdsquadMaxBudget > policy.maxAdsquadDailyBudget) throw new Error("SNAP_NEW_ADSQUAD_MAX_BUDGET is above SNAP_MAX_ADSQUAD_DAILY_BUDGET");
  return policy;
}

// Why writes are refused for this account, or null when they are allowed.
export function writeBlockReason(policy, accountId) {
  if (!policy.enabled) return "Snapchat changes are switched off (read-only). The owner turns them on with SNAPCHAT_WRITES_ENABLED=true in Vercel.";
  if (!policy.pinConfigured) return "No approval PIN is set (SNAPCHAT_APPROVAL_PIN_HASH), so nothing could be approved. Changes stay off until the owner sets it.";
  if (!policy.accounts.includes(accountId)) return `Ad account ${accountId} is not in SNAPCHAT_WRITE_ACCOUNT_IDS, so changes to it are refused.`;
  return null;
}

export const toMicro = (amount) => Math.round(Number(amount) * 1e6);
export const fromMicro = (micro) => (micro === null || micro === undefined || micro === "" ? null : Number((Number(micro) / 1e6).toFixed(6)));
const pct = (from, to) => (from > 0 ? ((to - from) / from) * 100 : Infinity);
const money = (v) => Number(Number(v).toFixed(2));

export function parseAmount(value, name) {
  const n = typeof value === "number" ? value : typeof value === "string" && value.trim() !== "" ? Number(value) : NaN;
  if (!Number.isFinite(n) || n <= 0) throw new Error(`${name} must be a positive number in account currency`);
  if (Math.abs(n * 100 - Math.round(n * 100)) > 1e-6) throw new Error(`${name} can have at most 2 decimals`);
  return money(n);
}

// Riyadh hour (UTC+3, no DST) for the timing warning from the Dec 5 finding.
export function riyadhHour(now = new Date()) {
  return (now.getUTCHours() + 3) % 24;
}

// Budget change on an existing ad squad.
// baseline24h: the lowest daily budget the ad squad had in the last 24 hours
// (from Snapchat's change history, which also counts edits made in Ads Manager).
export function checkBudgetChange(policy, { before, after, baseline24h = null, status = "ACTIVE", now = new Date() }) {
  const errors = [];
  const warnings = [];
  if (after === before) errors.push("The new daily budget is the same as the current one.");
  if (after < policy.minDailyBudget) errors.push(`Daily budget ${after} is below the minimum ${policy.minDailyBudget}.`);
  if (after > policy.maxAdsquadDailyBudget) errors.push(`Daily budget ${after} is above the cap of ${policy.maxAdsquadDailyBudget} per ad squad.`);
  if (before && after > before) {
    const step = pct(before, after);
    if (step > policy.maxBudgetStepPct + 1e-9) errors.push(`A raise of ${step.toFixed(0)}% is above the ${policy.maxBudgetStepPct}% allowed in one step (max now: ${money(before * (1 + policy.maxBudgetStepPct / 100))}).`);
    const base = baseline24h && baseline24h > 0 ? Math.min(baseline24h, before) : before;
    const total = pct(base, after);
    if (total > policy.maxBudget24hPct + 1e-9) errors.push(`From ${base} in the last 24 hours to ${after} is +${total.toFixed(0)}%, above the ${policy.maxBudget24hPct}% allowed per 24 hours (max now: ${money(base * (1 + policy.maxBudget24hPct / 100))}).`);
    if (riyadhHour(now) >= policy.lateEditHourRiyadh) warnings.push(`It is after ${policy.lateEditHourRiyadh}:00 Riyadh. The Dec 5 check found budget raises late in the day did worse; consider raising before noon.`);
  }
  const added = status === "ACTIVE" ? Math.max(0, money(after - (before || 0))) : 0;
  return { errors, warnings, added_daily_budget: added };
}

export function checkBidChange(policy, { before, after, beforeStrategy, afterStrategy }) {
  const errors = [];
  const warnings = [];
  if (afterStrategy === "AUTO_BID" && !policy.allowAutoBid) errors.push("Auto Bid is not allowed (Ahmed's rule). Use TARGET_COST or LOWEST_COST_WITH_MAX_BID with a bid.");
  if (!BID_STRATEGIES.includes(afterStrategy)) errors.push(`bid_strategy must be one of ${CONTROLLED_BID_STRATEGIES.join(", ")}.`);
  if (afterStrategy !== "AUTO_BID") {
    if (!(after > 0)) errors.push("A bid is required.");
    if (after > policy.maxBid) errors.push(`Bid ${after} is above the cap of ${policy.maxBid}.`);
    if (before && after > before && beforeStrategy === afterStrategy) {
      const step = pct(before, after);
      if (step > policy.maxBidStepPct + 1e-9) errors.push(`A bid raise of ${step.toFixed(0)}% is above the ${policy.maxBidStepPct}% allowed in one step (max now: ${money(before * (1 + policy.maxBidStepPct / 100))}).`);
    }
    if (after === before && beforeStrategy === afterStrategy) errors.push("The new bid is the same as the current one.");
  }
  if (beforeStrategy !== afterStrategy) warnings.push(`Bid strategy changes from ${beforeStrategy || "unknown"} to ${afterStrategy}; delivery can behave differently for a few days.`);
  if (before && after && after > before) warnings.push("Bid raises can drop results if the bid gets too high: watch this ad squad closely (Ahmed's Nov 26 rule).");
  return { errors, warnings };
}

// Turning something ON adds the daily budget that starts delivering.
export function checkActivation(policy, { level, currentStatus, newStatus, startingBudgets = [] }) {
  const errors = [];
  const warnings = [];
  if (!STATUSES.includes(newStatus)) errors.push("status must be ACTIVE or PAUSED.");
  if (currentStatus === newStatus) errors.push(`It is already ${newStatus}.`);
  let added = 0;
  if (newStatus === "ACTIVE" && currentStatus !== "ACTIVE") {
    for (const b of startingBudgets) {
      if (b > policy.maxAdsquadDailyBudget) errors.push(`An ad squad that would start has a daily budget of ${b}, above the cap of ${policy.maxAdsquadDailyBudget}.`);
      added += b;
    }
    if (level === "ad") warnings.push("Turning an ad on changes delivery inside its ad squad; the ad squad budget is unchanged.");
  }
  if (newStatus === "PAUSED") warnings.push("Ahmed's rule: do not pause an ad set that has run less than 3 days unless it has had no results for 3+ days.");
  return { errors, warnings, added_daily_budget: money(added) };
}

export function checkDuplicate(policy, { dailyBudget, bid, bidStrategy, adIds, sourceAdIds, sourceHasLifetimeBudget, startDate = null, placementKnown = false }) {
  const errors = [];
  const warnings = [];
  if (dailyBudget < policy.newAdsquadMinBudget || dailyBudget > policy.newAdsquadMaxBudget) {
    errors.push(`A new ad squad starts at ${policy.newAdsquadMinBudget}-${policy.newAdsquadMaxBudget} per day (Ahmed's rule); got ${dailyBudget}.`);
  }
  if (bidStrategy === "AUTO_BID" && !policy.allowAutoBid) errors.push("Auto Bid is not allowed (Ahmed's rule). Duplicate on TARGET_COST or LOWEST_COST_WITH_MAX_BID.");
  if (!CONTROLLED_BID_STRATEGIES.includes(bidStrategy) && !(bidStrategy === "AUTO_BID" && policy.allowAutoBid)) errors.push(`bid_strategy must be one of ${CONTROLLED_BID_STRATEGIES.join(", ")}.`);
  if (bidStrategy !== "AUTO_BID") {
    if (!(bid > 0)) errors.push("A bid is required for the new ad squad.");
    else if (bid > policy.maxBid) errors.push(`Bid ${bid} is above the cap of ${policy.maxBid}.`);
  }
  if (!adIds.length) errors.push("Pick at least one ad to copy.");
  if (adIds.length > policy.maxAdsPerAdsquad) errors.push(`At most ${policy.maxAdsPerAdsquad} ads per ad squad (Ahmed's rule); got ${adIds.length}.`);
  const foreign = adIds.filter((id) => !sourceAdIds.includes(id));
  if (foreign.length) errors.push(`These ads are not in the source ad squad: ${foreign.join(", ")}.`);
  if (sourceHasLifetimeBudget) errors.push("The source ad squad uses a lifetime budget; duplicate only daily-budget ad squads.");
  if (startDate) warnings.push(`Approving this also turns the copy on: it starts by itself on ${startDate} at 00:00 Riyadh and can spend ${dailyBudget} per day.`);
  else warnings.push("The copy and its ads are created PAUSED. Turning it on is a separate change that needs its own approval.");
  if (!placementKnown) warnings.push("Snapchat does not share the source's placements, so the copy uses automatic placements. If the source runs on chosen placements only (for example Stories), set them on the copy in Ads Manager.");
  warnings.push("Ads reuse the source creatives, so music setting, headline and link/UTMs are the same as the source; check them in Ads Manager if the source was made before the UTM rule.");
  return { errors, warnings, added_daily_budget: startDate ? money(dailyBudget) : 0 };
}

// The 24-hour cap on new spend across all approved changes.
export function checkAddedBudget24h(policy, { alreadyAdded24h, adding }) {
  if (adding <= 0) return [];
  const total = money(alreadyAdded24h + adding);
  if (total > policy.maxAddedBudget24h) {
    return [`This adds ${adding} per day; with ${money(alreadyAdded24h)} already added in the last 24 hours that is ${total}, above the 24-hour cap of ${policy.maxAddedBudget24h}.`];
  }
  return [];
}

// Fields whose change means the preview no longer describes reality.
export function stateOf(entity) {
  if (!entity) return null;
  return {
    id: entity.id,
    status: entity.status ?? null,
    daily_budget_micro: entity.daily_budget_micro ?? null,
    lifetime_budget_micro: entity.lifetime_budget_micro ?? null,
    bid_micro: entity.bid_micro ?? null,
    bid_strategy: entity.bid_strategy ?? null,
    updated_at: entity.updated_at ?? null
  };
}

export function sameState(a, b) {
  return JSON.stringify(stateOf(a)) === JSON.stringify(stateOf(b));
}

// Fields Snap returns but rejects on update, and the extra ones to drop when
// creating a copy.
const READ_ONLY = ["created_at", "updated_at", "delivery_status", "delivery_properties_version", "targeting_reach_status", "review_status", "review_status_reasons", "render_type"];
const CREATE_STRIP = ["id", "creation_state", "forced_view_setting", "delivery_status", "effective_status"];

export function forUpdate(entity) {
  const copy = JSON.parse(JSON.stringify(entity));
  for (const f of READ_ONLY) delete copy[f];
  if (copy.bid_strategy === "AUTO_BID") delete copy.bid_micro;
  return copy;
}

// A copy that should start by itself: midnight Riyadh (UTC+3) of a coming day.
const MAX_SCHEDULE_DAYS = 14;
export function parseStartDate(value, now = new Date()) {
  if (value === undefined || value === null || value === "") return null;
  const day = String(value);
  const start = /^\d{4}-\d{2}-\d{2}$/.test(day) ? new Date(`${day}T00:00:00+03:00`) : null;
  // The round trip refuses days that do not exist, such as 2026-02-30.
  if (!start || Number.isNaN(start.getTime()) || new Date(start.getTime() + 3 * 3600_000).toISOString().slice(0, 10) !== day) throw new Error("start_date must be a real date, YYYY-MM-DD");
  if (start <= now) throw new Error("start_date must be tomorrow or later (Riyadh time)");
  if (start - now > MAX_SCHEDULE_DAYS * 86_400_000) throw new Error(`start_date can be at most ${MAX_SCHEDULE_DAYS} days ahead`);
  return start;
}

export function adsquadCopy(source, { name, dailyBudget, bid, bidStrategy, startAt = null, now = new Date() }) {
  const start = startAt || now;
  const copy = forUpdate(source);
  for (const f of CREATE_STRIP) delete copy[f];
  delete copy.lifetime_budget_micro;
  // Snapchat requires placement_v2 on create but never returns it on reads, so
  // the source's own positions are unknown. The old scalar field is refused.
  delete copy.placement;
  copy.placement_v2 = source.placement_v2 || { config: "AUTOMATIC" };
  copy.name = name;
  copy.status = "PAUSED";
  copy.daily_budget_micro = toMicro(dailyBudget);
  copy.bid_strategy = bidStrategy;
  if (bidStrategy === "AUTO_BID") delete copy.bid_micro;
  else copy.bid_micro = toMicro(bid);
  copy.start_time = start.toISOString();
  if (copy.end_time && Date.parse(copy.end_time) <= start.getTime()) delete copy.end_time;
  return copy;
}

export function adCopy(source, { adSquadId, status = "PAUSED" }) {
  const copy = JSON.parse(JSON.stringify(source));
  for (const f of [...READ_ONLY, ...CREATE_STRIP]) delete copy[f];
  if (source.render_type !== undefined) copy.render_type = source.render_type;
  copy.ad_squad_id = adSquadId;
  copy.status = status;
  return copy;
}

// The reverse of an applied change, as a new proposal (it needs its own approval).
export function undoArgs(applied) {
  const p = applied.params || {};
  const before = applied.before || {};
  if (applied.kind === "adsquad_budget") return { kind: "adsquad_budget", adsquad_id: p.adsquad_id, daily_budget: fromMicro(before.daily_budget_micro) };
  if (applied.kind === "adsquad_bid") return { kind: "adsquad_bid", adsquad_id: p.adsquad_id, bid: fromMicro(before.bid_micro), bid_strategy: before.bid_strategy };
  if (applied.kind === "status") return { kind: "status", level: p.level, entity_id: p.entity_id, status: before.status };
  if (applied.kind === "duplicate_adsquad") {
    const created = applied.result?.created_adsquad_id;
    if (!created) throw new Error("This duplicate did not record the ad squad it created, so it cannot be undone here.");
    return { kind: "status", level: "adsquad", entity_id: created, status: "PAUSED" };
  }
  throw new Error(`A ${applied.kind} change cannot be undone`);
}

// PIN hash: "pbkdf2:<iterations>:<salt b64>:<hash b64>", SHA-256, 32 bytes.
export function parsePinHash(value) {
  const m = /^pbkdf2:(\d+):([A-Za-z0-9+/=]+):([A-Za-z0-9+/=]+)$/.exec(String(value || "").trim());
  if (!m) return null;
  const iterations = Number(m[1]);
  if (iterations < 100000 || iterations > 5000000) return null;
  return { iterations, salt: m[2], hash: m[3] };
}
