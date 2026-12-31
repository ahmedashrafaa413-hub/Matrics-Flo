"use client";
import {useState,useEffect} from "react";
import {useGtmStatus} from "../../components/GtmConnection";
import {Tag,Layers,Code2,AlertTriangle,RefreshCw,Search} from "lucide-react";
import styles from "./gtm.module.css";
export default function GtmPage(){
 const status=useGtmStatus();
 const [data,setData]=useState({}),[error,setError]=useState(""),[busy,setBusy]=useState(false),[revision,refresh]=useState(0),[disconnecting,setDisconnecting]=useState(false);
 const [a,A]=useState(""),[c,C]=useState(""),[w,W]=useState("");
 const [accounts,SA]=useState([]),[containers,SC]=useState([]),[workspaces,SW]=useState([]);
 const [tab,T]=useState("tags"),[query,Q]=useState("");
 useEffect(()=>{if(!status?.available)return;const controller=new AbortController();setBusy(true);setError("");setData({});
 const p=new URLSearchParams();if(a)p.set("account",a);if(c)p.set("container",c);if(w)p.set("workspace",w);
 fetch("/api/gtm/data?"+p,{cache:"no-store",signal:controller.signal}).then(async r=>{const d=await r.json();if(!r.ok)throw Error(d.error);if(controller.signal.aborted)return;setData(d);if(d.accounts)SA(d.accounts);if(d.containers)SC(d.containers);if(d.workspaces)SW(d.workspaces);}).catch(e=>{if(!controller.signal.aborted)setError(e.message)}).finally(()=>{if(!controller.signal.aborted)setBusy(false)});
 return ()=>controller.abort();},[a,c,w,revision,status?.available]);
 async function disconnect(){if(!window.confirm("Disconnect Google Tag Manager from this workspace?"))return;setDisconnecting(true);try{const r=await fetch("/api/gtm/disconnect",{method:"POST"});if(!r.ok)throw Error("Disconnect failed");window.location.assign("/gtm")}catch(e){setError(e.message);setDisconnecting(false)}}
 const select=(label,value,change,rows)=><label className={styles.field}>{label}<select value={value} onChange={e=>change(e.target.value)}><option value="">Select</option>{rows.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label>;
 const connected=data.connected??status?.connected;
 const rows=(data[tab]||[]).filter(r=>String(r.name+" "+r.type).toLowerCase().includes(query.toLowerCase()));
 return <main className={"page-shell "+styles.page} dir="ltr"><header className={styles.header}><div><span className={styles.eyebrow}>TRACKING INTELLIGENCE / READ ONLY</span><h1>Google Tag Manager</h1><p>Inspect your tracking configuration and identify opportunities for review.</p></div>{status?.available&&<div className={styles.actions}><span className={styles.pill}>{connected?"Connected":"Not connected"}</span>{status.canManage&&<a className={styles.primary} href="/api/gtm/auth">{connected?"Reconnect":"Connect Google Tag Manager"}</a>}{connected&&status.canManage&&<button disabled={disconnecting} onClick={disconnect}>Disconnect</button>}</div>}</header>
 {!status&&<p>Checking access…</p>}{status&&!status.available&&<section className={styles.panel}>GTM is not available for this account yet.</section>}
 {status?.available&&<><div className={styles.notice}><AlertTriangle size={18}/> Workspace configuration only. Published versions and live event delivery are not verified.</div>
 {connected&&<section className={styles.panel}><div className={styles.filters}>{select("Account",a,v=>{A(v);C("");W("");SC([]);SW([])},accounts)}{select("Container",c,v=>{C(v);W("");SW([])},containers)}{select("GTM workspace",w,W,workspaces)}<button onClick={()=>refresh(n=>n+1)} disabled={busy}><RefreshCw size={15}/> Refresh</button></div></section>}
 {busy&&<p role="status">Loading Google Tag Manager data…</p>}{error&&<p role="alert" className={styles.notice}>{error}</p>}
 {data.tags&&<><div className={styles.metrics}>{[["Tags",data.tags.length,Tag],["Triggers",data.triggers.length,Layers],["Variables",data.variables.length,Code2],["Paused tags",data.tags.filter(t=>t.paused).length,AlertTriangle]].map(([label,value,Icon])=><div className={styles.panel} key={label}><Icon size={20}/><p>{label}</p><strong>{value}</strong></div>)}</div>
 <section className={styles.panel}><h2>Conversion configuration</h2><p>Explicit event names in active tags only; dynamic and custom implementations may not be detected.</p><div className={styles.metrics}>{data.conversions.map(r=><div className={styles.event} key={r.event}><h3>{r.event}</h3><strong>{r.candidates.length} explicit tags</strong><p>{r.recommendation}</p></div>)}</div></section>
 <section className={styles.panel}><div className={styles.tablehead}><div className={styles.actions}>{["tags","triggers","variables"].map(k=><button key={k} aria-pressed={tab===k} onClick={()=>{T(k);Q("")}}>{k} ({data[k].length})</button>)}</div><label className={styles.search}><Search size={16}/><input aria-label="Search configuration" placeholder="Search name or type" value={query} onChange={e=>Q(e.target.value)}/></label></div><div className={styles.scroll}><table><thead><tr><th>Name</th><th>Type</th>{tab==="tags"&&<th>Status</th>}</tr></thead><tbody>{rows.map((r,i)=><tr key={i}><td>{r.name}</td><td>{r.type}</td>{tab==="tags"&&<td>{r.paused?"Paused":"Not paused"}</td>}</tr>)}</tbody></table>{!rows.length&&<p>No matching records.</p>}</div></section>
 <section className={styles.panel}><h2>Configuration review</h2><p>Rule-based findings, not AI or confirmed tracking failures.</p>{data.issues.length?data.issues.map((r,i)=><div className={styles.finding} key={i}><strong>{r.tag}</strong><span>{r.message}</span></div>):<p>No findings from the limited checks.</p>}</section></>}
 </>}</main>;
}