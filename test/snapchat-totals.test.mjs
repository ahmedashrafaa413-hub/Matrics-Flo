import test from "node:test";
import assert from "node:assert/strict";
import { daysOf, refreshPlan, rowsFromReport, savedTotals } from "../lib/snapchatTotals.mjs";

const RIYADH = "Asia/Riyadh";
const now = Date.parse("2027-01-02T12:00:00+03:00");
const minutesAgo = (n) => new Date(now - n * 60000).toISOString();
const row = (since, purchases, fetched_at, until = since) => ({ since, until, fetched_at, totals: { clicks: 1, impressions: 10, purchases, sales: purchases * 100 } });
const week = { since: "2026-12-27", until: "2027-01-02" };
// Every day fetched at the same moment.
const weekRows = (fetched_at) => daysOf(week).map((day) => row(day, 2, fetched_at));

test("days add up to the range, and a missing day is never counted as zero", () => {
  const all = savedTotals(weekRows(minutesAgo(1)), week, RIYADH, now);
  assert.equal(all.status, "complete");
  assert.deepEqual(all.totals, { clicks: 7, impressions: 70, purchases: 14, sales: 1400 });
  const gap = savedTotals(weekRows(minutesAgo(1)).slice(1), week, RIYADH, now);
  assert.deepEqual(gap, { status: "pending", totals: null, as_of: null });
});

test("older numbers are shown as updating with their time, then not at all", () => {
  const hour = savedTotals(weekRows(minutesAgo(60)), week, RIYADH, now);
  assert.equal(hour.status, "stale");
  assert.equal(hour.as_of, minutesAgo(60));
  assert.equal(hour.totals.purchases, 14);
  assert.equal(savedTotals(weekRows(minutesAgo(13 * 60)), week, RIYADH, now).status, "pending");
  // Today alone moves fast: an hour-old answer is hidden.
  const today = { since: "2027-01-02", until: "2027-01-02" };
  assert.equal(savedTotals([row("2027-01-02", 2, minutesAgo(60))], today, RIYADH, now).status, "pending");
  assert.equal(savedTotals([row("2027-01-02", 2, minutesAgo(20))], today, RIYADH, now).status, "stale");
});

test("settled days are kept for good and only open days are fetched again", () => {
  const rows = weekRows(minutesAgo(60));
  // Dec 27-29 ended more than three days before the reading.
  assert.deepEqual(refreshPlan(rows, week, RIYADH, now), { since: "2026-12-30", until: "2027-01-02", daily: true });
  assert.equal(refreshPlan(weekRows(minutesAgo(1)), week, RIYADH, now), null);
  assert.deepEqual(refreshPlan([], week, RIYADH, now), { ...week, daily: true });
});

test("long ranges and other time zones are saved as one whole range", () => {
  const long = { since: "2026-10-05", until: "2027-01-02" };
  assert.deepEqual(refreshPlan([], long, RIYADH, now), { ...long, daily: false });
  assert.deepEqual(refreshPlan([], week, "Africa/Cairo", now), { ...week, daily: false });
  // Day rows inside the range do not stand in for the whole range.
  assert.equal(savedTotals([row("2027-01-02", 2, minutesAgo(1))], long, RIYADH, now).status, "pending");
  assert.equal(savedTotals([row(long.since, 9, minutesAgo(1), long.until)], long, RIYADH, now).totals.purchases, 9);
});

test("a day Snapchat left out of a complete report had no delivery", () => {
  const rows = rowsFromReport({ since: "2027-01-01", until: "2027-01-02", daily: true }, { daily: [{ date: "2027-01-02", swipes: 5, impressions: 50, purchases: 1, revenue: 120.5 }] });
  assert.deepEqual(rows[0].totals, { clicks: 0, impressions: 0, purchases: 0, sales: 0 });
  assert.deepEqual(rows[1], { since: "2027-01-02", until: "2027-01-02", totals: { clicks: 5, impressions: 50, purchases: 1, sales: 120.5 } });
});
