import {NextResponse} from "next/server";
import {getGtmConnection} from "../../../../lib/gtmConnection";
import {gtmAllowed,gtmList,auditGtm,conversionReview} from "../../../../lib/gtmApi.mjs";
import {publishedVersion,trackingAudit,compareInventory} from "../../../../lib/gtmAudit.mjs";
import {configurationHealth,validationChecklist} from "../../../../lib/gtmHealth.mjs";
export const dynamic="force-dynamic";
export async function GET(request){
 try{
 const {user,connection}=await getGtmConnection(request);
 if(!gtmAllowed(user))return NextResponse.json({error:"GTM test integration is not enabled for this user"},{status:403});
 if(!connection)return NextResponse.json({connected:false});
 const p=new URL(request.url).searchParams;
 const a=p.get("account"),c=p.get("container"),w=p.get("workspace");
 if([a,c,w].some(v=>v!==null&&!/^\d+$/.test(v))||(!a&&(c||w))||(!c&&w))return NextResponse.json({error:"Invalid selection"},{status:400});
 const list=(path,key)=>gtmList(path,key,connection.access_token);
 if(!a)return NextResponse.json({connected:true,accounts:(await list("accounts","account")).map(({accountId,name})=>({id:accountId,name}))});
 if(!c)return NextResponse.json({connected:true,containers:(await list("accounts/"+a+"/containers","container")).map(({containerId,name,publicId})=>({id:containerId,name,publicId}))});
 const base="accounts/"+a+"/containers/"+c+"/workspaces";
 if(!w)return NextResponse.json({connected:true,workspaces:(await list(base,"workspace")).map(({workspaceId,name})=>({id:workspaceId,name}))});
 const [tags,triggers,variables]=await Promise.all([list(base+"/"+w+"/tags","tag"),list(base+"/"+w+"/triggers","trigger"),list(base+"/"+w+"/variables","variable")]);
 const safe=rows=>rows.map(({name,type,paused})=>({name,type,paused:Boolean(paused)}));
 const live=await publishedVersion(a,c,connection.access_token).catch(()=>({available:false,reason:"Published version request failed"}));
 const published=live.available?{available:true,id:live.id,counts:{tags:live.tags.length,triggers:live.triggers.length,variables:live.variables.length},audit:trackingAudit(live.tags),diff:compareInventory({tags,triggers,variables},live)}:live;
 return NextResponse.json({health:configurationHealth(published.audit, published.available),validationChecklist,published,audit:trackingAudit(tags),connected:true,tags:safe(tags),triggers:safe(triggers),variables:safe(variables),issues:auditGtm(tags,triggers),conversions:conversionReview(tags)});
 }catch(e){return NextResponse.json({error:"Unable to retrieve GTM data; check access and API configuration"},{status:e.status||502});}
}
