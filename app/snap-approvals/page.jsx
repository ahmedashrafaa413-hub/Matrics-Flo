"use client";

// Owner approval page for Snapchat changes that Claude proposed.
// Claude can only propose; a change runs only when the owner approves it here
// with the approval PIN (checked on the server, never shown to Claude).

import { useCallback, useEffect, useState } from "react";

const STATUS_AR = {
  pending: "مستني موافقتك",
  applied: "اتنفذ",
  rejected: "اترفض",
  expired: "انتهت صلاحيته",
  stale: "اتغير على سناب بعد الاقتراح، ماتنفذش",
  failed: "فشل، ماتنفذش",
  unknown: "مش معروف إذا اتنفذ، راجع Ads Manager",
  executing: "بيتنفذ"
};
const KIND_AR = {
  adsquad_budget: "ميزانية Ad Set",
  adsquad_bid: "Bid",
  status: "تشغيل/إيقاف",
  duplicate_adsquad: "نسخ Ad Set"
};

const box = { border: "1px solid #d0d5dd", borderRadius: 10, padding: 16, marginBottom: 14, background: "#fff" };

function Json({ value }) {
  if (!value) return <span>—</span>;
  return <pre style={{ whiteSpace: "pre-wrap", fontSize: 12, margin: 0, direction: "ltr", textAlign: "left" }}>{JSON.stringify(value, null, 2)}</pre>;
}

export default function SnapApprovals() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [pins, setPins] = useState({});
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState({});
  const focusId = typeof window !== "undefined" ? new URLSearchParams(window.location.search).get("id") : null;

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/snapchat/approvals", { credentials: "same-origin", cache: "no-store" });
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error(body.error || `HTTP ${res.status}`);
      setData(body);
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { load(); }, [load]);

  async function decide(id, decision) {
    setBusy(id);
    setNotes((n) => ({ ...n, [id]: "" }));
    try {
      const res = await fetch("/api/snapchat/approvals", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, decision, pin: decision === "approve" ? pins[id] || "" : undefined })
      });
      const body = await res.json();
      setNotes((n) => ({ ...n, [id]: body.success ? (decision === "approve" ? "اتنفذ ✓" : "اترفض") : `${STATUS_AR[body.status] || ""} ${body.error || ""}` }));
      setPins((p) => ({ ...p, [id]: "" }));
      await load();
    } catch (e) {
      setNotes((n) => ({ ...n, [id]: e.message }));
    } finally { setBusy(""); }
  }

  const changes = data?.changes || [];
  const pending = changes.filter((c) => c.status === "pending");
  const done = changes.filter((c) => c.status !== "pending");

  return (
    <main dir="rtl" style={{ maxWidth: 900, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif", background: "#f8f9fb", minHeight: "100vh" }}>
      <h1 style={{ fontSize: 22 }}>موافقات تعديلات سناب شات</h1>
      <p style={{ color: "#475467" }}>Claude بيقترح بس. محدش يقدر ينفذ أي تعديل غيرك إنت، بالـ PIN بتاعك. لو مش عارف التعديل، ارفضه.</p>
      {data && !data.writes_enabled && <div style={{ ...box, background: "#fff8e6" }}>التعديلات مقفولة دلوقتي: {data.writes_blocked_reason}</div>}
      {error && <div style={{ ...box, background: "#fdecea" }}>{error}</div>}
      <button onClick={load} style={{ marginBottom: 16 }}>تحديث</button>

      <h2 style={{ fontSize: 18 }}>مستنية موافقتك ({pending.length})</h2>
      {!pending.length && <p>مفيش اقتراحات مستنية.</p>}
      {pending.map((c) => (
        <section key={c.change_id} style={{ ...box, outline: focusId === c.change_id ? "3px solid #2e90fa" : "none" }}>
          <div style={{ fontSize: 13, color: "#667085" }}>{KIND_AR[c.kind] || c.kind} · ينتهي {new Date(c.expires_at).toLocaleString("ar-EG", { timeZone: "Asia/Riyadh" })}</div>
          <div style={{ fontWeight: 700, margin: "6px 0", direction: "ltr", textAlign: "right" }}>{c.summary}</div>
          {c.reason && <p><b>السبب:</b> {c.reason}</p>}
          {c.added_daily_budget > 0 && <p><b>ميزانية يومية هتتضاف:</b> {c.added_daily_budget} {c.currency || ""}</p>}
          {c.warnings?.length > 0 && <ul style={{ color: "#b54708" }}>{c.warnings.map((w, i) => <li key={i} style={{ direction: "ltr", textAlign: "right" }}>{w}</li>)}</ul>}
          <details><summary>قبل / بعد</summary><div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8 }}><Json value={c.before} /><Json value={c.after} /></div></details>
          <details><summary>آخر تعديلات على العنصر ده (72 ساعة): {c.recent_changes?.length || 0}</summary><Json value={c.recent_changes} /></details>
          <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
            <input type="password" inputMode="numeric" autoComplete="off" placeholder="PIN" value={pins[c.change_id] || ""}
              onChange={(e) => setPins((p) => ({ ...p, [c.change_id]: e.target.value }))} style={{ padding: 8, width: 140 }} />
            <button disabled={busy === c.change_id || !(pins[c.change_id] || "").length} onClick={() => decide(c.change_id, "approve")} style={{ padding: "8px 16px", background: "#12b76a", color: "#fff", border: 0, borderRadius: 6 }}>وافق ونفّذ</button>
            <button disabled={busy === c.change_id} onClick={() => decide(c.change_id, "reject")} style={{ padding: "8px 16px" }}>ارفض</button>
            {notes[c.change_id] && <span>{notes[c.change_id]}</span>}
          </div>
        </section>
      ))}

      <h2 style={{ fontSize: 18, marginTop: 28 }}>سجل التعديلات</h2>
      {done.map((c) => (
        <section key={c.change_id} style={box}>
          <div style={{ fontSize: 13, color: "#667085" }}>{STATUS_AR[c.status] || c.status} · {new Date(c.applied_at || c.created_at).toLocaleString("ar-EG", { timeZone: "Asia/Riyadh" })}</div>
          <div style={{ direction: "ltr", textAlign: "right" }}>{c.summary}</div>
          {c.error && <div style={{ color: "#b42318", direction: "ltr", textAlign: "right" }}>{c.error}</div>}
          {c.result && <details><summary>النتيجة</summary><Json value={c.result} /></details>}
          <div style={{ fontSize: 12, color: "#98a2b3", direction: "ltr", textAlign: "right" }}>change_id: {c.change_id}</div>
        </section>
      ))}
    </main>
  );
}
