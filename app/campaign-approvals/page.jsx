"use client";

// Owner approval page for new campaigns that Claude proposed (Snapchat, Meta,
// TikTok). A campaign is created only after approval here with the PIN, and
// always paused.

import { useCallback, useEffect, useState } from "react";

const PLATFORM_AR = { snapchat: "سناب شات", meta: "ميتا", tiktok: "تيك توك" };
const STATUS_AR = {
  pending: "مستنية موافقتك",
  executing: "بتتعمل دلوقتي",
  created: "اتعملت، وكلها متوقفة",
  partial: "اتعمل جزء منها بس",
  rejected: "اترفضت",
  cancelled: "اتلغت",
  expired: "انتهت صلاحيتها",
  failed: "فشلت، مااتعملش حاجة",
  unknown: "مش معروف اتعملت ولا لأ، راجع Ads Manager"
};
const GENDER_AR = { MALE: "رجالة", FEMALE: "ستات", ALL: "الكل" };
const BID_AR = { TARGET_COST: "Target Cost", LOWEST_COST_WITH_MAX_BID: "Max Bid", LOWEST_COST: "أقل تكلفة" };
const box = { border: "1px solid #d0d5dd", borderRadius: 10, padding: 16, marginBottom: 14, background: "#fff" };
const time = (value) => new Date(value).toLocaleString("ar-EG", { timeZone: "Asia/Riyadh" });

function AdSets({ campaign, currency }) {
  return campaign.ad_sets.map((g) => (
    <div key={g.name} style={{ borderTop: "1px solid #eaecf0", padding: "10px 0" }}>
      <div dir="auto" style={{ fontWeight: 600 }}>{g.name}</div>
      <div>الميزانية: {g.daily_budget} {currency} في اليوم · {BID_AR[g.bid_strategy] || g.bid_strategy}{g.bid ? ` ${g.bid} ${currency}` : ""} · {GENDER_AR[g.gender]} من سن {g.age_min}</div>
      <div>الجمهور: {g.audiences.length ? g.audiences.join("، ") : "مفتوح"}{g.excluded.length ? ` · مستبعد: ${g.excluded.join("، ")}` : ""}</div>
      <div style={{ color: "#667085", fontSize: 13 }}>البيكسل والدولة وباقي الإعدادات منقولة من: <bdi>{g.setup_copied_from}</bdi></div>
      <ul style={{ margin: "6px 0", paddingInlineStart: 20 }}>
        {g.ads.map((a) => (
          <li key={a.name} style={{ marginBottom: 6 }}>
            <bdi style={{ fontWeight: 600 }}>{a.name}</bdi>
            {a.headline && <div dir="auto">{a.headline}</div>}
            {a.text && <div dir="auto" style={{ whiteSpace: "pre-wrap" }}>{a.text}</div>}
            {a.url && <div dir="ltr" style={{ fontSize: 12, color: "#475467", overflowWrap: "anywhere", textAlign: "right" }}>{a.url}</div>}
          </li>
        ))}
      </ul>
    </div>
  ));
}

export default function CampaignApprovals() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [pins, setPins] = useState({});
  const [busy, setBusy] = useState("");
  const [notes, setNotes] = useState({});
  const [focusId, setFocusId] = useState(null);

  const load = useCallback(async () => {
    setError("");
    try {
      const res = await fetch("/api/campaigns/approvals", { credentials: "same-origin", cache: "no-store" });
      const body = await res.json();
      if (!res.ok || !body.success) throw new Error(body.error || `HTTP ${res.status}`);
      setData(body);
    } catch (e) { setError(e.message); }
  }, []);

  useEffect(() => { setFocusId(new URLSearchParams(window.location.search).get("id")); load(); }, [load]);

  async function decide(id, decision) {
    setBusy(id);
    setNotes((n) => ({ ...n, [id]: decision === "approve" ? "بتتعمل، استنى شوية..." : "" }));
    try {
      const res = await fetch("/api/campaigns/approvals", {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id, decision, pin: decision === "approve" ? pins[id] || "" : undefined })
      });
      const body = await res.json();
      setNotes((n) => ({ ...n, [id]: body.success ? "" : `${STATUS_AR[body.status] || ""} ${body.error || ""}` }));
    } catch {
      setNotes((n) => ({ ...n, [id]: "الرد ماوصلش. دوس تحديث وشوف الحالة قبل ما تعيد." }));
    }
    setPins((p) => ({ ...p, [id]: "" }));
    await load();
    setBusy("");
  }

  const proposals = data?.proposals || [];
  const pending = proposals.filter((p) => p.status === "pending");
  const done = proposals.filter((p) => p.status !== "pending");

  return (
    <main dir="rtl" style={{ maxWidth: 900, margin: "0 auto", padding: 24, fontFamily: "system-ui, sans-serif", background: "#f8f9fb", color: "#101828", minHeight: "100vh" }}>
      <h1 style={{ fontSize: 22 }}>موافقات الحملات الجديدة</h1>
      <p style={{ color: "#475467" }}>الحملة مش بتتعمل غير لما توافق بالـ PIN، وبتتعمل متوقفة. إنت اللي بتشغلها.</p>
      {data?.blocked_reason && <div style={{ ...box, background: "#fff8e6" }}>إنشاء الحملات مقفول دلوقتي: {data.blocked_reason}</div>}
      {error && <div style={{ ...box, background: "#fdecea" }}>{error}</div>}
      <button onClick={load} style={{ marginBottom: 16 }}>تحديث</button>

      <h2 style={{ fontSize: 18 }}>مستنية موافقتك ({pending.length})</h2>
      {data && !pending.length && <p>مفيش حملات مستنية.</p>}
      {pending.map((p) => (
        <section key={p.proposal_id} style={{ ...box, outline: focusId === p.proposal_id ? "3px solid #2e90fa" : "none" }}>
          <div style={{ fontSize: 13, color: "#667085" }}>{PLATFORM_AR[p.platform]} · {p.account_name || p.account_id} · تنتهي {time(p.expires_at)}</div>
          <div dir="auto" style={{ fontWeight: 700, fontSize: 17, margin: "6px 0" }}>{p.campaign.name}</div>
          {p.reason && <p dir="auto"><b>السبب:</b> {p.reason}</p>}
          <AdSets campaign={p.campaign} currency={p.currency} />
          <div style={{ display: "flex", gap: 8, marginTop: 12, alignItems: "center", flexWrap: "wrap" }}>
            <input type="password" inputMode="numeric" autoComplete="off" placeholder="PIN" aria-label="PIN" value={pins[p.proposal_id] || ""}
              onChange={(e) => setPins((x) => ({ ...x, [p.proposal_id]: e.target.value }))} style={{ padding: 8, width: 140 }} />
            <button disabled={Boolean(busy) || !(pins[p.proposal_id] || "").length} onClick={() => decide(p.proposal_id, "approve")} style={{ padding: "8px 16px", background: "#067647", color: "#fff", border: 0, borderRadius: 6 }}>وافق واعملها متوقفة</button>
            <button disabled={Boolean(busy)} onClick={() => decide(p.proposal_id, "reject")} style={{ padding: "8px 16px" }}>ارفض</button>
            {notes[p.proposal_id] && <span role="status">{notes[p.proposal_id]}</span>}
          </div>
        </section>
      ))}

      <h2 style={{ fontSize: 18, marginTop: 28 }}>اللي فات</h2>
      {done.map((p) => (
        <section key={p.proposal_id} style={{ ...box, outline: focusId === p.proposal_id ? "3px solid #2e90fa" : "none" }}>
          <div style={{ fontSize: 13, color: "#667085" }}>{PLATFORM_AR[p.platform]} · {STATUS_AR[p.status] || p.status} · {time(p.finished_at || p.created_at)}</div>
          <div dir="auto" style={{ fontWeight: 600 }}>{p.campaign.name}</div>
          {p.result?.wanted && <div>Ad Sets: {p.result.ad_sets.length} من {p.result.wanted.ad_sets} · إعلانات: {p.result.ads.length} من {p.result.wanted.ads}</div>}
          {p.result?.paused === false && <div style={{ color: "#b42318", fontWeight: 600 }}>انتبه: الحملة شغالة مش متوقفة. راجعها في Ads Manager.</div>}
          {p.error && <div dir="auto" style={{ color: "#b42318" }}>{p.error}</div>}
        </section>
      ))}
    </main>
  );
}
