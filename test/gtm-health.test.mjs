import test from "node:test";import assert from "node:assert/strict";import {configurationHealth} from "../lib/gtmHealth.mjs";
const audit={events:["view_item","add_to_cart","begin_checkout","purchase"].map(name=>({name,count:1}))};
test("no published evidence no score",()=>assert.equal(configurationHealth(undefined,false).score,null));
test("all explicit checks pass",()=>assert.equal(configurationHealth(audit,true).score,100));
test("purchase weighted and multiple candidates not pass",()=>assert.equal(configurationHealth({events:audit.events.map(e=>e.name==="purchase"?{...e,count:2}:e)},true).score,60));
test("incomplete evidence no score",()=>assert.equal(configurationHealth({events:[]},true).score,null));
