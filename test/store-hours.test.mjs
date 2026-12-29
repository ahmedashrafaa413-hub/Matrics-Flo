import test from "node:test";
import assert from "node:assert/strict";
import { deflateRawSync } from "node:zlib";
import { readFile } from "node:fs/promises";
import { averageHours, hoursFromReadings, readingSlot, riyadhClock, validateImport } from "../lib/storeHours.mjs";
import { hourCollector, orderTime, readCsv, readOrdersFile } from "../lib/ordersFile.mjs";

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), "utf8");
const reading = (closed_hours, orders, revenue) => ({ closed_hours, orders, revenue });

test("a reading closes the hour before it; after midnight it closes yesterday", () => {
  assert.deepEqual(riyadhClock(new Date("2026-12-28T21:30:00Z")), { day: "2026-12-29", hour: 0 });
  assert.deepEqual(readingSlot(new Date("2026-12-28T21:01:00Z")), { day: "2026-12-28", closed_hours: 24 });
  assert.deepEqual(readingSlot(new Date("2026-12-29T07:01:00Z")), { day: "2026-12-29", closed_hours: 10 });
});

test("hours are differences between readings and a gap stays unknown", () => {
  const hours = hoursFromReadings([reading(2, 5, 500), reading(1, 2, 200), reading(5, 9, 900), reading(6, 8, 850)], { hour: 6, orders: 10, revenue: 1000 });
  assert.deepEqual(hours.slice(0, 8), [[2, 200], [3, 300], null, null, null, [0, 0], [2, 150], null]);
  // Nothing sold across a gap means every hour in it is zero.
  assert.deepEqual(hoursFromReadings([reading(1, 2, 200), reading(4, 2, 200)]).slice(0, 4), [[2, 200], [0, 0], [0, 0], [0, 0]]);
  assert.ok(hoursFromReadings([]).every((h) => h === null));
});

const HEADER = "رقم الطلب,حالة الطلب,رقم الجوال,تاريخ الطلب,صافي المبيعات,عملة الطلب";
const CSV = [HEADER,
  '1,تم التنفيذ,0500000001,2026-12-22 09:15:00,"1,100.50",SAR',
  "1,تم التنفيذ,0500000001,2026-12-22 09:15:00,1100.50,SAR",
  "2,ملغي,0500000002,2026-12-22 09:40:00,300,SAR",
  "3,محذوف,0500000003,2026-12-22 10:00:00,300,SAR",
  "4,تم التوصيل,0500000004,2026-12-23 23:59:59,200,SAR"].join("\n");

test("an orders file becomes totals per hour with no customer data", async () => {
  const days = await readOrdersFile(new File([CSV], "orders.csv"));
  assert.deepEqual(days.map((d) => [d.day, d.orders_all]), [["2026-12-22", 2], ["2026-12-23", 1]]);
  assert.deepEqual(days[0].hours[9], [1, 1100.5]);
  assert.deepEqual(days[1].hours[23], [1, 200]);
  assert.doesNotMatch(JSON.stringify(days), /05000/);
});

function zip(files) {
  const parts = [], central = [];
  let offset = 0;
  for (const [name, content] of Object.entries(files)) {
    const data = deflateRawSync(Buffer.from(content)), title = Buffer.from(name);
    const local = Buffer.alloc(30), entry = Buffer.alloc(46);
    local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(title.length, 26);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(title.length, 28); entry.writeUInt32LE(offset, 42);
    parts.push(local, title, data); central.push(entry, title);
    offset += 30 + title.length + data.length;
  }
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(Object.keys(files).length, 10); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, ...central, end]);
}

test("an Excel export reads the same, with text or Excel dates", async () => {
  const names = ["رقم الطلب", "حالة الطلب", "تاريخ الطلب", "صافي المبيعات"];
  const cell = (ref, value, shared) => (shared ? `<c r="${ref}" t="s"><v>${value}</v></c>` : `<c r="${ref}"><v>${value}</v></c>`);
  const strings = [...names, "تم التنفيذ", "2026-12-22 09:15"];
  const sheet = `<sheetData><row>${names.map((_, i) => cell("ABCD"[i] + 1, i, true)).join("")}</row>` +
    `<row>${cell("A2", 1)}${cell("B2", 4, true)}${cell("C2", 5, true)}${cell("D2", 100)}</row>` +
    `<row>${cell("A3", 2)}${cell("B3", 4, true)}${cell("C3", 46378.5)}${cell("D3", 50)}</row></sheetData>`;
  const file = new File([zip({ "xl/sharedStrings.xml": `<sst>${strings.map((s) => `<si><t>${s}</t></si>`).join("")}</sst>`, "xl/worksheets/sheet1.xml": sheet })], "orders.xlsx");
  const days = await readOrdersFile(file);
  assert.equal(days[0].day, "2026-12-22");
  assert.deepEqual(days[0].hours[9], [1, 100]);
  assert.deepEqual(days[0].hours[12], [1, 50]);
});

test("a file that would give wrong hours is refused", async () => {
  await assert.rejects(readOrdersFile(new File(["a,b\n1,2"], "x.csv")), /رقم الطلب/);
  await assert.rejects(readOrdersFile(new File([CSV.replace("0500000004,2026-12-23 23:59:59,200,SAR", "1,2026-12-23 10:00,200,USD")], "x.csv")), /عملة/);
  const untimed = hourCollector();
  readCsv(`${HEADER}\n1,تم التنفيذ,1,46378,5,SAR`, (row) => untimed.add(row));
  assert.throws(() => untimed.result(), /الساعة/);
  const mixed = hourCollector();
  assert.throws(() => readCsv(`${CSV}\n5,تم التنفيذ,1,2026-12-22,5,SAR`, (row) => mixed.add(row)), /الساعة/);
  // The last second of a day, as Excel stores it.
  const late = orderTime(String(46378 + 86399 / 86400));
  assert.deepEqual([late.day, late.hour], ["2026-12-22", 23]);
  assert.throws(() => orderTime("2026-02-31 10:00"));
  assert.equal(orderTime("22/12/2026 01:05 م").hour, 13);
  assert.equal(orderTime("2026-12-22 12:05 AM").hour, 0);
});

test("only valid finished days are imported", () => {
  const hours = Array.from({ length: 24 }, () => [1, 10.5]);
  assert.deepEqual(validateImport([{ day: "2026-12-29", hours }, { day: "2026-12-28", hours }], "2026-12-29").map((d) => d.day), ["2026-12-28"]);
  for (const bad of [null, [], [{ day: "2026-02-31", hours }], [{ day: "2026-12-01", hours: hours.slice(1) }], [{ day: "2026-12-01", hours: [...hours.slice(1), [-1, 5]] }],
    [{ day: "2026-12-01", hours }, { day: "2026-12-01", hours }]]) assert.throws(() => validateImport(bad, "2026-12-29"), { status: 400 });
});

test("averages leave unknown hours out", () => {
  const empty = Array.from({ length: 24 }, () => null);
  const { by_hour, by_weekday } = averageHours([{ day: "2026-12-27", hours: [[2, 20], ...empty.slice(1)] }, { day: "2026-12-28", hours: [[4, 60], ...empty.slice(1)] }, { day: "2026-12-26", hours: empty }]);
  assert.deepEqual([by_hour.days[0], by_hour.orders[0], by_hour.revenue[0], by_hour.orders[1]], [2, 3, 40, null]);
  assert.equal(by_weekday.Sunday.orders[0], 2);
});

test("a CRM outage still shows the recorded hours", async () => {
  const route = await read("app/api/performance/hourly/route.js");
  assert.match(route, /try \{\s*const \{ totals \} = await fetchCrmStore[\s\S]*?\} catch[\s\S]*?await getStoreHours\(/);
});

test("the hourly job needs its secret and imports need an administrator", async () => {
  const capture = await read("app/api/store/hours/capture/route.js");
  assert.ok(capture.indexOf("isJobSecret(") < capture.indexOf("crmWorkspaces()"));
  const save = await read("app/api/store/hours/import/route.js");
  assert.match(save, /assertTrustedMutation\(request\)/);
  assert.match(save, /\["owner", "admin"\]\.includes\(workspace\.role\)/);
  const sql = await read("supabase/migrations/202612290001_store_hours.sql");
  assert.match(sql, /revoke all on function public\.is_job_secret\(text, text\) from public, anon, authenticated/);
  assert.equal(sql.match(/enable row level security/g).length, 2);
});
