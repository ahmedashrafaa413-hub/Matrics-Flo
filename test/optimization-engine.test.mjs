import test from "node:test";
import assert from "node:assert/strict";
import {adEfficiency,mediaBuyingOps,messageConsistency,planDailyBudget} from "../lib/optimizationEngine.mjs";
test("missing and partial data never trigger scaling",()=>{assert.equal(adEfficiency({},{}).score,null);assert.equal(adEfficiency({data_status:"partial",spend:100,revenue:500,purchases:5,currency:"SAR"},{roas:3,cpa:30,currency:"SAR"}).recommendation,"insufficient_data");});
test("verified efficient ad suggests review only",()=>assert.equal(adEfficiency({data_status:"complete",spend:100,revenue:400,purchases:5,currency:"SAR"},{roas:3,cpa:30,currency:"SAR"}).recommendation,"review_scale"));
test("unknown checks do not become failed checks",()=>{assert.equal(mediaBuyingOps({tracking_verified:true}).score,null);assert.equal(messageConsistency({offer_matches:true}).score,null);});
test("budget conserves cents",()=>{const p=planDailyBudget({revenueTarget:1000,targetRoas:3,days:[{date:"2026-12-27",weight:1},{date:"2026-12-28",weight:2}]});assert.equal(p.days.reduce((s,d)=>s+Math.round(d.budget*100),0),33333);});
