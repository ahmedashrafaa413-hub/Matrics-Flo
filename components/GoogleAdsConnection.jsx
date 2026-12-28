"use client";
import { useCallback, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import PlatformLogo from "./PlatformLogo";
import { useLanguage } from "../app/context/LanguageContext";
import { apiGet } from "../lib/api";

export default function GoogleAdsConnection() {
  const { direction } = useLanguage();
  const ar = direction === "rtl";
  const params = useSearchParams();
  const [status, setStatus] = useState(null);
  const [accounts, setAccounts] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const load = useCallback(async () => {
    setBusy(true); setError("");
    try {
      setStatus(await apiGet("/api/google-ads/status"));
      setAccounts(null);
    } catch { setError(ar ? "تعذر تحميل حالة Google Ads" : "Unable to load Google Ads status"); }
    finally { setBusy(false); }
  }, [ar]);
  useEffect(() => { load(); }, [load]);
  const list = async () => {
    setBusy(true); setError(""); setAccounts(null);
    try { const result = await apiGet("/api/google-ads/accounts"); setAccounts(result.data); }
    catch { setError(ar ? "تعذر جلب الحسابات. راجع صلاحيات جوجل ومستوى وصول مشروع Google Cloud." : "Account discovery failed. Check Google access and the Cloud project API access level."); }
    finally { setBusy(false); }
  };
  const disconnect = async () => {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/google-ads/disconnect", { method: "POST", credentials: "same-origin" });
      if (!response.ok) throw new Error();
      await load();
    } catch { setError(ar ? "تعذر فصل الاتصال" : "Unable to disconnect"); }
    finally { setBusy(false); }
  };
  const result = params.get("google_ads");
  return <section className="glass-card" style={{ padding: 24, marginBottom: 20 }} aria-labelledby="google-ads-heading">
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
      <PlatformLogo platform="google-ads" size={28} />
      <h2 id="google-ads-heading" style={{ fontSize: 18 }}>Google Ads</h2>
      <span style={{ color: "var(--muted)", fontSize: 13 }}>{status?.connected ? (ar ? "تم التفويض" : "Authorized") : (ar ? "غير متصل" : "Not connected")}</span>
    </div>
    <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.8 }}>
      {ar ? "المرحلة الأولى: ربط جوجل واكتشاف الحسابات ذات الوصول المباشر. تقارير الحملات وحسابات العملاء تحت MCC والإجماليات ستُضاف في المرحلة التالية." : "Phase one: authorize Google and discover directly accessible accounts. Campaign reports, MCC child accounts and overview totals are a later stage."}
    </p>
    <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.8 }}>
      {ar ? "الموصل يستخدم عمليات القراءة فقط. شاشة جوجل تطلب صلاحية Google Ads العامة التي قد تسمح بالإدارة أيضًا؛ لا توجد عمليات تعديل حملات في هذا الموصل." : "This connector only reads data. Google requests its broad Ads scope, which can also permit management; this connector has no campaign mutation operations."}
    </p>
    {status && !status.configured && <p role="status" style={{ color: "var(--gold)", marginTop: 12 }}>
      {ar ? "إعداد الربط غير مكتمل؛ يلزم استكمال إعدادات السيرفر قبل التفويض." : "Server setup is incomplete. Complete configuration before authorizing."}
    </p>}
    {result && <p role="status" style={{ marginTop: 12, color: result === "connected" ? "var(--green)" : "var(--red)" }}>
      {result === "connected" ? (ar ? "تم حفظ تفويض جوجل. اضغط اكتشاف الحسابات للتحقق من وصول API." : "Google authorization saved. Discover accounts to verify API access.") : (ar ? "لم يكتمل الربط. أعد المحاولة من نفس Workspace." : "Connection was not completed. Retry from the same workspace.")}
    </p>}
    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16 }}>
      {status?.configured && status?.can_manage && <a className="btn-primary" href="/api/google-ads/auth" style={{ textDecoration: "none" }}>{ar ? "ربط حساب جوجل" : "Authorize Google"}</a>}
      <button className="dash-refresh" disabled={busy} onClick={load}>{ar ? "تحديث الحالة" : "Refresh status"}</button>
      {status?.connected && <button className="dash-refresh" disabled={busy} onClick={list}>{ar ? "اكتشاف الحسابات" : "Discover accounts"}</button>}
      {status?.connected && status?.can_manage && <button className="dash-refresh" disabled={busy} onClick={disconnect}>{ar ? "فصل الاتصال" : "Disconnect"}</button>}
    </div>
    {error && <p role="alert" style={{ color: "var(--red)", marginTop: 12 }}>{error}</p>}
    {accounts && <div style={{ marginTop: 16 }}>
      <p style={{ color: "var(--muted)", fontSize: 13 }}>{ar ? "حسابات الوصول المباشر فقط — لا تشمل كل العملاء تحت MCC." : "Direct access only; this does not enumerate every MCC child account."}</p>
      {accounts.length ? <ul style={{ paddingInlineStart: 22 }}>{accounts.map(account => <li key={account.id}><bdi>{account.id}</bdi></li>)}</ul> : <p>{ar ? "لا توجد حسابات ذات وصول مباشر." : "No directly accessible accounts."}</p>}
    </div>}
  </section>;
}
