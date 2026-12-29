// Reads and writes the store's hours for a workspace the caller is authorized for.
import { createSupabaseAdminClient } from "./supabaseServer";
import { emptyDay, hoursFromReadings, riyadhClock } from "./storeHours.mjs";

const PAGE = 1000;
const check = ({ data, error }) => { if (error) throw new Error(`Store hours unavailable: ${error.message}`); return data; };

async function readAll(table, columns, order, { workspaceId, since, until }) {
  const admin = createSupabaseAdminClient(), rows = [];
  for (let from = 0; ; from += PAGE) {
    let query = admin.from(table).select(columns).eq("workspace_id", workspaceId).gte("day", since).lte("day", until);
    for (const column of order) query = query.order(column);
    const page = check(await query.range(from, from + PAGE - 1));
    rows.push(...page);
    if (page.length < PAGE) return rows;
  }
}

// One entry per calendar day. source: "orders" (exact, from an orders file), "readings"
// (differences between hourly totals) or null (nothing recorded). Unknown hours are null.
// live: today's running totals, to fill the hour still running.
export async function getStoreHours({ workspaceId, since, until, live = null, now = new Date() }) {
  const range = { workspaceId, since, until };
  const [exact, readings] = await Promise.all([
    readAll("store_hour_days", "day,hours", ["day"], range),
    readAll("store_hour_readings", "day,closed_hours,orders,revenue", ["day", "closed_hours"], range)
  ]);
  const files = new Map(exact.map((row) => [row.day, row.hours]));
  const read = Map.groupBy ? Map.groupBy(readings, (row) => row.day) : readings.reduce((map, row) => map.set(row.day, [...(map.get(row.day) || []), row]), new Map());
  const clock = riyadhClock(now), days = [];
  for (let t = Date.parse(since); t <= Date.parse(until); t += 86400000) {
    const day = new Date(t).toISOString().slice(0, 10);
    const running = live && day === clock.day ? { hour: clock.hour, ...live } : null;
    if (files.has(day)) days.push({ day, source: "orders", hours: files.get(day) });
    else if (read.has(day) || running) days.push({ day, source: "readings", hours: hoursFromReadings(read.get(day) || [], running) });
    else days.push({ day, source: null, hours: emptyDay() });
  }
  return days;
}

export async function saveStoreDays(workspaceId, days) {
  const admin = createSupabaseAdminClient(), imported_at = new Date().toISOString();
  for (let i = 0; i < days.length; i += 500) {
    check(await admin.from("store_hour_days").upsert(
      days.slice(i, i + 500).map(({ day, hours }) => ({ workspace_id: workspaceId, day, hours, imported_at })), { onConflict: "workspace_id,day" }));
  }
}

export async function hasReading(workspaceId, { day, closed_hours }) {
  const rows = check(await createSupabaseAdminClient().from("store_hour_readings").select("day")
    .eq("workspace_id", workspaceId).eq("day", day).eq("closed_hours", closed_hours).limit(1));
  return rows.length > 0;
}

export async function saveReading(workspaceId, slot, { orders, revenue }) {
  check(await createSupabaseAdminClient().from("store_hour_readings")
    .upsert({ workspace_id: workspaceId, ...slot, orders, revenue }, { onConflict: "workspace_id,day,closed_hours", ignoreDuplicates: true }));
}

export async function crmWorkspaces() {
  const rows = check(await createSupabaseAdminClient().from("platform_connections").select("workspace_id").eq("provider", "crm").eq("is_active", true));
  return [...new Set(rows.map((row) => row.workspace_id))];
}

export async function isJobSecret(name, secret) {
  if (!secret || secret.length > 200) return false;
  return check(await createSupabaseAdminClient().rpc("is_job_secret", { p_name: name, p_secret: secret })) === true;
}
