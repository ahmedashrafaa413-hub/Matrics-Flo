import {NextResponse} from "next/server";
import {getActiveWorkspace} from "../../../../lib/workspace";
import {getPlatformConnection} from "../../../../lib/platformConnections";
import {gtmAllowed,GTM_ACCOUNT_ID} from "../../../../lib/gtmApi.mjs";
export const dynamic="force-dynamic";
export async function GET(request){
 try{
 const {user,workspace}=await getActiveWorkspace(request);
 if(!gtmAllowed(user))return NextResponse.json({available:false});
 const {connection}=await getPlatformConnection({request,provider:"gtm",accountId:GTM_ACCOUNT_ID,requireConnected:false});
 return NextResponse.json({available:true,connected:!!connection,canManage:["owner","admin"].includes(workspace.role)});
 }catch{return NextResponse.json({available:false},{status:401});}
}