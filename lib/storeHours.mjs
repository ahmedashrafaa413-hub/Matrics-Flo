// Store sales by hour (Asia/Riyadh), without network or database access.
const HOUR_MS = 3600000;
const round = (value) => Math.round(value * 100) / 100;
export const emptyDay = () => Array.from({ length: 24 }, () => null);

export function riyadhClock(now = new Date()) {
  const local = new Date(now.getTime() + 3 * HOUR_MS).toISOString();
  return { day: local.slice(0, 10), hour: Number(local.slice(11, 13)) };
}

// Which running total a reading taken now closes: after midnight it is all of yesterday.
export function readingSlot(now = new Date()) {
  const { day, hour } = riyadhClock(now);
  return hour ? { day, closed_hours: hour } : { day: riyadhClock(new Date(now.getTime() - 24 * HOUR_MS)).day, closed_hours: 24 };
}

// Turns running totals into hours. An hour between two readings that are more than
// an hour apart stays null: its share is unknown, never guessed. A cancellation can
// lower the running total, so a difference below zero counts as zero.
export function hoursFromReadings(readings, live = null) {
  const hours = emptyDay();
  let last = { closed: 0, orders: 0, revenue: 0 };
  const points = [...readings].sort((a, b) => a.closed_hours - b.closed_hours)
    .map((r) => ({ closed: r.closed_hours, orders: Number(r.orders), revenue: Number(r.revenue) }));
  // The hour still running, from the live total.
  if (live) points.push({ closed: live.hour + 1, orders: live.orders, revenue: live.revenue });
  for (const point of points) {
    if (point.closed <= last.closed) continue;
    const orders = Math.max(0, point.orders - last.orders), revenue = Math.max(0, round(point.revenue - last.revenue));
    if (point.closed - last.closed === 1) hours[last.closed] = [orders, revenue];
    else if (!orders && !revenue) for (let h = last.closed; h < point.closed; h++) hours[h] = [0, 0];
    last = point;
  }
  return hours;
}

const DATE = /^\d{4}-\d{2}-\d{2}$/;
const realDate = (day) => DATE.test(day) && !Number.isNaN(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;

// Checks an upload: [{ day, orders_all, hours: 24 x [orders, revenue] }]. Only finished days count.
export function validateImport(days, today) {
  const refuse = (message) => { throw Object.assign(new Error(message), { status: 400 }); };
  if (!Array.isArray(days) || !days.length || days.length > 4000) refuse("The file has no days to import");
  const seen = new Set();
  for (const row of days) {
    if (typeof row?.day !== "string" || !realDate(row.day) || row.day < "2015-01-01" || seen.has(row.day)) refuse("The file has an invalid or repeated date");
    seen.add(row.day);
    if (!Array.isArray(row.hours) || row.hours.length !== 24 || !row.hours.every((h) => Array.isArray(h) && h.length === 2 &&
      Number.isInteger(h[0]) && h[0] >= 0 && h[0] < 100000 && Number.isFinite(h[1]) && h[1] >= 0 && h[1] < 1e8)) refuse(`Invalid hours on ${row.day}`);
  }
  return days.filter((row) => row.day < today).sort((a, b) => a.day.localeCompare(b.day));
}

const WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

// Average orders and revenue of each hour, over all days and per weekday, from known hours only.
export function averageHours(days) {
  const make = () => Array.from({ length: 24 }, () => ({ n: 0, orders: 0, revenue: 0 }));
  const all = make(), week = WEEKDAYS.map(make);
  for (const { day, hours } of days) hours.forEach((value, hour) => {
    if (!value) return;
    for (const cell of [all[hour], week[new Date(day).getUTCDay()][hour]]) { cell.n++; cell.orders += value[0]; cell.revenue += value[1]; }
  });
  const mean = (cells) => ({
    days: cells.map((c) => c.n),
    orders: cells.map((c) => (c.n ? round(c.orders / c.n) : null)),
    revenue: cells.map((c) => (c.n ? round(c.revenue / c.n) : null))
  });
  return { by_hour: mean(all), by_weekday: Object.fromEntries(WEEKDAYS.map((name, i) => [name, mean(week[i])])) };
}
