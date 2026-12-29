// Reads a Salla orders export (CSV or XLSX) in the browser and adds it up per
// hour. Only day totals per hour leave the browser: no order or customer data.
// Also accepts a prepared .json file: { days: [{ day, orders_all, hours }] }.
const fail = (message) => { throw new Error(message); };
const text = (value) => String(value ?? "").replace(/[\u200e\u200f\u202a-\u202e]/g, "").replace(/\s+/g, " ").trim();
const COLUMNS = { id: "رقم الطلب", status: "حالة الطلب", time: "تاريخ الطلب", total: "صافي المبيعات", currency: "عملة الطلب" };
const DELETED = /محذوف/;
const VOID = /ملغ|مسترجع|مرتجع|استرجاع|cancel|refund|return/i;

export function orderTime(value) {
  const raw = text(value);
  // Excel stores a date as days since 1899-12-30.
  if (/^\d+(\.\d+)?$/.test(raw) && +raw > 40000 && +raw < 75000) {
    const iso = new Date(Math.round((+raw - 25569) * 86400) * 1000).toISOString();
    return { day: iso.slice(0, 10), hour: Number(iso.slice(11, 13)), timed: raw.includes("."), serial: true };
  }
  const match = raw.match(/^(\d{1,4})[/.-](\d{1,2})[/.-](\d{1,4})(?:[T ,]+(\d{1,2}):(\d{2})(?::\d{2})?(?:\.\d+)?\s*(am|pm|ص|م)?)?/i);
  if (!match) fail(`تاريخ غير مفهوم في الملف: ${raw.slice(0, 40)}`);
  let [y, m, d] = match.slice(1, 4).map(Number);
  if (y < 100) [y, d] = [d, y];
  const date = new Date(Date.UTC(y, m - 1, d));
  if (y < 2015 || y > 2100 || date.getUTCMonth() !== m - 1 || date.getUTCDate() !== d) fail(`تاريخ غير صحيح في الملف: ${raw.slice(0, 40)}`);
  let hour = Number(match[4] || 0);
  if (match[6]) hour = (hour % 12) + (/pm|م/i.test(match[6]) ? 12 : 0);
  if (hour > 23) fail(`وقت غير صحيح في الملف: ${raw.slice(0, 40)}`);
  return { day: date.toISOString().slice(0, 10), hour, timed: match[4] !== undefined };
}

// Feed it rows; the first row that has the order number column is the header.
export function hourCollector() {
  let index = null, timed = false;
  const seen = new Set(), days = new Map();
  return {
    add(row) {
      if (!index) {
        const names = Array.from(row, text);
        if (!names.includes(COLUMNS.id)) return null;
        index = Object.fromEntries(Object.entries(COLUMNS).map(([key, name]) => [key, names.indexOf(name)]));
        const missing = ["status", "time", "total"].filter((key) => index[key] < 0).map((key) => COLUMNS[key]);
        if (missing.length) fail(`الملف ناقصه أعمدة: ${missing.join("، ")}`);
        return new Set(Object.values(index).filter((i) => i >= 0));
      }
      const id = text(row[index.id]);
      if (!id || seen.has(id)) return null;
      seen.add(id);
      const status = text(row[index.status]);
      if (DELETED.test(status)) return null;
      const currency = index.currency >= 0 ? text(row[index.currency]) : "";
      if (currency && currency !== "SAR") fail(`عملة غير الريال في الطلب ${id}`);
      const total = Number(text(row[index.total]).replace(/,/g, ""));
      if (!text(row[index.total]) || !Number.isFinite(total)) fail(`مبلغ غير مفهوم في الطلب ${id}`);
      const at = orderTime(row[index.time]);
      // An Excel whole number can be an order at exactly midnight; text without a time cannot.
      if (!at.timed && !at.serial) fail("الملف فيه تاريخ الطلب من غير الساعة");
      timed ||= at.timed;
      if (!days.has(at.day)) days.set(at.day, { day: at.day, orders_all: 0, hours: Array.from({ length: 24 }, () => [0, 0]) });
      const entry = days.get(at.day);
      entry.orders_all++;
      if (!VOID.test(status)) { entry.hours[at.hour][0]++; entry.hours[at.hour][1] += Math.max(0, total); }
      return null;
    },
    result() {
      if (!index) fail("ده مش ملف طلبات سلة: عمود «رقم الطلب» مش موجود");
      if (!days.size) fail("الملف مفيهوش طلبات");
      if (!timed) fail("الملف فيه تاريخ الطلب من غير الساعة");
      const list = [...days.values()].sort((a, b) => a.day.localeCompare(b.day));
      for (const entry of list) for (const hour of entry.hours) hour[1] = Math.round(hour[1] * 100) / 100;
      return list;
    }
  };
}

export function readCsv(source, onRow) {
  const input = source.replace(/^\ufeff/, "");
  const first = input.split("\n", 1)[0];
  const separator = [",", ";", "\t"].sort((a, b) => first.split(b).length - first.split(a).length)[0];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (c === '"') { if (quoted && input[i + 1] === '"') { cell += c; i++; } else quoted = !quoted; }
    else if (!quoted && (c === separator || c === "\n")) { row.push(cell); cell = ""; if (c === "\n") { onRow(row); row = []; } }
    else cell += c;
  }
  if (cell || row.length) onRow([...row, cell]);
}

const ENTITIES = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
const unescape = (value) => value.replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, x) =>
  x[0] === "#" ? String.fromCodePoint(x[1].toLowerCase() === "x" ? parseInt(x.slice(2), 16) : Number(x.slice(1))) : ENTITIES[x.toLowerCase()]);
const MAX_XML = 550_000_000;

// A minimal XLSX reader: an .xlsx file is a ZIP of XML sheets.
export async function readXlsx(buffer, onRow) {
  const view = new DataView(buffer), decoder = new TextDecoder(), files = new Map();
  const u16 = (i) => view.getUint16(i, true), u32 = (i) => view.getUint32(i, true);
  let p = buffer.byteLength - 22;
  while (p >= 0 && u32(p) !== 0x06054b50) p--;
  if (p < 0) fail("ملف Excel غير صالح أو عليه كلمة مرور");
  const count = u16(p + 10);
  p = u32(p + 16);
  for (let i = 0; i < count; i++) {
    files.set(decoder.decode(new Uint8Array(buffer, p + 46, u16(p + 28))), { at: u32(p + 42), size: u32(p + 20), method: u16(p + 10) });
    p += 46 + u16(p + 28) + u16(p + 30) + u16(p + 32);
  }
  const scan = async (name, tag, onItem) => {
    const file = files.get(name);
    const start = file.at + 30 + u16(file.at + 26) + u16(file.at + 28);
    let stream = new Blob([new Uint8Array(buffer, start, file.size)]).stream();
    if (file.method === 8) stream = stream.pipeThrough(new DecompressionStream("deflate-raw"));
    else if (file.method) fail("ضغط ملف Excel غير مدعوم");
    const reader = stream.pipeThrough(new TextDecoderStream()).getReader(), close = `</${tag}>`;
    let xml = "", size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_XML) fail("الملف كبير جدًا. صدّر فترة أقصر");
      xml += value;
      let from = 0, end;
      while ((end = xml.indexOf(close, from)) >= 0) { onItem(xml.slice(from, end)); from = end + close.length; }
      xml = xml.slice(from);
    }
  };
  const inline = (xml) => Array.from(xml.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g), (m) => unescape(m[1])).join("");
  const strings = [];
  if (files.has("xl/sharedStrings.xml")) await scan("xl/sharedStrings.xml", "si", (xml) => strings.push(inline(xml)));
  const sheet = [...files.keys()].filter((name) => /^xl\/worksheets\/sheet\d+\.xml$/.test(name)).sort()[0];
  if (!sheet) fail("ملف Excel مفيهوش ورقة بيانات");
  let needed = null;
  await scan(sheet, "row", (xml) => {
    const row = [];
    for (const [, tag, body] of xml.matchAll(/<c\s([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const column = body && tag.match(/\br="([A-Z]+)/)?.[1];
      if (!column) continue;
      let i = 0;
      for (const c of column) i = i * 26 + c.charCodeAt(0) - 64;
      i--;
      if (needed && !needed.has(i)) continue;
      const type = tag.match(/\bt="(\w+)"/)?.[1], value = body.match(/<v>([^<]*)<\/v>/)?.[1] ?? "";
      row[i] = type === "s" ? strings[+value] : type === "inlineStr" ? inline(body) : unescape(value);
    }
    needed = onRow(row) || needed;
  });
}

export async function readOrdersFile(file) {
  if (/\.json$/i.test(file.name)) {
    let days;
    try { days = JSON.parse(await file.text()).days; } catch { days = null; }
    if (!Array.isArray(days)) fail("ملف JSON غير مفهوم");
    return days;
  }
  const collector = hourCollector();
  if (/\.csv$/i.test(file.name)) readCsv(await file.text(), (row) => collector.add(row));
  else if (/\.xlsx$/i.test(file.name)) await readXlsx(await file.arrayBuffer(), (row) => collector.add(row));
  else fail("اختار ملف CSV أو XLSX");
  return collector.result();
}
