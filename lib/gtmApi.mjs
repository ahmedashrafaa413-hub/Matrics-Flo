export { validateOAuthContext } from "./googleAdsApi.mjs";
export const GTM_SCOPE = "https://www.googleapis.com/auth/tagmanager.readonly";
export const GTM_ACCOUNT_ID = "gtm_default";
export function gtmConfiguration(env=process.env) {
 const missing=["GOOGLE_CLIENT_ID","GOOGLE_CLIENT_SECRET","GTM_REDIRECT_URI","TOKEN_ENCRYPTION_KEY","GTM_ENABLED"].filter(k=>!env[k]);
 return {configured: !missing.length && env.GTM_ENABLED==="true",missing};
}
export async function gtmList(path,key,token,fetchImpl=fetch){
 if(!/^(accounts|accounts\/\d+\/containers|accounts\/\d+\/containers\/\d+\/workspaces|accounts\/\d+\/containers\/\d+\/workspaces\/\d+\/(tags|triggers|variables))$/.test(path)) throw Error("Unsupported GTM path");
 let rows=[],pageToken="",seen=new Set();
 do {
 const url=new URL("https://tagmanager.googleapis.com/tagmanager/v2/"+path);
 if(pageToken)url.searchParams.set("pageToken",pageToken);
 const res=await fetchImpl(url,{method:"GET",headers:{Authorization:"Bearer "+token},cache:"no-store",redirect:"error",signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error("GTM API request failed");
 const data=await res.json();
 if(data[key]!==undefined&&!Array.isArray(data[key]))throw Error("Invalid GTM response");
 rows.push(...(data[key]||[]));pageToken=data.nextPageToken||"";
 if(pageToken&&(seen.has(pageToken)||seen.size>=19))throw Error("GTM pagination limit reached");
 seen.add(pageToken);
 }while(pageToken);
 return rows;
}
export function auditGtm(tags,triggers){
 const ids=new Set(triggers.map(t=>t.triggerId));
 return tags.flatMap(t=>{
 const issues=[];
 if(t.paused)issues.push("Paused tag");
 if(!t.firingTriggerId?.length)issues.push("No explicit firing trigger; review built-in triggers");
 if(t.firingTriggerId?.some(id=>!ids.has(id)))issues.push("Trigger not listed in workspace; may be built-in");
 return issues.map(message=>({tag:t.name,message}));
 });
}

export function gtmAllowed(user,env=process.env){
 return gtmConfiguration(env).configured && Boolean(user?.id) && (env.GTM_VERIFIED==="true" || (env.GTM_TEST_USER_IDS||"").split(",").map(s=>s.trim()).includes(user.id));
}
export function conversionReview(tags){
 const events=["purchase","add_to_cart","begin_checkout"];
 return events.map(event=>{
 const candidates=tags.filter(t=>!t.paused && (t.parameter||[]).some(p=>p.key==="eventName" && p.value===event));
 return {event,candidates:candidates.map(t=>t.name),recommendation:candidates.length?"Validate firing and payload in Tag Assistant.":"Review event mapping; dynamic variables or custom tags may implement this event."};
 });
}
