import test from "node:test";
import assert from "node:assert/strict";
import { pbkdf2Sync } from "node:crypto";
import {
  adCopy, adsquadCopy, checkActivation, checkAddedBudget24h, checkBidChange, checkBudgetChange,
  checkDuplicate, forUpdate, parseAmount, parseStartDate, readWritePolicy, sameState, undoArgs, writeBlockReason
} from "../lib/snapchatWritePolicy.mjs";
import { verifyApprovalPin } from "../lib/snapchatApprovalPin.mjs";

const salt = Buffer.from("0123456789abcdef");
const PIN_HASH = `pbkdf2:310000:${salt.toString("base64")}:${pbkdf2Sync("lord-2026", salt, 310000, 32, "sha256").toString("base64")}`;
const env = { SNAPCHAT_WRITES_ENABLED: "true", SNAPCHAT_WRITE_ACCOUNT_IDS: "acc-1", SNAPCHAT_APPROVAL_PIN_HASH: PIN_HASH };
const policy = readWritePolicy(env);
const noon = new Date("2026-12-12T09:00:00Z"); // 12:00 Riyadh

test("writes are off by default and need account + PIN", () => {
  assert.match(writeBlockReason(readWritePolicy({}), "acc-1"), /switched off/);
  assert.match(writeBlockReason(readWritePolicy({ ...env, SNAPCHAT_APPROVAL_PIN_HASH: "" }), "acc-1"), /PIN/);
  assert.match(writeBlockReason(policy, "acc-2"), /not in SNAPCHAT_WRITE_ACCOUNT_IDS/);
  assert.equal(writeBlockReason(policy, "acc-1"), null);
});

test("invalid limits fail closed instead of switching a limit off", () => {
  assert.throws(() => readWritePolicy({ ...env, SNAP_MAX_BID: "abc" }), /SNAP_MAX_BID/);
  assert.throws(() => readWritePolicy({ ...env, SNAP_MAX_BUDGET_STEP_PCT: "0" }), /SNAP_MAX_BUDGET_STEP_PCT/);
  assert.throws(() => readWritePolicy({ ...env, SNAP_NEW_ADSQUAD_MAX_BUDGET: "900" }), /above/);
});

test("budget: step, 24h and absolute caps", () => {
  assert.deepEqual(checkBudgetChange(policy, { before: 100, after: 150, now: noon }).errors, []);
  assert.equal(checkBudgetChange(policy, { before: 100, after: 150, now: noon }).added_daily_budget, 50);
  assert.match(checkBudgetChange(policy, { before: 100, after: 151, now: noon }).errors.join(), /50% allowed in one step/);
  assert.match(checkBudgetChange(policy, { before: 150, after: 225, baseline24h: 100, now: noon }).errors.join(), /per 24 hours/);
  assert.match(checkBudgetChange(policy, { before: 500, after: 700, now: noon }).errors.join(), /cap of 600/);
  assert.deepEqual(checkBudgetChange(policy, { before: 400, after: 100, now: noon }).errors, []);
  assert.equal(checkBudgetChange(policy, { before: 400, after: 100, now: noon }).added_daily_budget, 0);
  assert.equal(checkBudgetChange(policy, { before: 100, after: 120, status: "PAUSED", now: noon }).added_daily_budget, 0);
});

test("budget raise late in the Riyadh day warns", () => {
  const late = new Date("2026-12-12T16:00:00Z"); // 19:00 Riyadh
  assert.match(checkBudgetChange(policy, { before: 100, after: 120, now: late }).warnings.join(), /after 18:00 Riyadh/);
});

test("bids: no Auto Bid, cap, step", () => {
  assert.match(checkBidChange(policy, { before: 15, after: null, beforeStrategy: "TARGET_COST", afterStrategy: "AUTO_BID" }).errors.join(), /Auto Bid is not allowed/);
  assert.match(checkBidChange(policy, { before: 15, after: 19, beforeStrategy: "TARGET_COST", afterStrategy: "TARGET_COST" }).errors.join(), /25% allowed/);
  assert.deepEqual(checkBidChange(policy, { before: 15, after: 18.5, beforeStrategy: "TARGET_COST", afterStrategy: "TARGET_COST" }).errors, []);
  assert.match(checkBidChange(policy, { before: 38, after: 41, beforeStrategy: "TARGET_COST", afterStrategy: "TARGET_COST" }).errors.join(), /cap of 40/);
  assert.equal(checkBidChange(readWritePolicy({ ...env, SNAP_ALLOW_AUTO_BID: "true" }), { before: 15, after: null, beforeStrategy: "TARGET_COST", afterStrategy: "AUTO_BID" }).errors.length, 0);
});

test("activation counts the budget that starts", () => {
  const r = checkActivation(policy, { level: "campaign", currentStatus: "PAUSED", newStatus: "ACTIVE", startingBudgets: [50, 60] });
  assert.equal(r.added_daily_budget, 110);
  assert.match(checkActivation(policy, { level: "adsquad", currentStatus: "PAUSED", newStatus: "ACTIVE", startingBudgets: [700] }).errors.join(), /cap of 600/);
  assert.match(checkActivation(policy, { level: "ad", currentStatus: "ACTIVE", newStatus: "ACTIVE" }).errors.join(), /already/);
});

test("duplicate: $40-60, max 4 ads, ads must be in the source", () => {
  const base = { bid: 17.85, bidStrategy: "TARGET_COST", sourceAdIds: ["a", "b", "c", "d", "e"], sourceHasLifetimeBudget: false };
  assert.deepEqual(checkDuplicate(policy, { ...base, dailyBudget: 50, adIds: ["a", "b"] }).errors, []);
  assert.match(checkDuplicate(policy, { ...base, dailyBudget: 80, adIds: ["a"] }).errors.join(), /40-60/);
  assert.match(checkDuplicate(policy, { ...base, dailyBudget: 50, adIds: ["a", "b", "c", "d", "e"] }).errors.join(), /At most 4/);
  assert.match(checkDuplicate(policy, { ...base, dailyBudget: 50, adIds: ["z"] }).errors.join(), /not in the source/);
  assert.match(checkDuplicate(policy, { ...base, bidStrategy: "AUTO_BID", bid: null, dailyBudget: 50, adIds: ["a"] }).errors.join(), /Auto Bid/);
});

test("24h added-budget cap across changes", () => {
  assert.deepEqual(checkAddedBudget24h(policy, { alreadyAdded24h: 900, adding: 100 }), []);
  assert.match(checkAddedBudget24h(policy, { alreadyAdded24h: 950, adding: 100 }).join(), /24-hour cap of 1000/);
  assert.deepEqual(checkAddedBudget24h(policy, { alreadyAdded24h: 5000, adding: 0 }), []);
});

test("copies are created PAUSED with the chosen budget and bid", () => {
  const src = { id: "s1", name: "src", campaign_id: "c1", status: "ACTIVE", daily_budget_micro: 3e8, bid_micro: 17.85e6, bid_strategy: "TARGET_COST", created_at: "x", updated_at: "y", delivery_status: ["OK"], end_time: "2020-01-01T00:00:00Z", targeting: { geos: [{ country_code: "sa" }] } };
  const c = adsquadCopy(src, { name: "dup", dailyBudget: 50, bid: 16, bidStrategy: "TARGET_COST", now: noon });
  assert.equal(c.status, "PAUSED"); assert.equal(c.daily_budget_micro, 50e6); assert.equal(c.bid_micro, 16e6);
  assert.equal(c.id, undefined); assert.equal(c.updated_at, undefined); assert.equal(c.end_time, undefined);
  assert.deepEqual(c.targeting, src.targeting);
  const ad = adCopy({ id: "a1", ad_squad_id: "s1", creative_id: "cr", name: "ad", status: "ACTIVE", review_status: "APPROVED", render_type: "STATIC" }, { adSquadId: "s2" });
  assert.deepEqual(ad, { ad_squad_id: "s2", creative_id: "cr", name: "ad", status: "PAUSED", render_type: "STATIC" });
  assert.equal(forUpdate({ bid_strategy: "AUTO_BID", bid_micro: 5, updated_at: 1 }).bid_micro, undefined);
});

test("copies always carry a placement, because Snapchat never returns the source's", () => {
  const opts = { name: "dup", dailyBudget: 50, bid: 16, bidStrategy: "TARGET_COST", now: noon };
  const c = adsquadCopy({ id: "s1", placement: "UNSUPPORTED" }, opts);
  assert.deepEqual(c.placement_v2, { config: "AUTOMATIC" });
  assert.equal("placement" in c, false);
  const own = { config: "CUSTOM", platforms: ["SNAPCHAT"], snapchat_positions: ["INTERSTITIAL_USER"] };
  assert.deepEqual(adsquadCopy({ id: "s1", placement_v2: own }, opts).placement_v2, own);
  const base = { bid: 16, bidStrategy: "TARGET_COST", dailyBudget: 50, adIds: ["a"], sourceAdIds: ["a"] };
  assert.match(checkDuplicate(policy, base).warnings.join(), /automatic placements/);
  assert.doesNotMatch(checkDuplicate(policy, { ...base, placementKnown: true }).warnings.join(), /automatic placements/);
});

test("a scheduled copy starts at midnight Riyadh, counts its budget and says so", () => {
  const start = parseStartDate("2026-12-13", noon);
  assert.equal(start.toISOString(), "2026-12-12T21:00:00.000Z");
  assert.equal(parseStartDate(undefined, noon), null);
  for (const bad of ["2026-12-12", "2026-12-11", "2027-02-30", "13/12/2026", "2027-01-30"]) assert.throws(() => parseStartDate(bad, noon), /start_date/);
  const c = adsquadCopy({ id: "s1", end_time: "2026-12-12T20:00:00Z" }, { name: "13 Dec", dailyBudget: 60, bid: 16, bidStrategy: "TARGET_COST", startAt: start, now: noon });
  assert.equal(c.start_time, "2026-12-12T21:00:00.000Z"); assert.equal(c.status, "PAUSED"); assert.equal(c.end_time, undefined);
  const base = { bid: 16, bidStrategy: "TARGET_COST", dailyBudget: 60, adIds: ["a"], sourceAdIds: ["a"] };
  const on = checkDuplicate(policy, { ...base, startDate: "2026-12-13" });
  assert.equal(on.added_daily_budget, 60); assert.match(on.warnings.join(), /turns the copy on/); assert.doesNotMatch(on.warnings.join(), /created PAUSED/);
  assert.equal(checkDuplicate(policy, base).added_daily_budget, 0);
  assert.equal(adCopy({ id: "a" }, { adSquadId: "s2", status: "ACTIVE" }).status, "ACTIVE");
});

test("stale check and undo", () => {
  const a = { id: "x", status: "ACTIVE", daily_budget_micro: 1e8, updated_at: "t1" };
  assert.equal(sameState(a, { ...a }), true);
  assert.equal(sameState(a, { ...a, updated_at: "t2" }), false);
  assert.deepEqual(undoArgs({ kind: "adsquad_budget", params: { adsquad_id: "x" }, before: { daily_budget_micro: 1e8 } }), { kind: "adsquad_budget", adsquad_id: "x", daily_budget: 100 });
  assert.deepEqual(undoArgs({ kind: "duplicate_adsquad", params: {}, result: { created_adsquad_id: "n" } }), { kind: "status", level: "adsquad", entity_id: "n", status: "PAUSED" });
});

test("amounts and PIN", () => {
  assert.equal(parseAmount(50, "x"), 50);
  assert.equal(parseAmount("17.85", "x"), 17.85);
  assert.throws(() => parseAmount(-1, "x"));
  assert.throws(() => parseAmount(1.234, "x"));
  assert.equal(verifyApprovalPin("lord-2026", PIN_HASH), true);
  assert.equal(verifyApprovalPin("lord-2027", PIN_HASH), false);
  assert.equal(verifyApprovalPin("lord-2026", ""), false);
});
