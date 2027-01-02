"use client";

import PlatformLogo from "../../components/PlatformLogo";
import { useCallback, useEffect, useMemo, useState, useRef } from "react";
import {
  LayoutDashboard,
  CalendarDays,
  SlidersHorizontal,
  RefreshCw,
  Download,
  TrendingUp,
  Megaphone,
  Leaf,
  Layers,
  BadgeDollarSign,
  Percent,
  Eye,
  ShoppingCart,
  ArrowUpRight,
  ArrowDownRight,
  Minus,
  CircleDot,
  Facebook,
  Ghost,
  Store,
  Sigma,
} from "lucide-react";
import { apiGet, apiPost } from "../../lib/api";
import { getSetting, saveSetting } from "../../lib/storage";
import { formatSAR as rawFormatSAR, formatNumber as rawFormatNumber, formatROAS as rawFormatROAS } from "../../lib/currency";
import { createRequestGate } from "../../lib/performanceAvailability.mjs";
const availableMetric = value => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value));
const formatSAR = value => availableMetric(value) ? rawFormatSAR(value) : "—";
const formatNumber = value => availableMetric(value) ? rawFormatNumber(value) : "—";
const formatROAS = value => availableMetric(value) ? rawFormatROAS(value) : "—";

/* ─── Constants ─────────────────────────────────────────────────────────── */

const DATE_OPTIONS = [
  { value: "today",      label: "اليوم" },
  { value: "yesterday",  label: "أمس" },
  { value: "last_7d",    label: "آخر 7 أيام" },
  { value: "last_30d",   label: "آخر 30 يوم" },
  { value: "this_month", label: "هذا الشهر" },
  { value: "last_90d",   label: "آخر 90 يوم" },
  { value: "maximum",    label: "آخر 12 شهر" },
];

const TABS = [
  { key: "all",     label: "الكل" },
  { key: "ads",     label: "الإعلانات" },
  

];

const riyadhToday = () => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh" }).format(new Date());

const HOURLY_METRICS = [
  { key: "sales",    label: "المبيعات",  formatter: formatSAR },
  { key: "orders",   label: "الطلبات",   formatter: formatNumber },
  { key: "sessions", label: "الجلسات",   formatter: formatNumber },
];

/* ─── Account helpers ───────────────────────────────────────────────────── */

function getAccountId(account) {
  return (
    account?.id ||
    account?.account_id ||
    account?.ad_account_id ||
    account?.snapchat_account_id ||
    account?.adaccount_id ||
    ""
  );
}

function getAccountName(account) {
  return (
    account?.name ||
    account?.account_name ||
    account?.business_name ||
    account?.organization_name ||
    "Account"
  );
}

function normalizeAccounts(response) {
  const raw =
    response?.data || response?.accounts || response?.adaccounts || [];
  if (!Array.isArray(raw)) return [];
  const accounts = raw
    .map((item) => item?.account || item?.adaccount || item)
    .filter((item) => getAccountId(item));
  return Array.from(
    new Map(accounts.map((a) => [getAccountId(a), a])).values()
  );
}

/* ─── Formatting helpers ────────────────────────────────────────────────── */

function roasColor(value) {
  if (!availableMetric(value)) return "var(--muted)";
  const roas = Number(value || 0);
  if (roas >= 5) return "var(--accent)";
  if (roas >= 2) return "#f7b84b";
  return "#ff5c8a";
}

function changePercent(currentValue, previousValue) {
  if (!availableMetric(currentValue) || !availableMetric(previousValue)) return null;
  const current  = Number(currentValue  || 0);
  const previous = Number(previousValue || 0);
  if (!Number.isFinite(current) || !Number.isFinite(previous)) return null;
  if (previous === 0) return current === 0 ? 0 : null;
  return ((current - previous) / Math.abs(previous)) * 100;
}

function formatUpdateTime(value) {
  if (!value) return "غير متاح";
  return new Intl.DateTimeFormat("ar-SA", {
    timeZone: "Asia/Riyadh",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(value));
}

// Snapchat's conversions arrive after the rest of the page, or show the last saved answer first.
function metricsNote(row, snapchatFailed) {
  if (row.metrics_status === "stale") return `أرقام ${formatUpdateTime(row.metrics_as_of)} — ${snapchatFailed ? "تعذر التحديث" : "جاري التحديث…"}`;
  if (row.metrics_status === "pending") return snapchatFailed ? "تعذر جلب التحويلات؛ اضغط تحديث" : "جاري جلب التحويلات من Snapchat…";
  return row.metrics_error || "تعذر جلب مؤشرات التحويل";
}

/* ─── Small components ──────────────────────────────────────────────────── */

function ChangeBadge({ current, previous }) {
  const change = changePercent(current, previous);
  if (change === null) {
    return <span className="perf-change neutral">لا تتوفر مقارنة</span>;
  }
  const direction = change > 0 ? "up" : change < 0 ? "down" : "neutral";
  const Icon =
    change > 0 ? ArrowUpRight : change < 0 ? ArrowDownRight : Minus;
  return (
    <span className={`perf-change ${direction}`}>
      <Icon size={12} />
      {Math.abs(change).toFixed(1)}%
    </span>
  );
}

function ComparisonMetric({
  label,
  current,
  previous,
  formatter = formatNumber,
  unavailable = false,
}) {
  return (
    <article className="perf-compare-metric">
      <span className="perf-compare-label">{label}</span>
      <div className="perf-compare-result">
        <strong>{unavailable ? "—" : formatter(current)}</strong>
        {unavailable ? (
          <span className="perf-change neutral">GA4 غير متاح</span>
        ) : (
          <ChangeBadge current={current} previous={previous} />
        )}
      </div>
      <small>مقارنة بأمس</small>
    </article>
  );
}

function SourceIcon({ source }) {
  const name = String(source || "").toLowerCase();
  if (name.includes("meta"))     return <span className="perf-source-icon meta"><PlatformLogo platform="meta" size={18}/></span>;
  if (name.includes("snapchat")) return <span className="perf-source-icon snapchat"><PlatformLogo platform="snapchat" size={18}/></span>;
  if (name.includes("salla"))    return <span className="perf-source-icon salla"><PlatformLogo platform="salla" size={18}/></span>;
  if (name.includes("tiktok")) return <PlatformLogo platform="tiktok" size={18}/>;
  if (name.includes("google ads")) return <PlatformLogo platform="google-ads" size={18}/>;
  if (name.includes("ga4") || name.includes("google analytics")) return <PlatformLogo platform="ga4" size={18}/>;
  if (name.includes("shopify")) return <PlatformLogo platform="shopify" size={18}/>;
  if (name.includes("total"))    return <span className="perf-source-icon total"><Sigma size={14} /></span>;
  return <span className="perf-source-icon default"><Layers size={14} /></span>;
}

/* ─── KPI skeleton ──────────────────────────────────────────────────────── */

function KPISkeleton() {
  return (
    <div className="perf-kpi-grid">
      {Array.from({ length: 6 }).map((_, i) => (
        <div key={i} className="perf-kpi-card">
          <div className="skeleton" style={{ height: 14, width: "55%", marginBottom: 10 }} />
          <div className="skeleton" style={{ height: 28, width: "70%", marginBottom: 8 }} />
          <div className="skeleton" style={{ height: 12, width: "40%" }} />
        </div>
      ))}
    </div>
  );
}

/* ─── Hourly chart ──────────────────────────────────────────────────────── */

// Unknown hours are null: the line breaks there instead of dropping to zero.
function hourSegments(values) {
  const segments = [];
  values.forEach((value, hour) => {
    if (value === null) return;
    if (hour && values[hour - 1] !== null) segments.at(-1).push([hour, value]);
    else segments.push([[hour, value]]);
  });
  // A lone hour needs two points to be drawn as a dot.
  return segments.map((s) => (s.length === 1 ? [s[0], s[0]] : s));
}

function HourlyChart({ rows, metric, dayLabel, previousLabel }) {
  const width   = 960;
  const height  = 260;
  const padding = { top: 22, right: 28, bottom: 38, left: 42 };

  const selected = HOURLY_METRICS.find((m) => m.key === metric) || HOURLY_METRICS[0];
  const todayValues     = rows.map((r) => r[`today_${metric}`] ?? null);
  const yesterdayValues = rows.map((r) => r[`yesterday_${metric}`] ?? null);
  const max = Math.max(...todayValues, ...yesterdayValues, 1);

  const x = (hour)  => padding.left + (hour / 23) * (width - padding.left - padding.right);
  const y = (value) => padding.top  + (1 - value / max) * (height - padding.top - padding.bottom);
  const lines = (values, className) => hourSegments(values).map((segment) => (
    <polyline
      key={`${className}-${segment[0][0]}`}
      points={segment.map(([h, v]) => `${x(h).toFixed(1)},${y(v).toFixed(1)}`).join(" ")}
      className={`perf-chart-line ${className}`}
    />
  ));
  const missing = [...todayValues, ...yesterdayValues].includes(null);

  return (
    <div className="perf-hourly-chart-wrap">
      <svg
        className="perf-hourly-chart"
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label={`مقارنة ${selected.label} بالساعة بين ${dayLabel} و${previousLabel}`}
      >
        {[0, 0.25, 0.5, 0.75, 1].map((ratio) => {
          const gridY = padding.top + ratio * (height - padding.top - padding.bottom);
          return (
            <line
              key={ratio}
              x1={padding.left}
              x2={width - padding.right}
              y1={gridY}
              y2={gridY}
              className="perf-chart-grid"
            />
          );
        })}

        {lines(yesterdayValues, "yesterday")}
        {lines(todayValues, "today")}

        {[0, 4, 8, 12, 16, 20, 23].map((hour) => (
          <text key={hour} x={x(hour)} y={height - 12} className="perf-chart-label">
            {String(hour).padStart(2, "0")}:00
          </text>
        ))}
      </svg>

      <div className="perf-chart-legend">
        <span><i className="today" />{dayLabel}</span>
        <span><i className="yesterday" />{previousLabel}</span>
        {missing && <span>الجزء المقطوع = ساعات بلا بيانات</span>}
        <strong>أعلى قيمة: {selected.formatter(max)}</strong>
      </div>
    </div>
  );
}

/* ─── Sparkline signal ──────────────────────────────────────────────────── */

function MetricSignal({ values, color = "#6366f1" }) {
  const points = useMemo(() => {
    const numeric = values.map(Number).filter(Number.isFinite);
    if (!numeric.length) return "4,32 116,32";
    const max = Math.max(...numeric, 1);
    const expanded = numeric.length === 1 ? [numeric[0], numeric[0]] : numeric;
    return expanded
      .map((v, i) => {
        const px = 4 + (i / Math.max(expanded.length - 1, 1)) * 112;
        const py = 48 - (v / max) * 38;
        return `${px.toFixed(1)},${py.toFixed(1)}`;
      })
      .join(" ");
  }, [values]);

  const gradId = `signal-${color.replace("#", "")}`;

  return (
    <svg
      className="perf-signal"
      viewBox="0 0 120 54"
      role="img"
      aria-label="توزيع القيمة بين مصادر البيانات"
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%"   stopColor={color} stopOpacity="0.25" />
          <stop offset="100%" stopColor={color} stopOpacity="0" />
        </linearGradient>
      </defs>
      <polyline
        points={points}
        fill="none"
        stroke={color}
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/* ─── KPI card ──────────────────────────────────────────────────────────── */

function KPICard({ label, value, values, color, hint, Icon, platform }) {
  return (
    <article className={`perf-kpi-card${platform ? ` ${platform}` : ""}`}>
      <div className="perf-kpi-top">
        <span className="perf-kpi-icon" style={{ color }}>
          <Icon size={16} />
        </span>
        <span className="perf-kpi-label">{label}</span>
      </div>
      <strong className="perf-kpi-value">{value}</strong>
      <div className="perf-kpi-bottom">
        <small className="perf-kpi-hint">{hint}</small>
        <MetricSignal values={values} color={color} />
      </div>
    </article>
  );
}

/* ─── CSV download ──────────────────────────────────────────────────────── */

function downloadCsv(rows) {
  const headers = [
    "Source", "Spend SAR", "Clicks", "Purchases",
    "Cost per purchase SAR", "Sales SAR", "ROAS",
  ];
  const lines = rows.map((row) =>
    [
      row.source, row.spend, row.clicks, row.purchases,
      row.cost_per_purchase, row.sales, row.roas,
    ]
      .map((v) => `"${String(v ?? "").replaceAll('"', '""')}"`)
      .join(",")
  );
  const blob = new Blob(
    ["﻿", headers.join(","), "\n", lines.join("\n")],
    { type: "text/csv;charset=utf-8" }
  );
  const url    = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href     = url;
  anchor.download = `metricsflo-performance-${new Date().toISOString().slice(0, 10)}.csv`;
  anchor.click();
  URL.revokeObjectURL(url);
}

/* ─── Main page ─────────────────────────────────────────────────────────── */

export default function PerformanceOverviewPage() {
  /* State */
  const [datePreset,        setDatePreset]        = useState("last_30d");
  const [metaAccounts,      setMetaAccounts]      = useState([]);
  const [snapchatAccounts,  setSnapchatAccounts]  = useState([]);
  const [metaAccountId,     setMetaAccountId]     = useState("");
  const [snapchatAccountId, setSnapchatAccountId] = useState("");
  const [tiktokAccounts, setTiktokAccounts] = useState([]);
  const [googleAccounts, setGoogleAccounts] = useState([]);
  const [tiktokAccountId, setTiktokAccountId] = useState("");
  const [googleAccountId, setGoogleAccountId] = useState("");
  const [googleManagerId, setGoogleManagerId] = useState("");
  const [data,              setData]              = useState(null);
  const [activeTab,         setActiveTab]         = useState("all");
  const [showFilters,       setShowFilters]       = useState(true);
  const [loadingAccounts,   setLoadingAccounts]   = useState(true);
  // The saved accounts are enough to start; the account lists load alongside.
  const [ready,             setReady]             = useState(false);
  const [snapchatFailed,    setSnapchatFailed]    = useState(false);
  const [loadingData,       setLoadingData]       = useState(false);
  const [error,             setError]             = useState("");
  const [accountsError,     setAccountsError]     = useState("");
  const [comparison,        setComparison]        = useState(null);
  const [comparisonLoading, setComparisonLoading] = useState(true);
  const [liveUsers,         setLiveUsers]         = useState(null);
  const [hourlyData,        setHourlyData]        = useState(null);
  const [hourlyMetric,      setHourlyMetric]      = useState("sales");
  // Empty = today.
  const [hourlyDate,        setHourlyDate]        = useState("");
  const [hourlyLoading,     setHourlyLoading]     = useState(true);

  const dataGate = useRef(createRequestGate());
  const comparisonGate = useRef(createRequestGate());
  const hourlyGate = useRef(createRequestGate());
  const snapchatRun = useRef("");
  const latestLoadData = useRef(null);
  const shownData = useRef(null);
  /* Data loaders */
  const loadAccounts = useCallback(async () => {
    setLoadingAccounts(true);
    setAccountsError("");
    try {
      const [metaRes, snapRes, tiktokRes, googleRes] = await Promise.allSettled([
        apiGet("/api/meta/accounts"),
        apiGet("/api/snapchat/accounts"),
        apiGet("/api/tiktok/accounts", { timeoutMs: 25000 }),
        apiGet("/api/google-ads/reporting-accounts", { timeoutMs: 45000 }),
      ]);
      const nextMeta     = metaRes.status === "fulfilled" ? normalizeAccounts(metaRes.value)  : [];
      const nextSnapchat = snapRes.status === "fulfilled" ? normalizeAccounts(snapRes.value)  : [];
      const nextTiktok = tiktokRes.status === "fulfilled" ? normalizeAccounts(tiktokRes.value) : [];
      const nextGoogle = googleRes.status === "fulfilled" ? normalizeAccounts(googleRes.value).filter(account => !account.manager) : [];
      setTiktokAccounts(nextTiktok); setGoogleAccounts(nextGoogle);
      const savedTiktok = getSetting("primary_tiktok_account", "");
      const savedGoogle = getSetting("primary_google_ads_account", "");
      const tt = nextTiktok.find(account => getAccountId(account) === savedTiktok);
      const gg = nextGoogle.find(account => getAccountId(account) === savedGoogle);
      // A list that failed to load says nothing about the saved account.
      if (tiktokRes.status === "fulfilled") setTiktokAccountId(tt ? getAccountId(tt) : "");
      if (googleRes.status === "fulfilled") {
        setGoogleAccountId(gg ? getAccountId(gg) : "");
        setGoogleManagerId(gg?.manager_id || "");
        saveSetting("primary_google_ads_manager", gg?.manager_id || "");
      }
      const errors       = [];
      if (tiktokRes.status === "rejected") errors.push("TikTok: تعذر جلب الحسابات");
      if (googleRes.status === "rejected") errors.push("Google Ads: راجع اتصال API ومستوى الوصول");
      if (googleRes.status === "fulfilled" && googleRes.value.incomplete) errors.push("Google Ads: اكتشاف بعض الحسابات غير مكتمل");
      if (metaRes.status === "rejected") errors.push(`Meta: ${metaRes.reason?.message || "تعذر التحميل"}`);
      if (snapRes.status === "rejected") errors.push(`Snapchat: ${snapRes.reason?.message || "تعذر التحميل"}`);

      setMetaAccounts(nextMeta);
      setSnapchatAccounts(nextSnapchat);
      setAccountsError(errors.join(" • "));

      const meta    = nextMeta.find((a) => getAccountId(a) === getSetting("primary_meta_account", ""))    || nextMeta[0];
      const snap    = nextSnapchat.find((a) => getAccountId(a) === getSetting("primary_snapchat_account", "")) || nextSnapchat[0];
      const metaId  = meta ? getAccountId(meta) : "";
      const snapId  = snap ? getAccountId(snap) : "";

      if (metaRes.status === "fulfilled") setMetaAccountId(metaId);
      if (snapRes.status === "fulfilled") setSnapchatAccountId(snapId);
      if (metaId) saveSetting("primary_meta_account",     metaId);
      if (snapId) saveSetting("primary_snapchat_account", snapId);
    } catch (err) {
      setAccountsError(err.message || "تعذر تحميل الحسابات");
    } finally {
      setLoadingAccounts(false);
      setReady(true);
    }
  }, []);

  // silent: replace the numbers in place, without the loading state.
  const loadData = useCallback(async ({ silent = false } = {}) => {
    const requestId = dataGate.current.begin();
    if (!silent) {
      setData(null);
      setLoadingData(true);
      setError("");
    }
    try {
      const params = new URLSearchParams({ date_preset: datePreset, salla_currency: "SAR" });
      if (metaAccountId)     params.set("meta_account_id",     metaAccountId);
      if (snapchatAccountId) params.set("snapchat_account_id", snapchatAccountId);
      if (tiktokAccountId) params.set("tiktok_account_id", tiktokAccountId);
      if (googleAccountId) params.set("google_ads_account_id", googleAccountId);
      if (googleManagerId) params.set("google_manager_id", googleManagerId);
      const result = await apiGet(`/api/performance/overview?${params}`);
      if (!dataGate.current.accepts(requestId)) return;
      // A background reload never replaces numbers on screen with a failed Snapchat row.
      if (silent && shownData.current && result.spend_sources?.find((row) => row.key === "snapchat")?.data_status === "unavailable") setSnapchatFailed(true);
      else setData(result);
    } catch (err) {
      if (!dataGate.current.accepts(requestId)) return;
      if (silent && shownData.current) setSnapchatFailed(true);
      else setError(err.message || "تعذر تحميل نظرة الأداء");
    } finally {
      if (dataGate.current.accepts(requestId)) setLoadingData(false);
    }
  }, [datePreset, metaAccountId, snapchatAccountId, tiktokAccountId, googleAccountId, googleManagerId]);

  const loadDailyComparison = useCallback(async () => {
    const requestId = comparisonGate.current.begin();
    setComparison(null);
    setComparisonLoading(true);
    const results = await Promise.allSettled([
      apiGet("/api/salla/summary?date_preset=today"),
      apiGet("/api/salla/summary?date_preset=yesterday"),
      apiGet("/api/ga/overview?range=today"),
      apiGet("/api/ga/overview?range=yesterday"),
    ]);
    if (!comparisonGate.current.accepts(requestId)) return;
    const val = (i) => (results[i].status === "fulfilled" ? results[i].value : null);
    const store = (i) => (val(i)?.complete ? { total_sales: val(i).total_sales, total_purchases: val(i).total_orders } : null);
    setComparison({
      today:       store(0),
      yesterday:   store(1),
      gaToday:     val(2)?.metrics  || null,
      gaYesterday: val(3)?.metrics  || null,
    });
    setComparisonLoading(false);
  }, []);

  const loadRealtime = useCallback(async () => {
    try {
      const res         = await apiGet("/api/ga/realtime");
      const activeUsers = res?.realtime?.rows?.[0]?.metricValues?.[0]?.value;
      setLiveUsers(availableMetric(activeUsers) ? Number(activeUsers) : null);
    } catch {
      setLiveUsers(null);
    }
  }, []);

  const loadHourlyData = useCallback(async () => {
    const requestId = hourlyGate.current.begin();
    const isCurrent = () => hourlyGate.current.accepts(requestId);
    setHourlyLoading(true);
    try {
      const data = await apiGet("/api/performance/hourly" + (hourlyDate ? `?date=${hourlyDate}` : ""));
      if (isCurrent()) setHourlyData(data);
    } catch {
      if (isCurrent()) setHourlyData(null);
    } finally {
      if (isCurrent()) setHourlyLoading(false);
    }
  }, [hourlyDate]);

  const refreshPage = useCallback(() => {
    snapchatRun.current = "";
    loadData();
    loadDailyComparison();
    loadRealtime();
    loadHourlyData();
  }, [loadData, loadDailyComparison, loadRealtime, loadHourlyData]);

  /* Effects */
  useEffect(() => {
    const meta = getSetting("primary_meta_account", ""), snap = getSetting("primary_snapchat_account", "");
    if (meta || snap) {
      setMetaAccountId(meta);
      setSnapchatAccountId(snap);
      setTiktokAccountId(getSetting("primary_tiktok_account", ""));
      setGoogleAccountId(getSetting("primary_google_ads_account", ""));
      setGoogleManagerId(getSetting("primary_google_ads_manager", ""));
      setReady(true);
    }
    loadAccounts();
  }, [loadAccounts]);
  useEffect(() => { if (ready) loadData(); return () => dataGate.current.invalidate(); }, [ready, loadData]);
  useEffect(() => { loadDailyComparison(); return () => comparisonGate.current.invalidate(); }, [loadDailyComparison]);
  useEffect(() => { latestLoadData.current = loadData; }, [loadData]);
  useEffect(() => { shownData.current = data; }, [data]);
  // The page never waits for Snapchat's conversions: it shows the saved ones, asks for
  // new ones once per load, then replaces the numbers in place.
  const snapchatStatus = data?.spend_sources?.find((row) => row.key === "snapchat")?.metrics_status;
  useEffect(() => {
    if (loadingData || !snapchatAccountId || !["stale", "pending"].includes(snapchatStatus)) return;
    const run = `${snapchatAccountId}:${datePreset}`;
    if (snapchatRun.current === run) return;
    snapchatRun.current = run;
    setSnapchatFailed(false);
    apiPost("/api/snapchat/totals", { account_id: snapchatAccountId, date_preset: datePreset }, { timeoutMs: 120000 })
      .then(() => { if (snapchatRun.current === run) latestLoadData.current({ silent: true }); })
      .catch(() => { if (snapchatRun.current === run) setSnapchatFailed(true); });
  }, [snapchatStatus, loadingData, snapchatAccountId, datePreset]);
  useEffect(() => {
    loadRealtime();
    const id = window.setInterval(loadRealtime, 30_000);
    return () => window.clearInterval(id);
  }, [loadRealtime]);
  useEffect(() => { loadHourlyData(); }, [loadHourlyData]);

  /* Derived data */
  const summary    = data?.summary  || {};
  const sources    = data?.sources  || [];
  const sourceRows = useMemo(() => sources.filter((r) => r.source !== "Total"), [sources]);

  const filteredSources = useMemo(() => {
    if (activeTab === "all") return sources;
    const filtered = sourceRows.filter((r) => r.type === activeTab);
    const total    = sources.find((r) => r.source === "Total");
    return total && filtered.length ? [...filtered, total] : filtered;
  }, [activeTab, sourceRows, sources]);

  const metricValues = useMemo(() => ({
    total:   sourceRows.map((r) => r.sales),
    ads:     sourceRows.filter((r) => r.type === "ads").map((r) => r.sales),
    organic: sourceRows.filter((r) => r.type === "organic").map((r) => r.sales),
    other:   sourceRows.filter((r) => r.type === "other").map((r) => r.sales),
    spend:   sourceRows.filter((r) => r.type === "ads").map((r) => r.spend),
    roas:    sourceRows.filter((r) => r.type === "ads").map((r) => r.roas),
  }), [sourceRows]);

  const dateLabel = DATE_OPTIONS.find((o) => o.value === datePreset)?.label || "الفترة المحددة";

  /* ─── Render ─────────────────────────────────────────────────────────── */
  return (
    <main className="perf-page">

      {/* Toolbar */}
      <section className="perf-toolbar" aria-label="أدوات نظرة الأداء">

        <div className="perf-title">
          <LayoutDashboard size={20} className="perf-title-icon" />
          <h1>نظرة الأداء</h1>
        </div>

        <label className="perf-date-control">
          <CalendarDays size={15} />
          <select
            value={datePreset}
            onChange={(e) => setDatePreset(e.target.value)}
            disabled={loadingData}
          >
            {DATE_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>{o.label}</option>
            ))}
          </select>
        </label>

        <div className="perf-attribution">
          <TrendingUp size={14} />
          <span>Attribution المنصة</span>
        </div>

        <div className="perf-toolbar-actions">
          <button
            type="button"
            className={`perf-tool-btn${showFilters ? " active" : ""}`}
            onClick={() => setShowFilters((v) => !v)}
            title="الحسابات والفلاتر"
          >
            <SlidersHorizontal size={15} />
          </button>

          <button
            type="button"
            className="perf-tool-btn"
            onClick={refreshPage}
            disabled={loadingData || loadingAccounts}
            title="تحديث البيانات"
          >
            <RefreshCw size={15} className={loadingData ? "perf-spin" : ""} />
          </button>

          <span className="perf-live-dot" title="بيانات متصلة">
            <CircleDot size={14} />
          </span>
        </div>
      </section>

      {/* Account filters */}
      {showFilters && (
        <section className="perf-account-filters">
          <label>
            <span>حساب Meta</span>
            <select
              value={metaAccountId}
              onChange={(e) => {
                setMetaAccountId(e.target.value);
                saveSetting("primary_meta_account", e.target.value);
              }}
              disabled={loadingAccounts}
            >
              <option value="">لا يوجد حساب Meta</option>
              {metaAccounts.map((a) => (
                <option key={getAccountId(a)} value={getAccountId(a)}>
                  {getAccountName(a)} — {a.currency || a.account_currency || "USD"}
                </option>
              ))}
            </select>
          </label>

          <label>
            <span>حساب Snapchat</span>
            <select
              value={snapchatAccountId}
              onChange={(e) => {
                setSnapchatAccountId(e.target.value);
                saveSetting("primary_snapchat_account", e.target.value);
              }}
              disabled={loadingAccounts}
            >
              <option value="">لا يوجد حساب Snapchat</option>
              {snapchatAccounts.map((a) => (
                <option key={getAccountId(a)} value={getAccountId(a)}>
                  {getAccountName(a)} — {a.currency || a.account_currency || "USD"}
                </option>
              ))}
            </select>
          </label>

          <label><span>حساب TikTok</span>
            <select value={tiktokAccountId} disabled={loadingAccounts} onChange={event => { setTiktokAccountId(event.target.value); saveSetting("primary_tiktok_account", event.target.value); }}>
              <option value="">اختر حساب TikTok</option>
              {tiktokAccounts.map(account => <option key={getAccountId(account)} value={getAccountId(account)}>{getAccountName(account)} — {account.currency || "عملة غير معروفة"}</option>)}
            </select>
          </label>
          <label><span>حساب Google Ads</span>
            <select value={googleAccountId} disabled={loadingAccounts} onChange={event => {
              setGoogleAccountId(event.target.value); saveSetting("primary_google_ads_account", event.target.value);
              const managerId = googleAccounts.find(account => getAccountId(account) === event.target.value)?.manager_id || "";
              setGoogleManagerId(managerId); saveSetting("primary_google_ads_manager", managerId);
            }}>
              <option value="">اختر حساب Google Ads</option>
              {googleAccounts.map(account => <option key={getAccountId(account)} value={getAccountId(account)}>{getAccountName(account)} — {account.currency || "تحقق من الوصول"}</option>)}
            </select>
          </label>

          <button
            type="button"
            onClick={loadAccounts}
            disabled={loadingAccounts}
          >
            {loadingAccounts ? "جاري تحميل الحسابات…" : "تحديث الحسابات"}
          </button>
        </section>
      )}

      {/* Error banners */}
      {accountsError && (
        <div className="dash-message error">⚠ {accountsError}</div>
      )}
      {error && (
        <div className="dash-message error">⚠ {error}</div>
      )}
      {data?.note && (
        <div className="dash-message warning">⚠ {data.note}</div>
      )}

      {/* Today vs Yesterday comparison strip */}
      <section className="perf-comparison-strip" aria-label="مقارنة اليوم بأمس">
        <header className="perf-comparison-heading">
          <span>كل القنوات</span>
          <strong>اليوم</strong>
          <small>مقارنة مباشرة بأمس</small>
        </header>

        {comparisonLoading ? (
          <div className="perf-compare-skeleton">
            {Array.from({ length: 4 }).map((_, i) => (
              <div key={i} className="perf-compare-metric">
                <div className="skeleton" style={{ height: 12, width: "60%", marginBottom: 8 }} />
                <div className="skeleton" style={{ height: 22, width: "75%", marginBottom: 6 }} />
                <div className="skeleton" style={{ height: 10, width: "40%" }} />
              </div>
            ))}
          </div>
        ) : (
          <>
            <ComparisonMetric
              label="الجلسات"
              current={comparison?.gaToday?.sessions}
              previous={comparison?.gaYesterday?.sessions}
              unavailable={!comparison?.gaToday}
            />
            <ComparisonMetric
              label="مبيعات المتجر"
              current={comparison?.today?.total_sales}
              previous={comparison?.yesterday?.total_sales}
              formatter={formatSAR}
              unavailable={!comparison?.today}
            />
            <ComparisonMetric
              label="متوسط قيمة الطلب"
              current={
                Number(comparison?.today?.total_purchases)
                  ? (availableMetric(comparison?.today?.total_sales) ? Number(comparison.today.total_sales) : NaN) /
                    Number(comparison.today.total_purchases)
                  : 0
              }
              previous={
                Number(comparison?.yesterday?.total_purchases)
                  ? (availableMetric(comparison?.yesterday?.total_sales) ? Number(comparison.yesterday.total_sales) : NaN) /
                    Number(comparison.yesterday.total_purchases)
                  : 0
              }
              formatter={formatSAR}
              unavailable={!comparison?.today}
            />
            <ComparisonMetric
              label="معدل التحويل"
              current={comparison?.gaToday?.conversionRate}
              previous={comparison?.gaYesterday?.conversionRate}
              formatter={(v) => availableMetric(v) ? `${Number(v).toFixed(2)}%` : "—"}
              unavailable={!comparison?.gaToday}
            />

            <article className="perf-compare-metric perf-live-users">
              <span className="perf-compare-label">المستخدمون النشطون الآن</span>
              <div className="perf-compare-result">
                <strong>{liveUsers === null ? "—" : formatNumber(liveUsers)}</strong>
                <span className="perf-realtime-status">
                  <i />
                  مباشر
                </span>
              </div>
              <small>يتحدث كل 30 ثانية من GA4</small>
            </article>
          </>
        )}
      </section>

      {/* Main content card */}
      <section className="perf-content-card">

        <section aria-label="صرف المنصات بالريال" style={{ marginBottom: 20 }}>
          <h2 style={{ fontSize: 18, marginBottom: 12 }}>صرف كل منصة — ريال سعودي</h2>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12 }}>
            {(data?.spend_sources || [
              { key: "meta", source: "Meta Ads" }, { key: "snapchat", source: "Snapchat Ads" },
              { key: "tiktok", source: "TikTok Ads" }, { key: "google_ads", source: "Google Ads" }
            ]).map(row => <article key={row.key} className="glass-card" style={{ padding: 16 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 8 }}><SourceIcon source={row.source} /><strong>{row.source}</strong></div>
              <div style={{ fontSize: 24, fontWeight: 700, marginTop: 12 }}>{loadingData ? "…" : formatSAR(row.spend)}</div>
              <small style={{ display: "block", color: "var(--muted)", marginTop: 8 }}>{row.account_name || row.account_id || "لم يتم اختيار حساب"}</small>
              <small style={{ display: "block", color: row.data_status === "complete" ? "var(--green)" : "var(--gold)", marginTop: 6 }}>
                {loadingData ? "جاري جلب الصرف…" : row.data_status === "complete" ? "صرف مباشر — مدرج في المجموع" : row.error || "غير متاح"}
              </small>
              {row.spend_currency && <small style={{ display: "block", color: "var(--muted)", marginTop: 6 }}>العملة الأصلية: {row.spend_currency} {row.spend_original ?? "—"}</small>}
            </article>)}
          </div>
          <div className="glass-card" style={{ padding: 16, marginTop: 12, display: "flex", flexWrap: "wrap", justifyContent: "space-between", gap: 12 }}>
            <strong>{data?.spend_totals?.complete ? "إجمالي صرف المنصات الأربع" : "مجموع الصرف المتاح — غير مكتمل"}</strong>
            <strong style={{ fontSize: 24 }}>{loadingData ? "…" : formatSAR(data?.spend_totals?.available)}</strong>
          </div>
        </section>

        {/* KPI grid */}
        {loadingData ? (
          <KPISkeleton />
        ) : (
          <div className="perf-kpi-grid">
            <KPICard
              label="مبيعات المتجر"
              value={formatSAR(summary.total_sales)}
              values={metricValues.total}
              color="#2870ff"
              hint={data?.store?.complete ? `المتجر المربوط: ${data.store.store_name || "سلة"} — بعد استبعاد الملغي والمسترجع` : data?.store?.error || "جاري جلب طلبات المتجر"}
              Icon={TrendingUp}
              platform="total"
            />
            <KPICard
              label="مبيعات الإعلانات"
              value={formatSAR(summary.total_ads_sales)}
              values={metricValues.ads}
              color="var(--meta)"
              hint={snapchatStatus === "pending" && !snapchatFailed ? "في انتظار تحويلات Snapchat…" : "مبيعات منسوبة للمنصات؛ قد تتداخل بينها"}
              Icon={Megaphone}
              platform="meta"
            />
            <KPICard
              label="طلبات المتجر"
              value={formatNumber(summary.total_purchases)}
              values={metricValues.organic}
              color="var(--accent)"
              hint="طلبات المتجر الفعلية من جميع مصادر الزيارات"
              Icon={Leaf}
            />
            <KPICard
              label="متوسط قيمة الطلب — المتجر"
              value={formatSAR(summary.average_order_value)}
              values={metricValues.other}
              color="#8b5cf6"
              hint="مبيعات المتجر ÷ عدد الطلبات غير الملغاة"
              Icon={Layers}
            />
            <KPICard
              label={data?.spend_totals?.complete ? "إجمالي الإنفاق الإعلاني" : "مجموع الإنفاق المتاح"}
              value={formatSAR(data?.spend_totals?.available)}
              values={metricValues.spend}
              color="var(--snap)"
              hint={data?.spend_totals?.complete ? "Meta + Snapchat + TikTok + Google Ads" : "مجموع جزئي؛ راجع حالة كل منصة بالأعلى"}
              Icon={BadgeDollarSign}
              platform="snapchat"
            />
            <KPICard
              label="كفاءة الإنفاق MER"
              value={formatROAS(summary.actual_roas)}
              values={metricValues.roas}
              color={roasColor(summary.actual_roas)}
              hint="إجمالي المبيعات ÷ الإنفاق الإعلاني"
              Icon={Percent}
              platform="ga4"
            />
          </div>
        )}

        {/* Hourly chart */}
        <section className="perf-hourly-section" aria-label="الأداء بالساعة">
          <header className="perf-hourly-header">
            <div>
              <span>تحليل اليوم</span>
              <h2>{hourlyDate ? `${hourlyDate} مقابل اليوم السابق بالساعة` : "اليوم مقابل أمس بالساعة"}</h2>
              <p>حسب توقيت الرياض — بيانات فعلية من المتجر وGA4</p>
            </div>
            <input
              type="date"
              className="perf-hourly-date"
              aria-label="اختر اليوم"
              min="2023-06-17"
              max={riyadhToday()}
              value={hourlyDate || riyadhToday()}
              onChange={(e) => setHourlyDate(e.target.value === riyadhToday() ? "" : e.target.value)}
            />
            <div className="perf-hourly-tabs" role="group" aria-label="اختر المقياس">
              {HOURLY_METRICS.map((m) => (
                <button
                  type="button"
                  key={m.key}
                  className={hourlyMetric === m.key ? "active" : ""}
                  onClick={() => setHourlyMetric(m.key)}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </header>

          {hourlyLoading ? (
            <div className="skeleton" style={{ height: 260, borderRadius: 16 }} />
          ) : hourlyData?.rows?.length ? (
            <HourlyChart
              rows={hourlyData.rows}
              metric={hourlyMetric}
              dayLabel={hourlyDate || "اليوم"}
              previousLabel={hourlyDate ? hourlyData.yesterday : "أمس"}
            />
          ) : (
            <div className="perf-chart-empty">تعذر تحميل بيانات المقارنة بالساعة</div>
          )}

          <footer className="perf-source-freshness">
            <div className={hourlyData?.sources?.salla?.success ? "connected" : "unavailable"}>
              <span><i /> المتجر</span>
              <strong>
                {hourlyData?.sources?.salla?.success
                  ? `آخر جلب ${formatUpdateTime(hourlyData.sources.salla.fetched_at)}`
                  : hourlyData?.sources?.salla?.store_name ? hourlyData.sources.salla.error || "غير متاح" : "غير متصل"}
              </strong>
            </div>
            <div className={hourlyData?.sources?.ga4?.success ? "connected" : "unavailable"}>
              <span><i /> Google Analytics</span>
              <strong>
                {hourlyData?.sources?.ga4?.success
                  ? `آخر جلب ${formatUpdateTime(hourlyData.sources.ga4.fetched_at)}`
                  : "غير متصل"}
              </strong>
            </div>
          </footer>
        </section>

        {/* Source table with tabs */}
        <div className="perf-section-bar">
          <nav className="perf-tabs" aria-label="فلترة نوع المصدر">
            {TABS.map((tab) => (
              <button
                type="button"
                key={tab.key}
                className={activeTab === tab.key ? "active" : ""}
                onClick={() => setActiveTab(tab.key)}
              >
                {tab.label}
              </button>
            ))}
          </nav>

          <button
            type="button"
            className="perf-download"
            onClick={() => downloadCsv(filteredSources)}
            disabled={!filteredSources.length}
            title="تحميل CSV"
          >
            <Download size={14} />
            <span>CSV</span>
          </button>
        </div>

        <div className="perf-table-wrap">
          {loadingData ? (
            <div className="perf-empty">
              <div className="skeleton" style={{ height: 14, width: "40%", marginBottom: 10 }} />
              {Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="skeleton" style={{ height: 44, marginBottom: 6, borderRadius: 8 }} />
              ))}
            </div>
          ) : filteredSources.length === 0 ? (
            <div className="perf-empty">لا توجد بيانات في هذا التصنيف</div>
          ) : (
            <table className="perf-table">
              <thead>
                <tr>
                  <th>المصدر</th>
                  <th>الإنفاق</th>
                  <th>النقرات</th>
                  <th>المشتريات المنسوبة</th>
                  <th>تكلفة الشراء</th>
                  <th>المبيعات المنسوبة</th>
                  <th>ROAS</th>
                </tr>
              </thead>
              <tbody>
                {filteredSources.map((row) => (
                  <tr
                    key={`${activeTab}-${row.source}`}
                    className={row.source === "Total" ? "total" : ""}
                  >
                    <td>
                      <SourceIcon source={row.source} />
                      <span title={row.attribution || ""}>{row.source === "Total" ? (data?.spend_totals?.complete ? "الإجمالي" : "المجموع المتاح — جزئي") : row.source}</span>
                    </td>
                    <td>{formatSAR(row.spend)}{row.type === "ads" && <small style={{ display: "block", color: "var(--muted)", marginTop: 4 }}>{row.spend_status === "complete" ? "مباشر" : row.spend_error || "غير متاح"}</small>}</td>
                    <td>{formatNumber(row.clicks)}</td>
                    <td>{formatNumber(row.purchases)}</td>
                    <td>{formatSAR(row.cost_per_purchase)}</td>
                    <td>{formatSAR(row.sales)}{row.type === "ads" && row.metrics_status !== "complete" && <small style={{ display: "block", color: "var(--muted)" }}>{metricsNote(row, snapchatFailed)}</small>}</td>
                    <td style={{ color: roasColor(row.roas) }}>
                      {formatROAS(row.roas)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </section>

      {/* Diagnostics accordion */}
      {data?.debug?.some((r) => !r.success) && (
        <details className="perf-diagnostics">
          <summary>حالة مصادر البيانات</summary>
          {data.debug.map((r) => (
            <p key={r.source}>
              <strong>{r.source}:</strong>{" "}
              {r.success ? "متصل" : r.error || "مشكلة في الاتصال"}
            </p>
          ))}
        </details>
      )}
    </main>
  );
}
