"use client";
import {useState} from "react";
import {mediaBuyingOps,messageConsistency,adEfficiency,planDailyBudget} from "../../lib/optimizationEngine.mjs";
const ops=["tracking_verified","attribution_verified","budget_reviewed","naming_verified","creative_reviewed","account_access_verified"];
const message=["offer_matches","price_matches","product_matches","cta_matches","landing_page_matches"];
const field={padding:10,border:"1px solid var(--border)",borderRadius:8,background:"var(--bg)",color:"var(--text)",width:"100%"};
function Checklist({title,keys,scoreFn}) {
 const [checks,setChecks]=useState({});
 const result=scoreFn(checks);
 return <section style={{border:"1px solid var(--border)",borderRadius:12,padding:18}}><h2>{title}</h2><p>Score: {result.score??"—"} / 100 · Evidence: {Math.round(result.coverage*100)}%</p>{keys.map(k=><label key={k} style={{display:"grid",gridTemplateColumns:"1fr 120px",gap:8,marginBottom:8}}>{k.replaceAll("_"," ")}<select style={field} value={checks[k]===undefined?"":String(checks[k])} onChange={e=>setChecks(old=>({...old,[k]:e.target.value===""?undefined:e.target.value==="true"}))}><option value="">Unknown</option><option value="true">Verified</option><option value="false">Failed</option></select></label>)}</section>;
}
const parse=v=>v.trim()===""?null:Number(v);
export default function Intelligence(){
 const [values,setValues]=useState({spend:"",revenue:"",purchases:"",roas:"",cpa:"",monthlyRevenue:"",start:"",days:"30"});
 const [verified,setVerified]=useState(false);
 const inputs=(keys)=>keys.map(k=><label key={k}>{k}<input style={field} type={k==="start"?"date":"number"} min="0" step="any" value={values[k]} onChange={e=>setValues(old=>({...old,[k]:e.target.value}))}/></label>);
 const efficiency=adEfficiency({spend:parse(values.spend),revenue:parse(values.revenue),purchases:parse(values.purchases),currency:"SAR",data_status:verified?"complete":"partial"},{roas:parse(values.roas),cpa:parse(values.cpa),currency:"SAR"});
 const count=Number(values.days), start=new Date(values.start+"T00:00:00Z");
 const days=Number.isInteger(count)&&count>0&&count<=31&&Number.isFinite(start.getTime())?Array.from({length:count},(_,i)=>({date:new Date(start.getTime()+i*86400000).toISOString().slice(0,10),weight:1})):[];
 const plan=planDailyBudget({revenueTarget:parse(values.monthlyRevenue),targetRoas:parse(values.roas),days});
 return <main style={{padding:20,display:"grid",gap:18}}><h1>Marketing Intelligence</h1><p>Manual planning tools · SAR · Advisory only. Inputs are not saved or synchronized with ad platforms.</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(min(100%,320px),1fr))",gap:16}}><Checklist title="Media Buying Ops Score" keys={ops} scoreFn={mediaBuyingOps}/><Checklist title="Marketing Message Consistency" keys={message} scoreFn={messageConsistency}/></div><section style={{display:"grid",gap:10}}><h2>Ad Efficiency Score</h2><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}>{inputs(["spend","revenue","purchases","roas","cpa"])}</div><label><input type="checkbox" checked={verified} onChange={e=>setVerified(e.target.checked)}/> Data verified and complete, same attribution window</label><p>Score: {efficiency.score??"—"} · {efficiency.recommendation.replaceAll("_"," ")}</p></section><section><h2>Daily Budget Planner</h2><p>Equal daily weights; not a historical forecast. Uses target ROAS above.</p><div style={{display:"grid",gridTemplateColumns:"repeat(auto-fit,minmax(130px,1fr))",gap:10}}>{inputs(["monthlyRevenue","start","days"])}</div>{plan&&<><h3>Budget: {plan.budget.toFixed(2)} SAR</h3><div style={{overflowX:"auto"}}><table style={{width:"100%",textAlign:"start"}}><thead><tr><th>Date</th><th>Budget (SAR)</th><th>Revenue target (SAR)</th></tr></thead><tbody>{plan.days.map(d=><tr key={d.date}><td>{d.date}</td><td>{d.budget.toFixed(2)}</td><td>{d.revenueTarget.toFixed(2)}</td></tr>)}</tbody></table></div></>}</section></main>;
}
