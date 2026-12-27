"use client";

import { useEffect, useMemo, useState } from "react";
import { RefreshCw, DollarSign, Eye, MousePointerClick, ShoppingCart, TrendingUp } from "lucide-react";
import { apiGet } from "../../lib/api";
import { getSetting, saveSetting } from "../../lib/storage";

const PERIODS = [
  ["today", "Today"], ["yesterday", "Yesterday"], ["last_7d", "Last 7 Days"],
  ["last_30d", "Last 30 Days"], ["this_month", "This Month"], ["last_90d", "Last 90 Days"], ["maximum", "Last 12 Months"]
];
const LEVELS = [["campaign", "Campaigns"], ["adgroup", "Ad Groups"], ["ad", "Ads"]];
const num = (value) => value !== null && value !== undefined && value !== "" && Number.isFinite(Number(value)) ? Number(value) : null;
const compact = (value) => num(value) === null ? "—" : new Intl.NumberFormat(undefined, { notation: "compact", maximumFractionDigits: 1 }).format(num(value));
const money = (value, currency) => num(value) === null ? "—" : new Intl.NumberFormat(undefined, { style: "currency", currency: currency || "USD", maximumFractionDigits: 2 }).format(num(value));

export default function TikTokPage() {
  const [accounts, setAccounts] = useState([]);
  const [accountId, setAccountId] = useState("");
  const [period, setPeriod] = useState("last_7d");
  const [level, setLevel] = useState("campaign");
  const [data, setData] = useState(null);
  const [refresh, setRefresh] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const account = useMemo(() => accounts.find((item) => item.id === accountId), [accounts, accountId]);

  useEffect(() => {
    apiGet("/api/tiktok/accounts").then((response) => {
      const list = response.data || [];
      setAccounts(list);
      const saved = getSetting("primary_tiktok_account", "");
      setAccountId(list.some((item) => item.id === saved) ? saved : list[0]?.id || "");
    }).catch((e) => setError(e.message)).finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    if (!accountId) return;
    let active = true;
    setData(null); setLoading(true); setError("");
    apiGet(`/api/tiktok/insights?account_id=${encodeURIComponent(accountId)}&level=${level}&date_preset=${period}`, { timeoutMs: 60000 })
      .then(value => { if (active) setData(value); }).catch((e) => { if (active) setError(e.message || "Failed to load TikTok data"); }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [accountId, period, level, refresh]);

  const summary = data?.summary || {};
  const cards = [
    ["Spend", money(summary.spend, account?.currency), DollarSign], ["Revenue", money(summary.revenue, account?.currency), TrendingUp],
    ["ROAS", `${(num(summary.roas)?.toFixed(2) ?? "—")}x`, TrendingUp], ["Purchases", compact(summary.purchases), ShoppingCart],
    ["Impressions", compact(summary.impressions), Eye], ["Clicks", compact(summary.clicks), MousePointerClick]
  ];

  return <div className="page-shell" dir="ltr">
    <div style={{display:"flex",justifyContent:"space-between",gap:16,alignItems:"flex-end",flexWrap:"wrap",marginBottom:24}}>
      <div><span style={{color:"#25F4EE",fontSize:12,fontWeight:800,letterSpacing:1}}>TIKTOK MARKETING API</span><h1 style={{fontSize:30,margin:"8px 0 4px"}}>TikTok Ads</h1><p style={{color:"var(--muted)",fontSize:14}}>Live campaign, ad group, and ad performance.</p></div>
      <button onClick={()=>setRefresh(value=>value+1)} style={{padding:"10px 15px",borderRadius:10,border:"1px solid var(--border)",background:"var(--card)",color:"var(--text)"}}><RefreshCw size={14} style={{marginRight:6,verticalAlign:"middle"}}/>Refresh</button>
    </div>
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,220px),1fr))",gap:12,marginBottom:18}}>
      <select value={accountId} onChange={(e)=>{setAccountId(e.target.value);saveSetting("primary_tiktok_account",e.target.value)}} style={{padding:12,borderRadius:10,background:"var(--card)",color:"var(--text)",border:"1px solid var(--border)"}}>{accounts.map((item)=><option key={item.id} value={item.id}>{item.name} — {item.currency}</option>)}</select>
      <select value={period} onChange={(e)=>setPeriod(e.target.value)} style={{padding:12,borderRadius:10,background:"var(--card)",color:"var(--text)",border:"1px solid var(--border)"}}>{PERIODS.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
    </div>
    {error && <div style={{padding:14,borderRadius:10,background:"rgba(244,63,94,.1)",color:"var(--red)",marginBottom:16}}>{error}</div>}
    <div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,180px),1fr))",gap:12,marginBottom:20}}>{cards.map(([label,value,Icon])=><div key={label} className="perf-kpi-card tiktok" style={{background:"var(--card)",border:"1px solid var(--border)",borderRadius:14,padding:18}}><div style={{display:"flex",justifyContent:"space-between",color:"var(--muted)",fontSize:12}}>{label}<Icon size={16}/></div><div style={{fontSize:24,fontWeight:800,marginTop:10}}>{loading || !data || error ? "—":value}</div></div>)}</div>
    <div style={{display:"flex",gap:8,marginBottom:12}}>{LEVELS.map(([value,label])=><button key={value} onClick={()=>setLevel(value)} style={{padding:"9px 14px",borderRadius:999,border:"1px solid var(--border)",background:level===value?"linear-gradient(135deg,#25F4EE,#FE2C55)":"var(--card)",color:level===value?"#fff":"var(--text)",fontWeight:700}}>{label}</button>)}</div>
    <div style={{overflowX:"auto",background:"var(--card)",border:"1px solid var(--border)",borderRadius:14}}><table style={{width:"100%",borderCollapse:"collapse",minWidth:1050}}><thead><tr>{["Name","Spend","Revenue","ROAS","Purchases","CPA","Impressions","Clicks","CTR","CPC","CPM"].map((h)=><th key={h} style={{textAlign:h==="Name"?"left":"right",padding:"13px 14px",fontSize:11,color:"var(--muted)",borderBottom:"1px solid var(--border)"}}>{h}</th>)}</tr></thead><tbody>{(data?.rows||[]).map((row)=><tr key={row.id}><td style={{padding:"13px 14px",fontWeight:700,borderBottom:"1px solid var(--border)"}}>{row.name}</td>{[money(row.spend,account?.currency),money(row.revenue,account?.currency),`${(num(row.roas)?.toFixed(2) ?? "—")}x`,compact(row.purchases),money(row.cpa,account?.currency),compact(row.impressions),compact(row.clicks),`${(num(row.ctr)?.toFixed(2) ?? "—")}%`,money(row.cpc,account?.currency),money(row.cpm,account?.currency)].map((value,index)=><td key={index} style={{padding:"13px 14px",textAlign:"right",borderBottom:"1px solid var(--border)",fontSize:13}}>{value}</td>)}</tr>)}{!loading && !(data?.rows||[]).length && <tr><td colSpan={11} style={{padding:30,textAlign:"center",color:"var(--muted)"}}>{error ? "Report unavailable." : "No data for this period."}</td></tr>}</tbody></table></div>
  </div>;
}
