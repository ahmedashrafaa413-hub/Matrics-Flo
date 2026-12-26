"use client";
import { useState } from "react";

export default function CrmConnectPage() {
  const [endpoint,setEndpoint]=useState("");
  const [busy,setBusy]=useState(false);
  const [result,setResult]=useState(null);
  async function testConnection(event) {
    event.preventDefault();
    setBusy(true); setResult(null);
    try {
      const response=await fetch("/api/crm/discover",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({endpoint}),cache:"no-store"});
      const data=await response.json();
      setResult(data.success ? {success:true,tools:data.tools} : {success:false,error:data.error || "Connection failed"});
    } catch { setResult({success:false,error:"Connection test unavailable"}); }
    finally { setBusy(false); setEndpoint(""); }
  }
  return <main style={{maxWidth:640,margin:"40px auto",padding:24}}>
    <h1>CRM Sales Connection</h1>
    <p>Test Lord CRM access for your active workspace. This test does not save the endpoint or call sales tools.</p>
    <form onSubmit={testConnection}>
      <label htmlFor="crm-endpoint">MCP endpoint</label>
      <input id="crm-endpoint" type="password" autoComplete="off" required maxLength={512} value={endpoint} onChange={e=>setEndpoint(e.target.value)} style={{display:"block",width:"100%",padding:12,margin:"12px 0"}} />
      <button disabled={busy || !endpoint} type="submit">{busy?"Testing…":"Test connection"}</button>
    </form>
    {result && <section aria-live="polite" style={{marginTop:24}}>
      {result.success ? <><h2>Connection verified</h2><p>Discovered tools:</p><ul>{result.tools.map((t,i)=><li key={i}>{t.name}</li>)}</ul></> : <p role="alert">{result.error}</p>}
    </section>}
  </main>;
}
