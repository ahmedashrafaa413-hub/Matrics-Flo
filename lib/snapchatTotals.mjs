// Decides which saved Snapchat account totals can be shown, and what must be
// fetched again. Pure, so the rules can be tested without Snapchat or a database.
import { MAX_DAILY_RANGE_DAYS } from "./snapchatDaily.mjs";

const DAY = 86400000, MINUTE = 60000;
// Saved numbers newer than this count as current.
export const FRESH_MS = 5 * MINUTE;
// Older saved numbers are shown, marked as updating, up to this age. One day on
// its own moves quickly, so old purchases next to live spend would mislead.
const SHOW_ONE_DAY_MS = 30 * MINUTE, SHOW_RANGE_MS = 12 * 60 * MINUTE;
// Snapchat may still correct a day for a while after it ends.
const SETTLE_MS = 3 * DAY;
export const TOTAL_KEYS = ["clicks", "impressions", "purchases", "sales"];

const dayEnd = (day) => Date.parse(`${day}T00:00:00+03:00`) + DAY;
const rowKey = (since, until) => `${since}:${until}`;

export function daysOf({ since, until }) {
  const days = [];
  for (let t = Date.parse(since); t <= Date.parse(until); t += DAY) days.push(new Date(t).toISOString().slice(0, 10));
  return days;
}

// Day buckets follow the account's own clock, so other time zones use whole ranges.
export function usesDays(range, timezone) {
  return timezone === "Asia/Riyadh" && daysOf(range).length <= MAX_DAILY_RANGE_DAYS;
}

function parts(range, timezone) {
  return usesDays(range, timezone) ? daysOf(range).map((day) => ({ since: day, until: day })) : [{ since: range.since, until: range.until }];
}

const index = (rows) => new Map(rows.map((row) => [rowKey(row.since, row.until), row]));
const isSettled = (row) => Date.parse(row.fetched_at) >= dayEnd(row.until) + SETTLE_MS;
const isCurrent = (row, now) => isSettled(row) || now - Date.parse(row.fetched_at) < FRESH_MS;

// status: complete (current), stale (shown while a new answer is fetched) or pending (nothing to show yet).
export function savedTotals(rows, range, timezone, now = Date.now()) {
  const saved = index(rows), wanted = parts(range, timezone).map((p) => saved.get(rowKey(p.since, p.until)));
  const maxAge = range.since === range.until ? SHOW_ONE_DAY_MS : SHOW_RANGE_MS;
  if (wanted.some((row) => !row || (!isSettled(row) && now - Date.parse(row.fetched_at) > maxAge))) return { status: "pending", totals: null, as_of: null };
  const totals = Object.fromEntries(TOTAL_KEYS.map((key) => [key, wanted.reduce((sum, row) => sum + Number(row.totals[key]), 0)]));
  const open = wanted.filter((row) => !isSettled(row)).map((row) => row.fetched_at).sort();
  return { status: wanted.every((row) => isCurrent(row, now)) ? "complete" : "stale", totals, as_of: open[0] || wanted.map((row) => row.fetched_at).sort()[0] };
}

// The Snapchat report that brings a range up to date, or null when it is current.
// By day, only the days from the first to the last one that needs it are asked for.
export function refreshPlan(rows, range, timezone, now = Date.now()) {
  const saved = index(rows);
  const old = parts(range, timezone).filter((part) => {
    const row = saved.get(rowKey(part.since, part.until));
    return !row || !isCurrent(row, now);
  });
  return old.length ? { since: old[0].since, until: old.at(-1).until, daily: usesDays(range, timezone) } : null;
}

const pick = (source) => ({ clicks: source.swipes, impressions: source.impressions, purchases: source.purchases, sales: source.revenue });

// Rows to save from one complete live answer. A day Snapchat left out had no delivery.
export function rowsFromReport(pass, summary) {
  const clean = (totals) => Object.fromEntries(TOTAL_KEYS.map((key) => [key, Number(totals?.[key]) || 0]));
  if (!pass.daily) return [{ since: pass.since, until: pass.until, totals: clean(pick(summary)) }];
  const byDate = new Map((summary.daily || []).map((day) => [day.date, day]));
  return daysOf(pass).map((day) => ({ since: day, until: day, totals: clean(pick(byDate.get(day) || {})) }));
}
