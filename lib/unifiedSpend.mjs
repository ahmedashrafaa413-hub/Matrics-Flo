
export const SPEND_PLATFORMS = [
  { key: "meta", source: "Meta Ads" }, { key: "snapchat", source: "Snapchat Ads" },
  { key: "tiktok", source: "TikTok Ads" }, { key: "google_ads", source: "Google Ads" }
];
export function spendRange(preset, now = new Date()) {
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  const shift = n => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const periods = { today: 1, last_7d: 7, last_30d: 30, last_90d: 90, maximum: 365 };
  if (preset === "yesterday") return { since: shift(-1), until: shift(-1) };
  if (preset === "this_month") return { since: today.slice(0, 7) + "-01", until: today };
  if (!periods[preset]) throw Object.assign(new Error("Unsupported date range"), { status: 400 });
  return { since: shift(1 - periods[preset]), until: today };
}
export function finiteAmount(value) {
  if (value === undefined || value === null || value === "" || !Number.isFinite(Number(value)) || Number(value) < 0) return null;
  return Number(value);
}
export function spendInSAR(amount, currency) {
  const value = finiteAmount(amount), unit = String(currency || "").toUpperCase();
  // Known pegs only. Unknown/variable FX is never silently treated as SAR.
  const rate = { SAR: 1, USD: 3.75 }[unit];
  return value === null || !rate ? null : value * rate;
}
export async function collectSpend({ selection, adapters, range }) {
  const rows = await Promise.all(SPEND_PLATFORMS.map(async platform => {
    const accountId = selection[platform.key] || "";
    const base = { ...platform, account_id: accountId, spend: null, spend_original: null, currency: "SAR", spend_currency: null, range };
    if (!accountId) return { ...base, data_status: "not_selected", error: "اختر حساب المنصة لإدخاله في الإجمالي" };
    try {
      const result = await adapters[platform.key](accountId, range);
      if (result.complete === false) return { ...base, data_status: "partial", error: "لم يكتمل تقرير الصرف" };
      const amount = finiteAmount(result.spend);
      if (amount === null) throw new Error("لم تُرجع المنصة قيمة صرف صالحة");
      const sar = spendInSAR(amount, result.currency);
      return { ...base, account_name: result.name || accountId, timezone: result.timezone || null,
        spend_original: amount, spend_currency: result.currency || null, spend: sar,
        data_status: sar === null ? "currency_unavailable" : "complete",
        error: sar === null ? "سعر تحويل العملة غير معتمد؛ الصرف الأصلي محفوظ" : null,
        clicks: finiteAmount(result.clicks), impressions: finiteAmount(result.impressions), purchases: finiteAmount(result.purchases),
        sales: spendInSAR(result.sales, result.currency), sales_original: finiteAmount(result.sales),
        attribution: result.attribution || null,
        metrics_status: result.metrics_status || ([result.clicks, result.purchases, result.sales].every(v => finiteAmount(v) !== null) ? "complete" : "unavailable"),
        metrics_error: result.metrics_error || null, metrics_as_of: result.metrics_as_of || null,
        fetched_at: new Date().toISOString(), source_mode: result.source_mode || "live" };
    } catch (error) {
      return { ...base, data_status: "unavailable", error: error.publicMessage || "تعذر جلب صرف المنصة؛ راجع اتصال الحساب وصلاحية الوصول" };
    }
  }));
  const included = rows.filter(row => row.data_status === "complete");
  const available = included.length ? Math.round(included.reduce((sum, row) => sum + row.spend, 0) * 100) / 100 : null;
  const complete = included.length === SPEND_PLATFORMS.length;
  return { rows, totals: { currency: "SAR", available, total: complete ? available : null, complete,
    included: included.map(row => row.key), missing: rows.filter(row => row.data_status !== "complete").map(row => row.key) },
    exchange_rates: { SAR_SAR: 1, USD_SAR: 3.75 }, rate_policy: "SAR and USD peg; other currencies require an approved rate" };
}

export function snapSpendPayload(data) {
  const value = data?.total_stats?.[0]?.total_stat?.stats?.spend ?? data?.total_stat?.stats?.spend;
  if (finiteAmount(value) === null) throw new Error("Snapchat spend not returned");
  return Number(value) / 1000000;
}
