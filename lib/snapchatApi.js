// lib/snapchatApi.js
// ─────────────────────────────────────────────────────────────────────────────
// Shared Snapchat Ads API helpers — date range building, stat fetching, and
// metric normalization. Used by both app/api/snapchat/insights (live,
// uncached read) and app/api/snapchat/sync (live read + persists to
// platform_daily_metrics). Keeping this in one place avoids the two routes
// drifting apart, which is what happened before: app/api/snapchat/sync had
// been overwritten with a copy of app/api/snapchat/data (a DB-cache-only
// read route) and never called the Snapchat API or wrote anything, so
// platform_daily_metrics stayed empty for every workspace no matter how
// often "sync" was clicked.
// ─────────────────────────────────────────────────────────────────────────────

import { parseTimeseries } from "./snapchatDaily.mjs";
import { entitySettings } from "./snapchatAdsManagerColumns.mjs";
const BASE = "https://adsapi.snapchat.com/v1";
// Default for the dashboard and sync: conversions on the impression date.
// Snapchat API defaults to conversion time when this parameter is omitted.
// Ads Manager can show either (its attribution setting), so live callers can
// pass actionReportTime ("conversion" puts a purchase on the day it happened).
export const ACTION_REPORT_TIME = "impression";
export const ACTION_REPORT_TIMES = ["conversion", "impression"];

// Verified fields — video_views does NOT exist in Snapchat API
export const FIELDS = [
  "impressions","swipes","spend",
  "conversion_purchases","conversion_purchases_value",
  "conversion_add_cart","conversion_start_checkout","conversion_add_billing","conversion_view_content",
  "quartile_1","quartile_2","quartile_3","view_completion","screen_time_millis",
].join(",");

const sleep   = ms => new Promise(r => setTimeout(r, ms));
const safeNum = v  => { const n=Number(v||0); return Number.isFinite(n)?n:0; };
const div     = (a,b) => { const x=safeNum(a),y=safeNum(b); return y?x/y:0; };
const micros  = v  => safeNum(v)/1_000_000;
const fix2    = v  => Number(safeNum(v).toFixed(2));
const pad     = v  => String(v).padStart(2,"0");

export function getDateRange(preset) {
  const utcNow = new Date();
  const rNow   = new Date(utcNow.getTime()+3*3600_000);
  const today  = {
    y:rNow.getUTCFullYear(), m:rNow.getUTCMonth()+1, d:rNow.getUTCDate(),
    h:rNow.getUTCHours()
  };
  function shiftDay(n) {
    const dt = new Date(Date.UTC(today.y,today.m-1,today.d));
    dt.setUTCDate(dt.getUTCDate()+n);
    return { y:dt.getUTCFullYear(), m:dt.getUTCMonth()+1, d:dt.getUTCDate() };
  }
  function stamp(p,h) { return `${p.y}-${pad(p.m)}-${pad(p.d)}T${pad(h)}:00:00.000+03:00`; }
  const nowH = today.h;
  let startDay, endDay, endHour;
  // Snapchat reporting is near-real-time (roughly 15-minute refreshes), but
  // the API requires report boundaries to be aligned to an hour. Using the
  // start of the current hour as an exclusive end boundary silently drops the
  // current partial hour. Ads Manager's "Today" view instead covers the whole
  // account day, so use tomorrow 00:00 as the exclusive boundary. Snapchat
  // returns the currently available partial-day data and keeps revising it.
  if      (preset==="today")      { startDay=today;           endDay=shiftDay(1); endHour=0; }
  else if (preset==="yesterday")  { startDay=shiftDay(-1);    endDay=today; endHour=0;    }
  else if (preset==="last_7d")    { startDay=shiftDay(-6);    endDay=today; endHour=nowH; }
  else if (preset==="last_30d")   { startDay=shiftDay(-29);   endDay=today; endHour=nowH; }
  else if (preset==="this_month") { startDay={...today,d:1};  endDay=today; endHour=nowH; }
  else if (preset==="last_90d")   { startDay=shiftDay(-89);   endDay=today; endHour=nowH; }
  else if (preset==="maximum")    { startDay=shiftDay(-364);  endDay=today; endHour=nowH; }
  else                            { startDay=shiftDay(-29);   endDay=today; endHour=nowH; }
  return { startTime:stamp(startDay,0), endTime:stamp(endDay,endHour) };
}

export async function snapFetch(url, token, retries=2) {
  for (let i=0; i<=retries; i++) {
    let res;
    try {
      res = await fetch(url,{
        headers:{Authorization:`Bearer ${token}`},
        cache:"no-store",
        signal: AbortSignal.timeout(20_000)
      });
    } catch (error) {
      if (i < retries) continue;
      return {ok:false,status:504,data:null,raw:error?.message||"Snapchat request timed out"};
    }
    const text = await res.text();
    if (res.status===429 && i<retries) { await sleep(1500*(i+1)); continue; }
    try   { return {ok:res.ok,status:res.status,data:JSON.parse(text)}; }
    catch { return {ok:res.ok,status:res.status,data:null,raw:text.slice(0,400)}; }
  }
  return {ok:false,status:429,data:null};
}

export function buildMetrics(s={}) {
  const spend=micros(s.spend), rev=micros(s.conversion_purchases_value);
  const pur=safeNum(s.conversion_purchases), atc=safeNum(s.conversion_add_cart);
  const ic=safeNum(s.conversion_start_checkout), billing=safeNum(s.conversion_add_billing);
  const vc=safeNum(s.conversion_view_content);
  const imp=safeNum(s.impressions), sw=safeNum(s.swipes);
  const q1=safeNum(s.quartile_1), q2=safeNum(s.quartile_2);
  const q3=safeNum(s.quartile_3), vcomp=safeNum(s.view_completion);
  const stms=safeNum(s.screen_time_millis);
  return {
    spend:fix2(spend), revenue:fix2(rev), purchase_value:fix2(rev),
    purchases:pur, add_to_cart:atc, initiate_checkout:ic, add_billing:billing, view_content:vc,
    impressions:imp, swipes:sw, clicks:sw,
    quartile_1:q1, quartile_2:q2, quartile_3:q3,
    view_completion:vcomp, screen_time_sec:fix2(stms/1000),
    roas:fix2(div(rev,spend)), cpa:fix2(div(spend,pur)), cost_per_atc:fix2(div(spend,atc)),
    ctr:fix2(div(sw,imp)*100), cpc:fix2(div(spend,sw)), cpm:fix2(div(spend,imp)*1000),
    hook_rate:fix2(div(q1,imp)*100), hold_rate:fix2(div(q3,q1)*100),
    completion_rate:fix2(div(vcomp,imp)*100),
  };
}

// Per-entity stats (one call per campaign/adsquad/ad). This is the ONLY
// reliable way to get real numbers: the bulk "breakdown" endpoint
// (?breakdown=campaign, one call for every entity) silently returns
// empty/zero stats for accounts with a large number of campaigns — it
// stayed unnoticed because nothing compared it against ground truth until
// app/api/snapchat/debug-compare (which already used this per-entity
// approach) showed a real account with $739k of spend having stats:{}
// from the bulk endpoint. Slower (one request per entity) but correct.
// With conversion_source_types, a source-split field can come back suffixed
// (conversion_purchases_total); keep the plain name the core metrics read.
export function withTotalNames(stats = {}) {
  const out = { ...stats };
  for (const [key, value] of Object.entries(stats)) {
    if (key.endsWith("_total")) {
      const base = key.slice(0, -"_total".length);
      if (out[base] === undefined) out[base] = value;
    }
  }
  return out;
}

export async function fetchEntityStats({level,entityId,token,startTime,endTime,swipeWindow,viewWindow,extraFields="",granularity="TOTAL",actionReportTime=ACTION_REPORT_TIME}) {
  const pathMap={campaign:"campaigns",adsquad:"adsquads",ad:"ads"};
  const path=pathMap[level]||"campaigns";
  // With the extended fields, also ask for the web-only twin of each
  // conversion field (conversion_purchases_web), as Ads Manager's "X Web".
  const statsUrl = (fields, sources = false) =>
    `${BASE}/${path}/${encodeURIComponent(entityId)}/stats` +
    `?granularity=${granularity === "DAY" ? "DAY" : "TOTAL"}&fields=${encodeURIComponent(fields)}` +
    `&start_time=${encodeURIComponent(startTime)}&end_time=${encodeURIComponent(endTime)}` +
    `&swipe_up_attribution_window=${swipeWindow}&view_attribution_window=${viewWindow}` +
    `&action_report_time=${ACTION_REPORT_TIMES.includes(actionReportTime) ? actionReportTime : ACTION_REPORT_TIME}` +
    (sources ? "&conversion_source_types=total,web" : "");

  let r = await snapFetch(extraFields ? statsUrl(`${FIELDS},${extraFields}`, true) : statsUrl(FIELDS), token);
  // Snapchat rejects the whole call for a single field it does not accept
  // here. The core fields are verified, so retry with them alone and pass
  // the reason up instead of losing the entity's numbers.
  let extraError = null;
  if (!r.ok && extraFields && r.status === 400) {
    extraError = r.data || r.raw || "HTTP 400";
    r = await snapFetch(statsUrl(FIELDS), token);
  }
  if (!r.ok) {
    return { ok: false, status: r.status, error: r.data || r.raw || null };
  }
  if (granularity === "DAY") {
    // Day buckets add up to the range total for every core field.
    const { totals, days } = parseTimeseries(r.data);
    return { ok: true, stats: totals, days, metrics: buildMetrics(totals), ...(extraError ? { extraError } : {}) };
  }
  const stats = withTotalNames(r.data?.total_stats?.[0]?.total_stat?.stats || r.data?.total_stat?.stats || {});
  return { ok: true, stats, metrics: buildMetrics(stats), ...(extraError ? { extraError } : {}) };
}

export async function fetchAdAccountSpend({accountId,token,startTime,endTime}) {
  const url =
    `${BASE}/adaccounts/${encodeURIComponent(accountId)}/stats` +
    `?granularity=TOTAL&fields=spend` +
    `&start_time=${encodeURIComponent(startTime)}&end_time=${encodeURIComponent(endTime)}`;

  const result = await snapFetch(url, token);
  if (!result.ok) {
    return { ok: false, status: result.status, error: result.data || result.raw || null };
  }

  const stats =
    result.data?.total_stats?.[0]?.total_stat?.stats ||
    result.data?.total_stat?.stats ||
    {};

  return { ok: true, spend: safeNum(stats.spend) };
}

// Direct ad-account totals only support spend, while account breakdowns can
// silently omit conversions on large accounts. For a correctness-first
// Overview, fetch every reportable campaign's authoritative stats and sum the raw
// fields. Any failed campaign request fails the whole sync so partial totals
// never replace the last complete cache.
export async function fetchAccountStats(args) {
  const campaignReportPromise = Array.isArray(args.campaignRows)
    ? Promise.resolve({
        ok: true,
        status: 200,
        rows: args.campaignRows.map((row) => ({
          id: row.entity_id,
          stats: row.stats || {}
        }))
      })
    : fetchBreakdownStats({ ...args, level: "campaign" });

  const [campaignReport, accountSpendResult] = await Promise.all([
    campaignReportPromise,
    fetchAdAccountSpend(args)
  ]);

  if (!campaignReport.ok || !accountSpendResult.ok) {
    return {
      ok: false,
      status: campaignReport.status || accountSpendResult.status || 502,
      error: campaignReport.error || accountSpendResult.error || null
    };
  }

  // The async campaign report is the complete account breakdown, including
  // paused/deleted entities that can still receive attributed conversions.
  const stats = campaignReport.rows.reduce((totals, row) => {
    for (const [key, value] of Object.entries(row.stats || {})) {
      totals[key] = (Number(totals[key]) || 0) + (Number(value) || 0);
    }
    return totals;
  }, {});

  // Snapchat only permits spend on the direct ad-account total endpoint.
  // Keep that authoritative value for exact Ads Manager spend parity.
  stats.spend = accountSpendResult.spend;

  return {
    ok: true,
    stats,
    metrics: buildMetrics(stats),
    campaigns_counted: campaignReport.rows.length,
    action_report_time: ACTION_REPORT_TIME,
    report_mode: "async"
  };
}

export function extractBreakdownStats(data, level) {
  const key = level === "adsquad" ? "adsquad" : level === "ad" ? "ad" : "campaign";
  const totalStat = data?.total_stats?.[0]?.total_stat || data?.total_stat || {};
  const items = totalStat?.breakdown_stats?.[key] || [];

  return Array.isArray(items)
    ? items
        .filter((item) => item?.id)
        .map((item) => ({ id: item.id, stats: item.stats || {} }))
    : [];
}

export function mergeBreakdownEntities(rows, entities = []) {
  const entitiesById = new Map(entities.map((entity) => [entity.id, entity]));

  return rows.map((row) => {
    const entity = entitiesById.get(row.id);
    return {
      entity_id: row.id,
      entity_name: entity?.name || `Archived / deleted (${row.id})`,
      status: entity?.status || "ARCHIVED",
      ok: true,
      stats: row.stats || {},
      metrics: buildMetrics(row.stats || {})
    };
  });
}

function normalizeCsvHeader(value) {
  return String(value || "")
    .replace(/^\uFEFF/, "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = "";
  let quoted = false;

  for (let index = 0; index < String(text || "").length; index += 1) {
    const char = text[index];
    const next = text[index + 1];

    if (quoted && char === '"' && next === '"') {
      cell += '"';
      index += 1;
    } else if (char === '"') {
      quoted = !quoted;
    } else if (!quoted && char === ",") {
      row.push(cell);
      cell = "";
    } else if (!quoted && (char === "\n" || char === "\r")) {
      if (char === "\r" && next === "\n") index += 1;
      row.push(cell);
      if (row.some((value) => String(value).trim() !== "")) rows.push(row);
      row = [];
      cell = "";
    } else {
      cell += char;
    }
  }

  row.push(cell);
  if (row.some((value) => String(value).trim() !== "")) rows.push(row);
  return rows;
}

export function parseAsyncStatsCsv(text, level, expectedEntityIds = []) {
  const csvRows = parseCsv(text);
  if (!csvRows.length) return [];

  const metricFields = new Set(FIELDS.split(","));
  const idCandidates = {
    campaign: ["campaign_id", "campaignid", "id"],
    adsquad: ["ad_squad_id", "adsquad_id", "ad_squadid", "id"],
    ad: ["ad_id", "adid", "id"]
  }[level] || ["id"];

  // Snapchat CSV downloads can start with report metadata/preamble rows.
  // Discover the actual header instead of assuming the first row is it.
  const normalizedRows = csvRows.map((row) => row.map(normalizeCsvHeader));
  let headerRowIndex = normalizedRows.findIndex((row) =>
    idCandidates.some((candidate) => row.includes(candidate))
  );

  // Snapchat occasionally labels the entity column differently in downloaded
  // campaign reports. Locate the metric header row, then identify the entity
  // column by matching its values against IDs returned by the metadata API.
  // This is safer than accepting a name-like column or relying on undocumented
  // CSV labels, and guarantees that every stats row maps to a real Ad Squad.
  const expectedIdSet = new Set(expectedEntityIds.map(String));
  if (headerRowIndex < 0 && expectedIdSet.size) {
    const metricHeaderRowIndex = normalizedRows.findIndex((row) =>
      row.some((header) => metricFields.has(header))
    );

    if (metricHeaderRowIndex >= 0) headerRowIndex = metricHeaderRowIndex;
  }

  if (headerRowIndex < 0) {
    // An async report with no delivery can contain only a status/preamble row.
    // Treat that as an empty report, but retain a useful error when Snapchat
    // returned metric columns with an unexpected entity identifier.
    const hasMetricHeader = normalizedRows.some((row) =>
      row.some((header) => metricFields.has(header))
    );
    if (!hasMetricHeader) return [];

    throw new Error(`Snapchat async ${level} report did not include an entity ID column.`);
  }

  const headers = normalizedRows[headerRowIndex];
  let idIndex = idCandidates
    .map((candidate) => headers.indexOf(candidate))
    .find((index) => index >= 0);

  if (idIndex === undefined && expectedIdSet.size) {
    const dataRows = csvRows.slice(headerRowIndex + 1);
    idIndex = headers.findIndex((_, columnIndex) =>
      dataRows.some((row) => expectedIdSet.has(String(row[columnIndex] || "").trim()))
    );
    if (idIndex < 0) idIndex = undefined;
  }

  if (idIndex === undefined) {
    throw new Error(`Snapchat async ${level} report did not include an entity ID column.`);
  }

  return csvRows.slice(headerRowIndex + 1).flatMap((values) => {
    const id = String(values[idIndex] || "").trim();
    if (!id) return [];

    const stats = {};
    for (let index = 0; index < headers.length; index += 1) {
      if (!metricFields.has(headers[index])) continue;
      const number = Number(String(values[index] || "0").replace(/,/g, ""));
      stats[headers[index]] = Number.isFinite(number) ? number : 0;
    }

    return [{ id, stats }];
  });
}

function extractAsyncReport(data) {
  return (
    data?.async_stats_reports?.[0]?.async_stats_report ||
    data?.async_stats_report ||
    null
  );
}

async function downloadAsyncCsv(url) {
  const response = await fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(60_000)
  });
  if (!response.ok) {
    throw new Error(`Failed to download Snapchat async report (HTTP ${response.status}).`);
  }
  return response.text();
}

export async function fetchBreakdownStats({
  accountId,
  level,
  token,
  startTime,
  endTime,
  swipeWindow,
  viewWindow,
  campaignIds = [],
  entityIdsByCampaign = {}
}) {
  // Snapchat only permits an Ad Squad breakdown on a Campaign stats endpoint.
  // Run one async report per parent Campaign, with bounded concurrency, then
  // combine the complete reports. Ad-account stats reject this as E1004.
  if (level === "adsquad") {
    if (!campaignIds.length) return { ok: true, status: 200, rows: [] };

    const reports = await mapWithConcurrency(campaignIds, 4, (campaignId) =>
      fetchAsyncBreakdownReport({
        ownerPath: `campaigns/${encodeURIComponent(campaignId)}`,
        breakdown: "adsquad",
        parseLevel: "adsquad",
        token,
        startTime,
        endTime,
        swipeWindow,
        viewWindow,
        expectedEntityIds: entityIdsByCampaign[campaignId] || []
      })
    );
    const failed = reports.find((report) => !report.ok);
    if (failed) return failed;
    return {
      ok: true,
      status: 200,
      rows: reports.flatMap((report) => report.rows),
      reports_count: reports.length
    };
  }

  return fetchAsyncBreakdownReport({
    ownerPath: `adaccounts/${encodeURIComponent(accountId)}`,
    breakdown: level === "ad" ? "ad" : "campaign",
    parseLevel: level,
    token,
    startTime,
    endTime,
    swipeWindow,
    viewWindow
  });
}

async function fetchAsyncBreakdownReport({
  ownerPath,
  breakdown,
  parseLevel,
  token,
  startTime,
  endTime,
  swipeWindow,
  viewWindow,
  expectedEntityIds = []
}) {
  const createUrl =
    `${BASE}/${ownerPath}/stats` +
    `?granularity=TOTAL&breakdown=${breakdown}` +
    `&fields=${encodeURIComponent(FIELDS)}` +
    `&start_time=${encodeURIComponent(startTime)}&end_time=${encodeURIComponent(endTime)}` +
    `&swipe_up_attribution_window=${swipeWindow}&view_attribution_window=${viewWindow}` +
    `&action_report_time=${ACTION_REPORT_TIME}` +
    `&omit_empty=true&async=true&async_format=csv`;

  const created = await snapFetch(createUrl, token);
  if (!created.ok) {
    return { ok: false, status: created.status, error: created.data || created.raw || null, rows: [] };
  }

  let report = extractAsyncReport(created.data);
  if (!report?.report_run_id) {
    return {
      ok: false,
      status: 502,
      error: "Snapchat did not return a report_run_id for the async report.",
      rows: []
    };
  }

  for (let attempt = 0; attempt < 60; attempt += 1) {
    const status = String(report.async_status || "").toUpperCase();

    if (status === "COMPLETED" && report.result) {
      try {
        const csv = await downloadAsyncCsv(report.result);
        return {
          ok: true,
          status: 200,
          rows: parseAsyncStatsCsv(csv, parseLevel, expectedEntityIds),
          report_run_id: report.report_run_id
        };
      } catch (error) {
        return { ok: false, status: 502, error: error.message, rows: [] };
      }
    }

    if (["FAILED", "ERROR", "CANCELED", "CANCELLED"].includes(status)) {
      return {
        ok: false,
        status: 502,
        error: report.error || `Snapchat async report ended with status ${status}.`,
        rows: []
      };
    }

    await sleep(2_000);
    const statusUrl =
      `${BASE}/${ownerPath}/stats_report` +
      `?report_run_id=${encodeURIComponent(report.report_run_id)}`;
    const polled = await snapFetch(statusUrl, token);

    if (!polled.ok) {
      return { ok: false, status: polled.status, error: polled.data || polled.raw || null, rows: [] };
    }

    report = extractAsyncReport(polled.data) || report;
  }

  return {
    ok: false,
    status: 504,
    error: "Snapchat async report was not ready after 120 seconds.",
    rows: []
  };
}

// Runs `mapper` over `items` with at most `limit` in flight at once —
// used to fetch per-entity stats for potentially hundreds of campaigns
// without hitting Snapchat's rate limits or opening hundreds of
// concurrent connections.
export async function mapWithConcurrency(items, limit, mapper) {
  const results = [];
  let index = 0;

  async function worker() {
    while (index < items.length) {
      const currentIndex = index;
      index += 1;
      results[currentIndex] = await mapper(items[currentIndex], currentIndex);
    }
  }

  const workers = Array.from(
    { length: Math.min(limit, items.length) },
    () => worker()
  );

  await Promise.all(workers);

  return results;
}

// Fetches every campaign's stats individually and sums them into a single
// account-level total. Metrics that are ratios (ctr, roas, cpm, ...) are
// recomputed from the summed raw numbers rather than averaged, since
// averaging per-campaign ratios would be wrong.
//
// Returns { ok: true, metrics } on success, or { ok: false, status, error }
// on failure — callers that only care about the metrics can use
// fetchAccountSummaryMetrics() below instead.
export async function fetchAccountSummary({accountId,token,startTime,endTime,swipeWindow,viewWindow}) {
  const entitiesResult = await fetchEntities({ accountId, level: "campaign", token });

  if (!entitiesResult.ok) {
    return { ok: false, status: null, error: entitiesResult.error };
  }

  const statsResults = await mapWithConcurrency(
    entitiesResult.entities,
    6,
    (entity) => fetchEntityStats({
      level: "campaign", entityId: entity.id, token, startTime, endTime, swipeWindow, viewWindow
    })
  );

  const summedStats = statsResults.reduce((acc, result) => {
    if (!result.ok) return acc;
    for (const key of Object.keys(result.stats || {})) {
      acc[key] = (Number(acc[key]) || 0) + (Number(result.stats[key]) || 0);
    }
    return acc;
  }, {});

  return { ok: true, metrics: buildMetrics(summedStats) };
}

// Convenience wrapper for callers that only want the metrics (or null on
// failure) and don't need the error detail — preserves the old behavior.
export async function fetchAccountSummaryMetrics(args) {
  const result = await fetchAccountSummary(args);
  return result.ok ? result.metrics : null;
}

// Scheduling timestamps, used to skip entities that cannot have delivered in
// a reporting range. Missing values stay null.
function entityTimes(raw) {
  return {
    start_time: raw?.start_time || null,
    end_time: raw?.end_time || null,
    updated_at: raw?.updated_at || null
  };
}
// Children of one campaign (its ad squads) or one ad squad (its ads). Much
// cheaper than listing every ad squad / ad on a large account when only a
// few parents spent in the range.
export async function fetchChildEntities({ parentLevel, parentId, token }) {
  const isCampaign = parentLevel === "campaign";
  const path = isCampaign ? "adsquads" : "ads";
  let nextUrl = `${BASE}/${isCampaign ? "campaigns" : "adsquads"}/${encodeURIComponent(parentId)}/${path}?limit=1000&read_deleted_entities=true`;
  let raw = [];
  let pages = 0;
  // truncated: a later page failed or the page cap was hit, so some children
  // are missing and the result must not count as complete.
  let truncated = false;
  while (nextUrl && pages < 5) {
    const r = await snapFetch(nextUrl, token);
    if (!r.ok) {
      if (pages === 0) return { ok: false, error: r.data || r.raw, entities: [] };
      truncated = true;
      break;
    }
    raw = raw.concat(r.data?.[path] || []);
    nextUrl = r.data?.paging?.next_link || null;
    pages++;
  }
  if (nextUrl) truncated = true;
  const entities = raw.map((item) => {
    const e = isCampaign ? item.adsquad || item : item.ad || item;
    return {
      id: e.id,
      name: e.name || "Unnamed",
      status: normStatus(e),
      ...(isCampaign ? { campaign_id: e.campaign_id || parentId, settings: entitySettings(e) } : { adsquad_id: e.ad_squad_id || e.adsquad_id || parentId }),
      ...entityTimes(e)
    };
  });
  return { ok: true, entities, truncated };
}

// The ad account a campaign belongs to, or the campaign an ad squad belongs
// to. Used to check that a caller-supplied scope ID is inside the account.
export async function fetchEntityOwner({ level, entityId, token }) {
  const isCampaign = level === "campaign";
  const path = isCampaign ? "campaigns" : "adsquads";
  const r = await snapFetch(`${BASE}/${path}/${encodeURIComponent(entityId)}`, token);
  if (!r.ok) return { ok: false, error: r.data || r.raw };
  const item = r.data?.[path]?.[0]?.[isCampaign ? "campaign" : "adsquad"] || {};
  return {
    ok: true,
    id: item.id || null,
    name: item.name || null,
    status: normStatus(item),
    settings: entitySettings(item),
    owner_id: isCampaign ? item.ad_account_id || null : item.campaign_id || null
  };
}
export function normStatus(raw) {
  const s=String(raw?.status||raw?.effective_status||"").toUpperCase();
  if (["ACTIVE","RUNNING","DELIVERING","LIVE"].includes(s)) return "ACTIVE";
  if (["PAUSED","INACTIVE"].includes(s)) return "PAUSED";
  if (["PENDING","UNDER_REVIEW","IN_REVIEW"].includes(s)) return "PENDING";
  if (["DELETED","ARCHIVED"].includes(s)) return s;
  return s||"UNKNOWN";
}

export async function fetchEntities({accountId,level,token}) {
  const pathMap={campaign:"campaigns",adsquad:"adsquads",ad:"ads"};
  const path=pathMap[level]||"campaigns";
  let allRaw=[],nextUrl=`${BASE}/adaccounts/${accountId}/${path}?limit=1000&read_deleted_entities=true`,pages=0;
  while (nextUrl && pages<15) {
    const r=await snapFetch(nextUrl,token);
    if (!r.ok) {
      if (pages===0) return {ok:false,error:r.data||r.raw,entities:[]};
      break;
    }
    allRaw=allRaw.concat(r.data?.[path]||[]);
    nextUrl=r.data?.paging?.next_link||null;
    pages++;
  }
  let entities=[];
  if (level==="campaign") {
    entities=allRaw.map(i=>{const c=i.campaign||i; return {id:c.id,name:c.name||"Unnamed",status:normStatus(c),settings:entitySettings(c),...entityTimes(c)};});
  } else if (level==="adsquad") {
    entities=allRaw.map(i=>{const a=i.adsquad||i; return {id:a.id,name:a.name||"Unnamed",campaign_id:a.campaign_id||"",status:normStatus(a),settings:entitySettings(a),...entityTimes(a)};});
  } else if (level==="ad") {
    entities=allRaw.map(i=>{const a=i.ad||i; return {id:a.id,name:a.name||"Unnamed",adsquad_id:a.ad_squad_id||a.adsquad_id||"",status:normStatus(a),...entityTimes(a)};});
  }
  return {ok:true,entities,pages_fetched:pages,truncated:Boolean(nextUrl)};
}

export const VALID_SWIPE=["1_DAY","7_DAY","28_DAY"];
export const VALID_VIEW =["1_HOUR","3_HOUR","6_HOUR","1_DAY","7_DAY","28_DAY"];

// Change log ("Audit Logs") of one campaign, ad squad or ad, newest first.
// Stops paging once an entry is older than `since`, or after maxPages.
export async function fetchEntityChangeLogs({ level, entityId, token, since = null, maxPages = 6 }) {
  const pathMap = { campaign: "campaigns", adsquad: "adsquads", ad: "ads" };
  const path = pathMap[level];
  if (!path) return { ok: false, error: `Unsupported level ${level}`, entries: [] };
  const sinceMs = since ? Date.parse(since) : null;
  let nextUrl = `${BASE}/${path}/${encodeURIComponent(entityId)}/external_changelogs?limit=50`;
  let entries = [];
  let pages = 0;
  let truncated = false;
  while (nextUrl && pages < maxPages) {
    const r = await snapFetch(nextUrl, token);
    if (!r.ok) {
      if (pages === 0) return { ok: false, status: r.status, error: r.data || r.raw, entries: [] };
      truncated = true;
      break;
    }
    const page = (r.data?.changelogs || []).map((item) => item?.changelog || item).filter(Boolean);
    entries = entries.concat(page);
    pages++;
    nextUrl = r.data?.paging?.next_link || null;
    if (sinceMs !== null && page.some((e) => Date.parse(e.event_at || e.created_at) < sinceMs)) {
      nextUrl = null;
    }
  }
  if (nextUrl) truncated = true;
  return { ok: true, entries, truncated };
}
