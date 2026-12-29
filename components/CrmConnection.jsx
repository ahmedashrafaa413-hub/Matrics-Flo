"use client";
import { useCallback, useEffect, useState } from "react";
import { useLanguage } from "../app/context/LanguageContext";
import { apiGet, apiPost } from "../lib/api";

export default function CrmConnection() {
  const { direction } = useLanguage();
  const ar = direction === "rtl";
  const [status, setStatus] = useState(null);
  const [endpoint, setEndpoint] = useState("");
  const [message, setMessage] = useState(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try { setStatus((await apiGet("/api/connections/status")).providers?.crm || { connected: false }); }
    catch { setMessage({ error: true, text: ar ? "تعذر تحميل حالة الـCRM" : "Unable to load the CRM status" }); }
  }, [ar]);
  useEffect(() => { load(); }, [load]);

  const connect = async (event) => {
    event.preventDefault();
    setBusy(true); setMessage(null);
    try {
      const { yesterday } = await apiPost("/api/crm/connect", { endpoint: endpoint.trim() }, { timeoutMs: 60000 });
      setEndpoint("");
      const revenue = Number(yesterday.revenue).toLocaleString("en-US", { maximumFractionDigits: 0 });
      setMessage({ text: ar ? `تم الربط. مبيعات أمس: ${revenue} ريال من ${yesterday.orders} طلب.` : `Connected. Yesterday: SAR ${revenue} from ${yesterday.orders} orders.` });
      await load();
    } catch (error) {
      setMessage({ error: true, text: (ar ? "لم يتم الربط: " : "Not connected: ") + error.message });
    } finally { setBusy(false); }
  };

  const disconnect = async () => {
    setBusy(true); setMessage(null);
    try { await apiPost("/api/crm/disconnect"); await load(); }
    catch { setMessage({ error: true, text: ar ? "تعذر فصل الـCRM" : "Unable to disconnect the CRM" }); }
    finally { setBusy(false); }
  };

  return <section className="glass-card" dir={direction} style={{ padding: 24, marginBottom: 20 }} aria-labelledby="crm-heading">
    <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 12 }}>
      <h2 id="crm-heading" style={{ fontSize: 18 }}>{ar ? "CRM لورد (مبيعات المتجر)" : "LORD CRM (store sales)"}</h2>
      <span style={{ color: status?.connected ? "var(--green)" : "var(--muted)", fontSize: 13 }}>
        {status?.connected ? (ar ? "متصل" : "Connected") : (ar ? "غير متصل" : "Not connected")}
      </span>
    </div>
    <p style={{ color: "var(--muted)", fontSize: 13, lineHeight: 1.8 }}>
      {ar ? "لما يتربط، صفحة المتجر ونظرة الأداء بتقرا مبيعات لورد من الـCRM بدل متجر سلة المربوط. قراءة فقط." : "Once connected, the store page and the performance overview read LORD's sales from the CRM instead of the connected Salla store. Read only."}
    </p>
    <form onSubmit={connect} style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 16, alignItems: "center" }}>
      <label htmlFor="crm-endpoint" style={{ fontSize: 13, width: "100%" }}>{ar ? "رابط موصل الـCRM (سري، بيتحفظ مشفر ومش بيظهر تاني)" : "CRM connector URL (secret; stored encrypted and never shown again)"}</label>
      <input id="crm-endpoint" type="password" dir="ltr" autoComplete="off" required maxLength={512} value={endpoint} onChange={(e) => setEndpoint(e.target.value)}
        placeholder="https://crm.lord-men.com/mcp-sales/…"
        style={{ flex: "1 1 280px", padding: "10px 12px", borderRadius: 10, border: "1px solid var(--border)", background: "transparent", color: "var(--text)" }} />
      <button className="btn-primary" type="submit" disabled={busy || !endpoint.trim()}>
        {busy ? (ar ? "لحظة…" : "Working…") : status?.connected ? (ar ? "تغيير الرابط" : "Replace") : (ar ? "ربط الـCRM" : "Connect CRM")}
      </button>
      {status?.connected && <button className="dash-refresh" type="button" disabled={busy} onClick={disconnect}>{ar ? "فصل" : "Disconnect"}</button>}
    </form>
    {message && <p role={message.error ? "alert" : "status"} style={{ marginTop: 12, color: message.error ? "var(--red)" : "var(--green)" }}>{message.text}</p>}
  </section>;
}
