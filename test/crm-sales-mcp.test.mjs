import test from "node:test";
import assert from "node:assert/strict";
import {discoverCrmTools} from "../lib/crmSalesMcp.mjs";
const endpoint = "https://crm.lord-men.com/mcp-sales/" + "a".repeat(48);
test("discovers tools without invoking any and preserves session", async () => {
  const methods=[];
  const tools=await discoverCrmTools(endpoint, async (url, opts) => {
    const req=JSON.parse(opts.body); methods.push(req.method);
    assert.equal(opts.redirect,"error");
    if(req.method==="initialize") return Response.json({jsonrpc:"2.0",id:req.id,result:{protocolVersion:"2025-03-26"}},{headers:{"Mcp-Session-Id":"test-session"}});
    assert.equal(opts.headers["Mcp-Session-Id"],"test-session");
    if(req.method==="notifications/initialized") return new Response(null,{status:202});
    return Response.json({jsonrpc:"2.0",id:req.id,result:{tools:[{name:"sales",inputSchema:{type:"object"}}]}});
  });
  assert.deepEqual(methods,["initialize","notifications/initialized","tools/list"]);
  assert.equal(tools[0].name,"sales");
});
test("rejects untrusted endpoints before fetch", async () => {
  await assert.rejects(discoverCrmTools("https://127.0.0.1/mcp-sales/a",()=>{throw Error("unexpected fetch")}), /Invalid CRM endpoint/);
});
