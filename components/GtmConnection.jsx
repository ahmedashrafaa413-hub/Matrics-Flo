"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
export function useGtmStatus(){
 const [status,setStatus]=useState(null);
 useEffect(()=>{const c=new AbortController();fetch("/api/gtm/status",{cache:"no-store",signal:c.signal}).then(r=>r.json()).then(d=>{if(!c.signal.aborted)setStatus(d)}).catch(()=>{});return()=>c.abort()},[]);
 return status;
}
export default function GtmConnection(){
 const s=useGtmStatus();if(!s?.available)return null;
 return <section className="dash-chart-card" style={{padding:24,marginBottom:14,display:"flex",justifyContent:"space-between",alignItems:"center",gap:16,flexWrap:"wrap"}}><div><h2>Google Tag Manager</h2><p style={{color:"var(--muted)"}}>Read-only tracking audit · {s.connected?"Connected":"Not connected"}</p></div><Link href="/gtm" style={{color:"var(--primary)",fontWeight:700}}>Manage integration →</Link></section>;
}