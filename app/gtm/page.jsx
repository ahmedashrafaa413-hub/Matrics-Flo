"use client";
import {useState,useEffect} from "react";
export default function GtmPage(){
 const [data,setData]=useState({}),[error,setError]=useState(""),[busy,setBusy]=useState(false);
 const [a,A]=useState(""),[c,C]=useState(""),[w,W]=useState("");
 const [accounts,SA]=useState([]),[containers,SC]=useState([]),[workspaces,SW]=useState([]);
 useEffect(()=>{const controller=new AbortController();setBusy(true);setError("");setData({});
 const p=new URLSearchParams();if(a)p.set("account",a);if(c)p.set("container",c);if(w)p.set("workspace",w);
 fetch("/api/gtm/data?"+p,{cache:"no-store",signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(controller.signal.aborted)return;setData(d);if(d.accounts)SA(d.accounts);if(d.containers)SC(d.containers);if(d.workspaces)SW(d.workspaces);}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)});
 return ()=>controller.abort();},[a,c,w]);
 const select=(label,value,change,rows)=><label style={{display:"block",margin:12}}>{label} <select value={value} onChange={e=>change(e.target.value)}><option value="">Select</option>{rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>;
 return <main className="page-shell" dir="ltr"><h1>Google Tag Manager</h1><p>Read-only configuration audit. This does not verify live event delivery or published versions.</p><a href="/api/gtm/auth">Connect Google Tag Manager</a>{busy&&<p>Loading…</p>}{error&&<p role="alert">{error}</p>}
 {accounts.length>0&&select("Account",a,v=>{A(v);C("");W("");SC([]);SW([])},accounts)}
 {a&&select("Container",c,v=>{C(v);W("");SW([])},containers)}
 {c&&select("GTM workspace",w,W,workspaces)}
 {["tags","triggers","variables"].map(k=>data[k]&&<section className="dash-chart-card" key={k}><h2>{k} ({data[k].length})</h2><ul>{data[k].map((r,i)=><li key={i}>{r.name} — {r.type}{r.paused?" (paused)":""}</li>)}</ul></section>)}
 {data.conversions&&<section className="dash-chart-card"><h2>Conversion configuration review</h2>{data.conversions.map(r=><p key={r.event}><strong>{r.event}</strong>: {r.candidates.length} explicit event tag(s). {r.recommendation}</p>)}</section>}
 {data.issues&&<section className="dash-chart-card"><h2>Configuration review</h2>{data.issues.length?data.issues.map((r,i)=><p key={i}>{r.tag}: {r.message}</p>):<p>No issues identified by these limited checks.</p>}</section>}</main>;
}
