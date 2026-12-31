export async function publishedVersion(account,container,token,fetchImpl=fetch){
 if(!/^\d+$/.test(account)||!/^\d+$/.test(container))throw Error("Invalid GTM selection");
 const url=new URL("https://tagmanager.googleapis.com/tagmanager/v2/accounts/"+account+"/containers/"+container+"/versions:live");
 const r=await fetchImpl(url,{method:"GET",headers:{Authorization:"Bearer "+token},redirect:"error",cache:"no-store",signal:AbortSignal.timeout(15000)});
 if(!r.ok) return {available:false,reason:r.status===404?"No accessible published version":"Published version unavailable"};
 const d=await r.json();
 if(!d.containerVersionId||["tag","trigger","variable"].some(k=>d[k]!==undefined&&!Array.isArray(d[k])))return {available:false,reason:"Invalid published version response"};
 return {available:true,id:d.containerVersionId,tags:d.tag||[],triggers:d.trigger||[],variables:d.variable||[]};
}
const platform=t=>({gaawe:"GA4",googtag:"Google tag",awct:"Google Ads",gclidw:"Google Ads",sp:"Google Ads"}[t.type]||"Unclassified");
const event=t=>(t.parameter||[]).find(p=>p.key==="eventName"&&typeof p.value==="string"&&!p.value.includes("{{"))?.value;
export function trackingAudit(tags){
 const active=tags.filter(t=>!t.paused),platforms=["GA4","Google Ads","Google tag","Meta","Snapchat","TikTok"].map(name=>({name,recognized:active.filter(t=>platform(t)===name).length,possible:active.filter(t=>platform(t)==="Unclassified"&&String(t.name).toLowerCase().includes(name.toLowerCase())).length}));
 const events=["view_item","add_to_cart","begin_checkout","purchase"].map(name=>({name,count:active.filter(t=>platform(t)==="GA4"&&event(t)===name).length}));
 const findings=[];
 for(const e of events){if(e.count===0)findings.push({priority:e.name==="purchase"?"High":"Medium",message:"No explicit active GA4 "+e.name+" tag detected",action:"Check dynamic event mapping, native integrations and Tag Assistant."});if(e.count>1)findings.push({priority:"High",message:"Multiple explicit GA4 "+e.name+" tags",action:"Compare destinations and firing conditions; duplication is not confirmed."});}
 const paused=tags.filter(t=>t.paused).length;
 if(paused)findings.push({priority:"Review",message:paused+" paused tags",action:"Confirm whether intentionally disabled before changing anything."});
 return {platforms,events,findings,coverage:Math.round(events.filter(e=>e.count>0).length/events.length*100)};
}
export function compareInventory(workspace,published){
 const diff={};
 for(const [key,id] of [["tags","tagId"],["triggers","triggerId"],["variables","variableId"]]){
 const a=new Map(workspace[key].filter(x=>x[id]).map(x=>[x[id],x])),b=new Map(published[key].filter(x=>x[id]).map(x=>[x[id],x]));
 diff[key]={workspaceOnly:[...a].filter(([k])=>!b.has(k)).map(([,v])=>v.name),publishedOnly:[...b].filter(([k])=>!a.has(k)).map(([,v])=>v.name),changed:[...a].filter(([k,v])=>b.has(k)&&v.fingerprint&&b.get(k).fingerprint&&v.fingerprint!==b.get(k).fingerprint).map(([,v])=>v.name)};
 }return diff;
}
