import { NextResponse } from "next/server";
import { getActiveWorkspaceContext } from "../../../../lib/platformConnections";
import { discoverCrmTools } from "../../../../lib/crmSalesMcp.mjs";

export const dynamic = "force-dynamic";
export const maxDuration = 60;
export async function POST(request) {
  const reply = (body, status=200) => NextResponse.json(body, {status, headers:{"Cache-Control":"no-store"}});
  let stage = "workspace";
  try {
    const {workspace} = await getActiveWorkspaceContext(request);
    if (workspace.role !== "owner") return reply({success:false,error:"Owner access required"},403);
    const origin = request.headers.get("origin");
    if (origin && origin !== new URL(request.url).origin) return reply({success:false,error:"Invalid origin"},403);
    stage = "request";
    const body = await request.json();
    if (typeof body.endpoint !== "string" || body.endpoint.length > 512) return reply({success:false,error:"Invalid endpoint"},400);
    stage = "mcp";
    const tools = await discoverCrmTools(body.endpoint);
    // Return only names; remote descriptions and schemas may contain sensitive text.
    return reply({success:true,tools:tools.map(t=>({name:t.name}))});
  } catch (error) {
    const message = String(error?.message || "");
    const safe = error?.status === 401 ? "Sign in required on this deployment" : error?.status === 403 ? "Select an authorized workspace" : /^(CRM HTTP \d{3}|CRM transport unavailable|Invalid CRM endpoint|Unsupported CRM protocol|CRM RPC failed: (initialize|tools\/list)|CRM tool list incomplete|Invalid CRM tool list|CRM response too large)$/.test(message) ? message : stage === "workspace" ? "Workspace authentication failed" : stage === "request" ? "Invalid request" : "CRM response could not be parsed";
    return reply({success:false,error:safe,stage},error?.status===401?401:error?.status===403?403:502);
  }
}
