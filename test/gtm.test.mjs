import test from "node:test";import assert from "node:assert/strict";import {gtmList,auditGtm,gtmConfiguration,GTM_SCOPE} from "../lib/gtmApi.mjs";
test("disabled by default",()=>assert.equal(gtmConfiguration({}).configured,false));
test("read only",()=>assert.ok(GTM_SCOPE.endsWith(".readonly")));
test("rejects arbitrary paths",async()=>assert.rejects(gtmList("https://evil.test","tag","x")));
test("pagination",async()=>{let n=0;const rows=await gtmList("accounts","account","x",async(url,opts)=>{assert.equal(opts.method,"GET");assert.equal(url.hostname,"tagmanager.googleapis.com");return {ok:true,json:async()=>++n===1?{account:[1],nextPageToken:"next"}:{account:[2]}}});assert.deepEqual(rows,[1,2]);});
test("paused tag review",()=>assert.equal(auditGtm([{name:"a",paused:true,firingTriggerId:["1"]}],[{triggerId:"1"}])[0].message,"Paused tag"));

import {gtmAllowed,conversionReview} from "../lib/gtmApi.mjs";
test("test access restricted",()=>{const env={GOOGLE_CLIENT_ID:"x",GOOGLE_CLIENT_SECRET:"x",GTM_REDIRECT_URI:"x",TOKEN_ENCRYPTION_KEY:"x",GTM_ENABLED:"true",GTM_TEST_USER_IDS:"owner"};assert.equal(gtmAllowed({id:"other"},env),false);assert.equal(gtmAllowed({id:"owner"},env),true);});
test("conversion evidence only explicit active event",()=>{const r=conversionReview([{name:"Purchase",parameter:[{key:"eventName",value:"purchase"}]},{name:"Paused",paused:true,parameter:[{key:"eventName",value:"purchase"}]}]);assert.deepEqual(r[0].candidates,["Purchase"]);assert.equal(r[1].candidates.length,0);});
