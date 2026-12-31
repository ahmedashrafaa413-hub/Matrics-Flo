import test from "node:test";import assert from "node:assert/strict";import {gtmList,auditGtm,gtmConfiguration,GTM_SCOPE} from "../lib/gtmApi.mjs";
test("disabled by default",()=>assert.equal(gtmConfiguration({}).configured,false));
test("read only",()=>assert.ok(GTM_SCOPE.endsWith(".readonly")));
test("rejects arbitrary paths",async()=>assert.rejects(gtmList("https://evil.test","tag","x")));
test("pagination",async()=>{let n=0;const rows=await gtmList("accounts","account","x",async(url,opts)=>{assert.equal(opts.method,"GET");assert.equal(url.hostname,"tagmanager.googleapis.com");return {ok:true,json:async()=>++n===1?{account:[1],nextPageToken:"next"}:{account:[2]}}});assert.deepEqual(rows,[1,2]);});
test("paused tag review",()=>assert.equal(auditGtm([{name:"a",paused:true,firingTriggerId:["1"]}],[{triggerId:"1"}])[0].message,"Paused tag"));
