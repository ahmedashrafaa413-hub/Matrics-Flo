import test from "node:test";
import assert from "node:assert/strict";
import { createBlockReason, landingUrl, parseSpec, refreshStart } from "../lib/campaignSpec.mjs";
import { createCampaign, listAssets, parseSafe, preparePlan } from "../lib/campaignPlatforms.mjs";
import { fetchTikTokReport } from "../lib/tiktokApi.mjs";
import { presetRange } from "../lib/mcpDateRange.mjs";

const NOW = new Date("2026-12-22T19:00:00Z");
const spec = (group = {}, ad = {}) => ({
  name: "Test campaign",
  groups: [{ name: "Broad TC", daily_budget: 50, bid: 14, ads: [{ asset_id: "ad1", ...ad }], ...group }]
});

// A fake ad platform: GET answers from `reads`, writes are recorded.
function platform(reads, answer) {
  const writes = [];
  const fetchImpl = async (url, options) => {
    const path = new URL(url).pathname;
    if (options.method === "GET") {
      const key = Object.keys(reads).find((k) => path.endsWith(k));
      assert.ok(key, `unexpected read ${path}`);
      return Response.json(reads[key]);
    }
    const body = JSON.parse(options.body);
    writes.push({ path, body });
    const reply = answer(path, body, writes.length);
    if (reply instanceof Error) throw reply;
    return reply instanceof Response ? reply : Response.json(reply);
  };
  return { fetchImpl, writes };
}

const URL1 = "https://shop.example/p1?ts1={{campaign.id}}";
const snapReads = {
  "/campaigns": { campaigns: [{ campaign: { id: "c1", name: "Old", status: "ACTIVE", ad_account_id: "acc", objective_v2_properties: { objective_v2_type: "SALES" } } }] },
  "/adsquads": { adsquads: [{ adsquad: {
    id: "g1", name: "Winner", campaign_id: "c1", status: "ACTIVE", optimization_goal: "PIXEL_PURCHASE", pixel_id: "px", bid_strategy: "AUTO_BID", daily_budget_micro: 9e8,
    targeting: { geos: [{ country_code: "sa" }], regulated_content: false, interests: [{ category_id: ["x"] }], segments: [{ segment_id: ["old"], operation: "INCLUDE" }] }
  } }] },
  "/ads": { ads: [{ ad: { id: "ad1", name: "Video 1", ad_squad_id: "g1", creative_id: "k1", type: "REMOTE_WEBPAGE", status: "ACTIVE" } }] },
  "/creatives": { creatives: [{ creative: { id: "k1", type: "WEB_VIEW", headline: "Old headline", brand_name: "LORD", top_snap_media_id: "m1", web_view_properties: { url: URL1, block_preload: true } } }] },
  "/segments": { segments: [{ segment: { id: "111", name: "Buyers 30D", status: "ACTIVE" } }] },
  "/media": { media: [{ media: { id: "m1", type: "VIDEO", media_status: "READY" } }, { media: { id: "m2", name: "New video.mp4", type: "VIDEO", media_status: "READY" } }] }
};
const snapAnswer = (path, body) => {
  const kind = Object.keys(body)[0];
  const one = kind === "ads" ? "ad" : kind.slice(0, -1);
  return { request_status: "SUCCESS", [kind]: [{ sub_request_status: "SUCCESS", [one]: { ...body[kind][0], id: `new-${one}` } }] };
};
const args = (platformName, accountId, fetchImpl) => ({ platform: platformName, accountId, token: "t", fetchImpl });
const prepare = (p, accountId, input, fetchImpl) => preparePlan({ ...args(p, accountId, fetchImpl), spec: parseSpec(p, input), now: NOW });

test("creation is off until the account is listed and a PIN exists", () => {
  const env = { CAMPAIGN_CREATE_ACCOUNTS: "snapchat:acc, meta:act_1" };
  const check = (over) => createBlockReason({ platform: "snapchat", accountId: "acc", env, pinConfigured: true, ...over });
  assert.equal(check({}), null);
  assert.match(check({ env: {} }), /switched off/);
  assert.match(check({ pinConfigured: false }), /PIN/);
  assert.match(check({ accountId: "other" }), /not in CAMPAIGN_CREATE_ACCOUNTS/);
  assert.match(check({ platform: "tiktok" }), /not in/);
  assert.match(check({ env: { CAMPAIGN_CREATE_ACCOUNTS: "all" } }), /invalid entry/);
});

test("the spec refuses anything outside the owner's rules", () => {
  assert.equal(parseSpec("snapchat", spec()).groups[0].gender, "MALE");
  const bad = [
    [spec({ daily_budget: 61 }), /daily_budget/], [spec({ daily_budget: "50" }), /daily_budget/], [spec({ bid: 41 }), /bid/], [spec({ bid: undefined }), /bid/],
    [spec({ bid_strategy: "AUTO_BID" }), /Auto Bid/], [spec({ status: "ACTIVE" }), /unknown fields: status/], [spec({ ads: [] }), /1-4 ads/],
    [spec({ ads: Array.from({ length: 5 }, (_, i) => ({ asset_id: `a${i}` })) }), /1-4 ads/], [spec({}, { headline: "x".repeat(35) }), /headline/],
    [spec({ audience_ids: ["1"], exclude_audience_ids: ["1"] }), /same audience/], [{ ...spec(), budget: 5 }, /unknown fields/], [{ name: "x", groups: [] }, /1-3/], [null, /object/]
  ];
  for (const [input, message] of bad) assert.throws(() => parseSpec("snapchat", input), message);
  assert.throws(() => parseSpec("meta", spec()), /without a bid/);
  assert.throws(() => parseSpec("tiktok", spec({ daily_budget: 50, bid: 50 })), /daily_budget/);
  assert.throws(() => parseSpec("google", spec()), /platform/);
});

test("a landing page must be one the account already uses; tracking is kept", () => {
  const known = [URL1, "https://shop.example/p2?x=1"];
  assert.equal(landingUrl(URL1, "https://shop.example/p2", known), "https://shop.example/p2?ts1={{campaign.id}}");
  assert.equal(landingUrl(URL1, undefined, known), URL1);
  for (const url of ["https://evil.example/p2", "http://shop.example/p2", "https://shop.example/p3", "https://a@shop.example/p2", "nope"]) assert.throws(() => landingUrl(URL1, url, known));
});

test("Snapchat: copies the set-up, never old targeting or Auto Bid, all paused", async () => {
  const { fetchImpl, writes } = platform(snapReads, snapAnswer);
  const { plan, preview } = await prepare("snapchat", "acc", spec({ exclude_audience_ids: ["111"] }, { headline: "خصم 20% بكود X" }), fetchImpl);
  assert.equal(writes.length, 0);
  assert.deepEqual(preview.ad_sets[0].excluded, ["Buyers 30D"]);
  const done = await createCampaign({ ...args("snapchat", "acc", fetchImpl), plan: refreshStart("snapchat", plan, new Date("2026-12-23T00:00:00Z")), save: async () => {} });
  assert.equal(done.result.ads.length, 1);
  const [campaign, squad, creative, ad] = writes.map((w) => Object.values(w.body)[0][0]);
  assert.equal(campaign.objective_v2_properties.objective_v2_type, "SALES");
  assert.deepEqual([campaign.status, squad.status, ad.status], ["PAUSED", "PAUSED", "PAUSED"]);
  assert.deepEqual([squad.daily_budget_micro, squad.bid_micro, squad.bid_strategy, squad.pixel_id, squad.campaign_id], [5e7, 14e6, "TARGET_COST", "px", "new-campaign"]);
  assert.equal(squad.start_time, "2026-12-23T00:00:00.000Z");
  assert.deepEqual(squad.targeting, { geos: [{ country_code: "sa" }], regulated_content: false, demographics: [{ min_age: "18", gender: "MALE" }], segments: [{ segment_id: ["111"], operation: "EXCLUDE" }] });
  assert.deepEqual([creative.headline, creative.top_snap_media_id, creative.web_view_properties.url], ["خصم 20% بكود X", "m1", URL1]);
  assert.deepEqual([ad.creative_id, ad.ad_squad_id], ["new-creative", "new-adsquad"]);
});

test("Snapchat: an unused video becomes a new creative and needs its own copy", async () => {
  const { fetchImpl } = platform(snapReads, snapAnswer);
  const { ads } = await listAssets(args("snapchat", "acc", fetchImpl));
  assert.deepEqual(ads.map((a) => a.asset_id), ["ad1", "media.m2"]);
  await assert.rejects(prepare("snapchat", "acc", spec({}, { asset_id: "media.m2" }), fetchImpl), /needs a headline and a url/);
  const { plan } = await prepare("snapchat", "acc", spec({}, { asset_id: "media.m2", headline: "H", url: "https://shop.example/p1" }), fetchImpl);
  const [ad] = plan.groups[0].ads;
  assert.deepEqual([ad.creative.top_snap_media_id, ad.creative.name, ad.body.name], ["m2", "New video", "New video"]);
});

test("unknown ads, unknown audiences and a used name are refused", async () => {
  const { fetchImpl } = platform(snapReads, snapAnswer);
  await assert.rejects(prepare("snapchat", "acc", spec({}, { asset_id: "zzz" }), fetchImpl), /not in this account/);
  await assert.rejects(prepare("snapchat", "acc", spec({ audience_ids: ["999"] }), fetchImpl), /Audience 999/);
  await assert.rejects(prepare("snapchat", "acc", { ...spec(), name: "Old" }, fetchImpl), /already exists/);
});

test("a failed step stops the run, is never re-sent, and says what exists", async () => {
  const run = async (answer) => {
    const p = platform(snapReads, answer);
    const { plan } = await prepare("snapchat", "acc", spec(), p.fetchImpl);
    const saved = [];
    const done = await createCampaign({ ...args("snapchat", "acc", p.fetchImpl), plan, save: async (r) => saved.push(structuredClone(r)) });
    return { done, saved, writes: p.writes.length };
  };
  const refuse = () => Response.json({ request_status: "ERROR", debug_message: "bad" }, { status: 400 });
  const at = (step, reply) => (path, body, n) => (n === step ? reply() : snapAnswer(path, body));
  let r = await run(at(1, refuse));
  assert.deepEqual([r.done.status, r.writes], ["failed", 1]);
  r = await run(at(2, refuse));
  assert.deepEqual([r.done.status, r.done.result.campaign_id, r.writes, r.saved.length], ["partial", "new-campaign", 2, 1]);
  r = await run(at(2, () => new Error("socket closed")));
  assert.deepEqual([r.done.status, r.writes], ["unknown", 2]);
  r = await run(at(1, () => new Response("bad gateway", { status: 502 })));
  assert.deepEqual([r.done.status, r.writes], ["unknown", 1]);
});

const metaAd = (creative) => ({
  id: "ad1", name: "Meta ad", effective_status: "ACTIVE", campaign: { id: "c1", name: "Old" },
  adset: { id: "g1", name: "Winner", optimization_goal: "OFFSITE_CONVERSIONS", promoted_object: { pixel_id: "px", custom_event_type: "PURCHASE" }, attribution_spec: [{ event_type: "CLICK_THROUGH", window_days: 7 }],
    targeting: { geo_locations: { countries: ["SA"] }, flexible_spec: [{ interests: [] }], custom_audiences: [{ id: "9" }] } },
  creative
});
const story = { page_id: "p", video_data: { video_id: "v", title: "Old", message: "Old text", image_hash: "h", image_url: "https://cdn/x.jpg", call_to_action: { type: "SHOP_NOW", value: { link: "https://shop.example/p1" } } } };
const metaReads = (creative) => ({ "/ads": { data: [metaAd(creative)] }, "/customaudiences": { data: [{ id: "77", name: "Buyers 7D" }] }, "/campaigns": { data: [{ name: "Old" }] }, "/new1": { name: "Test campaign", status: "PAUSED" } });

test("Meta: paused sales campaign, set-up copied, Advantage audience off", async () => {
  const { fetchImpl, writes } = platform(metaReads({ id: "k1", object_story_spec: story, url_tags: "tm1={{campaign.id}}" }), (path, body, n) => ({ id: `new${n}` }));
  const { plan } = await prepare("meta", "act_1", spec({ bid: undefined, exclude_audience_ids: ["77"] }, { headline: "New", text: "نص جديد" }), fetchImpl);
  const done = await createCampaign({ ...args("meta", "act_1", fetchImpl), plan, save: async () => {} });
  assert.deepEqual([done.status, done.result.paused, done.result.read_back], ["created", true, true]);
  const [campaign, adset, creative, ad] = writes.map((w) => w.body);
  assert.deepEqual([campaign.objective, campaign.status, campaign.special_ad_categories], ["OUTCOME_SALES", "PAUSED", []]);
  assert.deepEqual([adset.status, adset.daily_budget, adset.campaign_id], ["PAUSED", 5000, "new1"]);
  assert.deepEqual(adset.targeting, { geo_locations: { countries: ["SA"] }, age_min: 18, age_max: 65, genders: [1], excluded_custom_audiences: [{ id: "77" }], targeting_automation: { advantage_audience: 0 } });
  assert.deepEqual([creative.object_story_spec.video_data.title, creative.object_story_spec.video_data.message, creative.object_story_spec.video_data.image_url, creative.url_tags], ["New", "نص جديد", undefined, "tm1={{campaign.id}}"]);
  assert.deepEqual([ad.creative, ad.adset_id, ad.status], [{ creative_id: "new3" }, "new2", "PAUSED"]);
});

test("Meta: manual placements of the source ad set are kept", async () => {
  const placements = { publisher_platforms: ["instagram"], instagram_positions: ["story"], device_platforms: ["mobile"] };
  const reads = metaReads({ id: "k1", object_story_spec: story });
  Object.assign(reads["/ads"].data[0].adset.targeting, placements);
  const { plan } = await prepare("meta", "act_1", spec({ bid: undefined }), platform(reads, () => ({})).fetchImpl);
  const { publisher_platforms, instagram_positions, device_platforms } = plan.groups[0].body.targeting;
  assert.deepEqual({ publisher_platforms, instagram_positions, device_platforms }, placements);
});

test("Meta: a flexible ad is reused as it is, or refused when its copy changes", async () => {
  const { fetchImpl } = platform(metaReads({ id: "k1", asset_feed_spec: { link_urls: [{ website_url: "https://shop.example/p1" }], titles: [{ text: "T" }] } }), () => ({}));
  const { plan } = await prepare("meta", "act_1", spec({ bid: undefined }), fetchImpl);
  assert.deepEqual(plan.groups[0].ads[0].body.creative, { creative_id: "k1" });
  await assert.rejects(prepare("meta", "act_1", spec({ bid: undefined }, { text: "new" }), fetchImpl), /only be reused as it is/);
});

const tt = (list) => ({ code: 0, data: { list, page_info: { total_page: 1 } } });
const tiktokReads = {
  "/smart_plus/campaign/get/": tt([{ campaign_id: "c1", campaign_name: "Test campaign old", objective_type: "WEB_CONVERSIONS", catalog_enabled: true, catalog_type: "ECOMMERCE", operation_status: "ENABLE" }]),
  "/smart_plus/adgroup/get/": tt([{ adgroup_id: "g1", campaign_id: "c1", adgroup_name: "Winner", operation_status: "ENABLE", optimization_goal: "CONVERT", billing_event: "OCPM", pixel_id: "px", optimization_event: "SHOPPING", promotion_type: "WEBSITE", placements: ["PLACEMENT_TIKTOK"], catalog_id: "cat", targeting_spec: { location_ids: ["102358"], smart_audience_enabled: true, interest_category_ids: ["1"] } }]),
  "/smart_plus/ad/get/": tt([{ smart_plus_ad_id: "a1", adgroup_id: "g1", campaign_id: "c1", ad_name: "Ad", operation_status: "ENABLE", ad_text_list: [{ ad_text: "Old" }], landing_page_url_list: [{ landing_page_url: "https://shop.example/p1" }], call_to_action_list: [{ call_to_action: "SHOP_NOW" }],
    ad_configuration: { product_specific_type: "ALL", creative_auto_add_toggle: true, dark_post_status: "OFF" },
    creative_list: [{ creative_info: { ad_format: "SINGLE_VIDEO", video_info: { video_id: "v1", file_name: "Hook 3.mp4" }, image_info: [{ web_uri: "cover" }], identity_id: "i", identity_type: "TT_USER", material_name: "x" } }] }]),
  "/dmp/custom_audience/list/": tt([{ audience_id: "55", name: "Buyers 30D" }])
};
const ttSpec = spec({ daily_budget: 200, bid: 52, age_min: 25, exclude_audience_ids: ["55"] }, { asset_id: "a1.v1", text: "كابشن" });

test("TikTok: disabled Smart+ campaign with manual audience and Target Cost", async () => {
  const keys = { campaign: "campaign_id", adgroup: "adgroup_id", ad: "smart_plus_ad_id" };
  const { fetchImpl, writes } = platform(tiktokReads, (path) => { const k = path.split("/").at(-3); return { code: 0, data: { [keys[k]]: `new-${k}` } }; });
  const { plan, preview } = await prepare("tiktok", "7", ttSpec, fetchImpl);
  assert.equal(preview.ad_sets[0].ads[0].name, "Hook 3");
  const done = await createCampaign({ ...args("tiktok", "7", fetchImpl), plan: refreshStart("tiktok", plan, NOW), save: async () => {} });
  assert.equal(done.status, "created");
  const [campaign, group, ad] = writes.map((w) => w.body);
  assert.deepEqual([campaign.operation_status, group.operation_status, ad.operation_status], ["DISABLE", "DISABLE", "DISABLE"]);
  assert.deepEqual([campaign.budget_optimize_on, campaign.catalog_enabled], [false, true]);
  assert.deepEqual(group.targeting_spec, { location_ids: ["102358"], age_groups: ["AGE_25_34", "AGE_35_44", "AGE_45_54", "AGE_55_100"], gender: "GENDER_MALE", excluded_audience_ids: ["55"] });
  assert.deepEqual([group.budget, group.conversion_bid_price, group.bid_type, group.schedule_start_time, group.catalog_id], [200, 52, "BID_TYPE_CUSTOM", "2026-12-22 19:15:00", "cat"]);
  assert.deepEqual(ad.creative_list, [{ creative_info: { ad_format: "SINGLE_VIDEO", video_info: { video_id: "v1", file_name: "Hook 3.mp4" }, image_info: [{ web_uri: "cover" }], identity_id: "i", identity_type: "TT_USER" } }]);
  assert.deepEqual([ad.ad_configuration.dark_post_status, ad.ad_configuration.creative_auto_add_toggle, ad.ad_text_list[0].ad_text], ["ON", false, "كابشن"]);
  const requestIds = writes.map((w) => w.body.request_id);
  assert.equal(new Set(requestIds).size, 3);
  assert.ok(requestIds.every((x) => /^\d+$/.test(x)));
});

test("TikTok: a source ad group that does not optimize for purchases is refused", async () => {
  const reads = structuredClone(tiktokReads);
  reads["/smart_plus/adgroup/get/"].data.list[0].optimization_event = "ON_WEB_CART";
  await assert.rejects(prepare("tiktok", "7", ttSpec, platform(reads, () => ({})).fetchImpl), /optimizes for ON_WEB_CART, not for purchases/);
});

test("TikTok: an error code in a 200 reply is a failure", async () => {
  const { fetchImpl } = platform(tiktokReads, () => ({ code: 40001, message: "No permission" }));
  const { plan } = await prepare("tiktok", "7", ttSpec, fetchImpl);
  const done = await createCampaign({ ...args("tiktok", "7", fetchImpl), plan, save: async () => {} });
  assert.equal(done.status, "failed");
  assert.match(done.error, /No permission/);
});

test("long ids survive JSON parsing; decimals and strings are untouched", () => {
  assert.deepEqual(parseSafe('{"id":1885088773990642123,"r":0.12345678901234567,"s":"a \\"1885088773990642123","n":5}'), { id: "1885088773990642123", r: 0.12345678901234567, s: 'a "1885088773990642123', n: 5 });
});

test("TikTok report reads every page of the current API version", async (t) => {
  const urls = [];
  t.mock.method(globalThis, "fetch", async (url) => {
    urls.push(new URL(url));
    return Response.json({ code: 0, data: { list: [{ dimensions: { adgroup_id: String(urls.length) }, metrics: { adgroup_name: "G", campaign_name: "C", spend: "10", complete_payment: "1", total_complete_payment_rate: "30" } }], page_info: { total_page: 2 } } });
  });
  const { rows, summary } = await fetchTikTokReport({ token: "t", advertiserId: "7", level: "adgroup", startDate: "2026-12-21", endDate: "2026-12-22" });
  assert.equal(urls.length, 2);
  assert.match(urls[0].pathname, /v1\.3/);
  assert.equal(urls[0].searchParams.get("advertiser_id"), "7");
  assert.deepEqual([rows[1].id, rows[1].campaign_name, summary.spend, summary.roas], ["2", "C", 20, 3]);
});

test("date presets are Riyadh calendar days", () => {
  const late = new Date("2026-12-22T22:00:00Z");
  assert.deepEqual(presetRange("today", late), { since: "2026-12-23", until: "2026-12-23" });
  assert.deepEqual(presetRange("last_7d", NOW), { since: "2026-12-16", until: "2026-12-22" });
});
