// Reads the building blocks of a campaign (current ads, audiences) and creates
// an approved campaign on Snapchat, Meta and TikTok. Writes are never retried:
// a write that fails in transit is reported as "unknown".

import { buildMetaGraphUrl } from "./metaApi.mjs";
import { buildTikTokApiUrl } from "./tiktokApi.mjs";
import { SpecError, metaBodies, snapBodies, tiktokBodies } from "./campaignSpec.mjs";

const SNAP = "https://adsapi.snapchat.com/v1";
const MAX_ASSETS = 60;

export class PlatformError extends Error {
  constructor(message, { unknown = false } = {}) { super(message); this.unknown = unknown; }
}

// TikTok ids have 19 digits; as JSON numbers they would lose their last digits.
export function parseSafe(raw) {
  return JSON.parse(raw.replace(/"(?:[^"\\]|\\.)*"|(?<![\d.])-?\d{16,}(?![\d.eE])/g, (m) => (m[0] === '"' ? m : `"${m}"`)));
}

async function call({ method, url, headers, body, fetchImpl, label }) {
  const write = method !== "GET";
  let res; let raw;
  try {
    res = await fetchImpl(url, {
      method, cache: "no-store", headers: { ...headers, ...(body ? { "Content-Type": "application/json" } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(25_000)
    });
    raw = await res.text();
  } catch (e) { throw new PlatformError(`${label}: no answer (${e?.name || "network error"})`, { unknown: write }); }
  let data = null;
  try { data = parseSafe(raw); } catch { /* not JSON */ }
  // A gateway error on a write may still have created the item.
  if (!data || res.status >= 500) throw new PlatformError(`${label}: HTTP ${res.status}`, { unknown: write });
  return { ok: res.ok, status: res.status, data };
}

const short = (v) => String(v || "").slice(0, 400);
const bareUrls = (assets) => [...new Set(assets.map((a) => a.url).filter(Boolean))];

// ---- Snapchat ---------------------------------------------------------------

const snapSingular = { campaigns: "campaign", adsquads: "adsquad", ads: "ad", creatives: "creative", segments: "segment", media: "media" };

async function snapCall({ method = "GET", path, token, body, fetchImpl }) {
  const url = path.startsWith("https://") ? path : `${SNAP}${path}`;
  if (new URL(url).origin !== new URL(SNAP).origin) throw new PlatformError("Snapchat returned an untrusted page link");
  const r = await call({ method, url, headers: { Authorization: `Bearer ${token}` }, body, fetchImpl, label: "Snapchat" });
  if (!r.ok || (r.data.request_status && r.data.request_status !== "SUCCESS" && !Object.keys(snapSingular).some((k) => r.data[k]))) throw new PlatformError(`Snapchat refused: ${short(r.data.debug_message || r.data.display_message || `HTTP ${r.status}`)}`);
  return r.data;
}

async function snapList(kind, path, ctx, maxPages = 10) {
  const rows = [];
  let next = `${path}?limit=1000`;
  for (let i = 0; next && i < maxPages; i++) {
    const data = await snapCall({ ...ctx, path: next });
    rows.push(...(data[kind] || []).map((r) => r[snapSingular[kind]]).filter(Boolean));
    next = data.paging?.next_link || "";
  }
  return rows;
}

async function snapCreate(kind, path, item, ctx) {
  const data = await snapCall({ ...ctx, method: "POST", path, body: { [kind]: [item] } });
  const row = data[kind]?.[0];
  if (!row || (row.sub_request_status && row.sub_request_status !== "SUCCESS")) throw new PlatformError(`Snapchat refused: ${short(row?.sub_request_error_reason || row?.error_message || "no result")}`);
  const made = row[snapSingular[kind]];
  if (!made?.id) throw new PlatformError("Snapchat did not return the new id", { unknown: true });
  return made;
}

const snapchat = {
  async load({ accountId, ...ctx }) {
    const root = `/adaccounts/${encodeURIComponent(accountId)}`;
    const [campaigns, squads, ads, creatives, segments, media] = await Promise.all([
      snapList("campaigns", `${root}/campaigns`, ctx), snapList("adsquads", `${root}/adsquads`, ctx), snapList("ads", `${root}/ads`, ctx),
      snapList("creatives", `${root}/creatives`, ctx), snapList("segments", `${root}/segments`, ctx), snapList("media", `${root}/media`, ctx)
    ]);
    const by = (rows) => new Map(rows.map((r) => [r.id, r]));
    const C = by(campaigns); const G = by(squads); const K = by(creatives);
    const assets = [];
    for (const ad of ads) {
      const creative = K.get(ad.creative_id); const group = G.get(ad.ad_squad_id); const campaign = C.get(group?.campaign_id);
      const url = creative?.web_view_properties?.url || "";
      if (!campaign || creative?.type !== "WEB_VIEW" || !url) continue;
      assets.push({
        id: ad.id, name: ad.name, active: [ad, group, campaign].every((x) => x.status === "ACTIVE"), updated: ad.updated_at || "",
        headline: creative.headline || "", url, media_id: creative.top_snap_media_id, ad_type: ad.type, creative, group, campaign
      });
    }
    assets.sort((a, b) => Number(b.active) - Number(a.active) || b.updated.localeCompare(a.updated));
    // Uploaded videos without an ad yet borrow brand, profile and set-up from
    // the newest running purchase ad.
    const base = assets.find((a) => a.active && a.group.optimization_goal === "PIXEL_PURCHASE");
    const used = new Set(creatives.map((c) => c.top_snap_media_id));
    const fresh = !base ? [] : media.filter((m) => m.type === "VIDEO" && m.media_status === "READY" && !used.has(m.id))
      .sort((a, b) => String(b.created_at).localeCompare(String(a.created_at))).slice(0, 15)
      .map((m) => ({ ...base, id: `media.${m.id}`, name: String(m.name || m.id).replace(/\.(mp4|mov)$/i, ""), active: false, headline: "", media_id: m.id, isNewMedia: true }));
    return {
      assets: [...assets, ...fresh], campaignNames: campaigns.map((c) => c.name),
      audiences: segments.filter((s) => s.name && (s.status || "ACTIVE") === "ACTIVE").map((s) => ({ id: String(s.id), name: s.name }))
    };
  },
  bodies: snapBodies,
  campaign: (body, ctx) => snapCreate("campaigns", `/adaccounts/${encodeURIComponent(ctx.accountId)}/campaigns`, body, ctx).then((x) => x.id),
  group: (body, campaignId, ctx) => snapCreate("adsquads", `/campaigns/${encodeURIComponent(campaignId)}/adsquads`, { ...body, campaign_id: campaignId }, ctx).then((x) => x.id),
  async ad(ad, groupId, ctx) {
    let creativeId = ad.body.creative_id;
    if (ad.creative) creativeId = (await snapCreate("creatives", `/adaccounts/${encodeURIComponent(ctx.accountId)}/creatives`, ad.creative, ctx)).id;
    return (await snapCreate("ads", `/adsquads/${encodeURIComponent(groupId)}/ads`, { ...ad.body, creative_id: creativeId, ad_squad_id: groupId }, ctx)).id;
  },
  async status(campaignId, ctx) {
    const c = (await snapCall({ ...ctx, path: `/campaigns/${encodeURIComponent(campaignId)}` })).campaigns?.[0]?.campaign;
    return { name: c?.name, paused: c?.status === "PAUSED" };
  }
};

// ---- Meta -------------------------------------------------------------------

async function metaCall({ method = "GET", path, params, token, body, fetchImpl }) {
  const url = path.startsWith("https://") ? path : buildMetaGraphUrl(path, params);
  if (new URL(url).origin !== "https://graph.facebook.com") throw new PlatformError("Meta returned an untrusted page link");
  const r = await call({ method, url, headers: { Authorization: `Bearer ${token}` }, body, fetchImpl, label: "Meta" });
  if (!r.ok || r.data.error) throw new PlatformError(`Meta refused: ${short([r.data.error?.message, r.data.error?.error_user_title, r.data.error?.error_user_msg].filter(Boolean).join(" | ") || `HTTP ${r.status}`)}`);
  return r.data;
}

async function metaList(path, params, ctx, maxPages) {
  const rows = [];
  let next = path; let query = params;
  for (let i = 0; next && i < maxPages; i++) {
    const data = await metaCall({ ...ctx, path: next, params: query });
    rows.push(...(data.data || []));
    next = data.paging?.next || ""; query = undefined;
  }
  return rows;
}

async function metaCreate(path, body, ctx) {
  const data = await metaCall({ ...ctx, method: "POST", path, body });
  if (!data.id) throw new PlatformError("Meta did not return the new id", { unknown: true });
  return String(data.id);
}

function metaAsset(ad) {
  const c = ad.creative || {};
  const video = c.object_story_spec?.video_data; const link = c.object_story_spec?.link_data; const feed = c.asset_feed_spec;
  return {
    id: String(ad.id), name: ad.name, active: ad.effective_status === "ACTIVE", updated: ad.updated_time || "",
    headline: video?.title || link?.name || feed?.titles?.[0]?.text || c.title || "", text: video?.message || link?.message || feed?.bodies?.[0]?.text || c.body || "",
    url: video?.call_to_action?.value?.link || link?.link || feed?.link_urls?.[0]?.website_url || "",
    editable: Boolean((video || link) && !feed && !link?.child_attachments), creative: c, group: ad.adset || {}, campaign: ad.campaign || {}
  };
}

const meta = {
  async load({ accountId, ...ctx }) {
    const fields = "id,name,effective_status,updated_time,campaign{id,name},adset{id,name,optimization_goal,promoted_object,targeting,attribution_spec,destination_type}," +
      "creative{id,name,title,body,object_story_spec,asset_feed_spec,url_tags}";
    const [ads, audiences, campaigns] = await Promise.all([
      metaList(`${accountId}/ads`, { fields, limit: 50, effective_status: JSON.stringify(["ACTIVE", "PAUSED", "ADSET_PAUSED", "CAMPAIGN_PAUSED"]) }, ctx, 4),
      metaList(`${accountId}/customaudiences`, { fields: "id,name", limit: 200 }, ctx, 5),
      metaList(`${accountId}/campaigns`, { fields: "name", limit: 200 }, ctx, 5)
    ]);
    const assets = ads.map(metaAsset).filter((a) => a.url && a.creative.id)
      .sort((a, b) => Number(b.active) - Number(a.active) || b.updated.localeCompare(a.updated));
    return { assets, campaignNames: campaigns.map((c) => c.name), audiences: audiences.map((a) => ({ id: String(a.id), name: a.name })) };
  },
  bodies: metaBodies,
  campaign: (body, ctx) => metaCreate(`${ctx.accountId}/campaigns`, body, ctx),
  group: (body, campaignId, ctx) => metaCreate(`${ctx.accountId}/adsets`, { ...body, campaign_id: campaignId }, ctx),
  async ad(ad, groupId, ctx) {
    const creative = ad.creative ? { creative_id: await metaCreate(`${ctx.accountId}/adcreatives`, ad.creative, ctx) } : ad.body.creative;
    return metaCreate(`${ctx.accountId}/ads`, { ...ad.body, creative, adset_id: groupId }, ctx);
  },
  async status(campaignId, ctx) {
    const c = await metaCall({ ...ctx, path: campaignId, params: { fields: "name,status" } });
    return { name: c.name, paused: c.status === "PAUSED" };
  }
};

// ---- TikTok -----------------------------------------------------------------

async function tiktokCall({ method = "GET", path, params, token, body, fetchImpl }) {
  const r = await call({ method, url: buildTikTokApiUrl(path, params), headers: { "Access-Token": token }, body, fetchImpl, label: "TikTok" });
  if (!r.ok || String(r.data.code ?? "0") !== "0") throw new PlatformError(`TikTok refused: ${short(r.data.message || `HTTP ${r.status}`)}`);
  return r.data.data || {};
}

async function tiktokList(path, accountId, ctx, { filtering, maxPages = 5 } = {}) {
  const rows = [];
  for (let page = 1; page <= maxPages; page++) {
    const data = await tiktokCall({ ...ctx, path, params: { advertiser_id: accountId, page, page_size: 100, filtering } });
    rows.push(...(data.list || data.custom_audiences || []));
    if (page >= Number(data.page_info?.total_page || 1)) break;
  }
  return rows;
}

let requestCounter = 0;
async function tiktokCreate(path, body, key, ctx) {
  requestCounter = (requestCounter + 1) % 1000;
  const data = await tiktokCall({ ...ctx, method: "POST", path, body: { ...body, request_id: String(Date.now() * 1000 + requestCounter) } });
  if (!data[key]) throw new PlatformError("TikTok did not return the new id", { unknown: true });
  return String(data[key]);
}

const tiktok = {
  async load({ accountId, ...ctx }) {
    const [ads, groups, campaigns, audiences] = await Promise.all([
      tiktokList("smart_plus/ad/get", accountId, ctx), tiktokList("smart_plus/adgroup/get", accountId, ctx),
      tiktokList("smart_plus/campaign/get", accountId, ctx), tiktokList("dmp/custom_audience/list", accountId, ctx)
    ]);
    const G = new Map(groups.map((g) => [String(g.adgroup_id), g])); const C = new Map(campaigns.map((c) => [String(c.campaign_id), c]));
    const assets = [];
    for (const ad of ads) {
      const group = G.get(String(ad.adgroup_id)); const campaign = C.get(String(ad.campaign_id || group?.campaign_id));
      if (!group || !campaign) continue;
      const live = [ad, group, campaign].every((x) => x.operation_status === "ENABLE");
      for (const entry of ad.creative_list || []) {
        const creative = entry.creative_info || {};
        const file = creative.video_info?.video_id || creative.tiktok_item_id;
        if (creative.ad_format !== "SINGLE_VIDEO" || !file) continue;
        const own = String(creative.video_info?.file_name || "").replace(/(_[A-Za-z0-9]{8})?\.(mp4|mov)$/i, "").trim();
        assets.push({
          id: `${ad.smart_plus_ad_id}.${file}`, name: own || ad.ad_name, source_ad: ad.ad_name, active: live && (entry.material_operation_status || "ENABLE") === "ENABLE",
          updated: ad.modify_time || ad.create_time || "", text: ad.ad_text_list?.[0]?.ad_text || "", url: ad.landing_page_url_list?.[0]?.landing_page_url || "",
          creative, ad, group, campaign
        });
      }
    }
    assets.sort((a, b) => Number(b.active) - Number(a.active) || b.updated.localeCompare(a.updated));
    return {
      assets, campaignNames: campaigns.map((c) => c.campaign_name),
      audiences: audiences.filter((a) => a.is_valid !== false).map((a) => ({ id: String(a.audience_id || a.custom_audience_id), name: a.name }))
    };
  },
  bodies: tiktokBodies,
  campaign: (body, ctx) => tiktokCreate("smart_plus/campaign/create", body, "campaign_id", ctx),
  group: (body, campaignId, ctx) => tiktokCreate("smart_plus/adgroup/create", { ...body, campaign_id: campaignId }, "adgroup_id", ctx),
  ad: (ad, groupId, ctx) => tiktokCreate("smart_plus/ad/create", { ...ad.body, adgroup_id: groupId }, "smart_plus_ad_id", ctx),
  async status(campaignId, ctx) {
    const [c] = await tiktokList("smart_plus/campaign/get", ctx.accountId, ctx, { filtering: { campaign_ids: [campaignId] }, maxPages: 1 });
    return { name: c?.campaign_name, paused: c?.operation_status === "DISABLE" };
  }
};

const ADAPTERS = { snapchat, meta, tiktok };

// What the AI sees: enough to choose from, no raw platform fields.
export async function listAssets({ platform, accountId, token, fetchImpl = fetch }) {
  const data = await ADAPTERS[platform].load({ accountId, token, fetchImpl });
  return {
    ads: data.assets.slice(0, MAX_ASSETS).map((a) => ({
      asset_id: a.id, name: a.name, active: a.active, headline: a.headline || undefined, text: a.text || undefined, url: a.isNewMedia ? undefined : a.url,
      ...(a.isNewMedia ? { new_video: true } : { ad_set: a.group.name || a.group.adgroup_name, campaign: a.campaign.name || a.campaign.campaign_name }),
      ...(a.source_ad ? { ad: a.source_ad } : {}), ...(platform === "meta" ? { copy_can_change: a.editable } : {})
    })),
    ads_total: data.assets.length,
    audiences: data.audiences.slice(0, 200)
  };
}

// Turns a checked spec into the exact requests that will be sent. Reads only.
export async function preparePlan({ platform, accountId, spec, token, fetchImpl = fetch, now = new Date() }) {
  const data = await ADAPTERS[platform].load({ accountId, token, fetchImpl });
  if (data.campaignNames.some((n) => String(n || "").trim() === spec.name)) throw new SpecError(`A campaign named "${spec.name}" already exists in this account`);
  const byId = new Map(data.assets.map((a) => [a.id, a]));
  const people = new Map(data.audiences.map((a) => [a.id, a.name]));
  const sources = {};
  for (const g of spec.groups) {
    for (const a of g.ads) {
      const src = byId.get(a.asset_id);
      if (!src) throw new SpecError(`Ad ${a.asset_id} is not in this account`);
      if (src.isNewMedia && (!a.headline || !a.url)) throw new SpecError(`The new video "${src.name}" needs a headline and a url`);
      sources[a.asset_id] = src;
    }
    for (const x of [...g.audience_ids, ...g.exclude_audience_ids]) if (!people.has(x)) throw new SpecError(`Audience ${x} is not in this account`);
  }
  const plan = ADAPTERS[platform].bodies({ accountId, spec, sources, knownUrls: bareUrls(data.assets), now });
  const preview = {
    name: spec.name,
    ad_sets: spec.groups.map((g, i) => ({
      name: g.name, daily_budget: g.daily_budget, bid_strategy: g.bid_strategy, ...(g.bid ? { bid: g.bid } : {}), age_min: g.age_min, gender: g.gender,
      audiences: g.audience_ids.map((x) => people.get(x)), excluded: g.exclude_audience_ids.map((x) => people.get(x)),
      setup_copied_from: sources[g.ads[0].asset_id].group.name || sources[g.ads[0].asset_id].group.adgroup_name,
      ads: plan.groups[i].ads.map((a) => ({ name: a.body.name || a.body.ad_name, ...a.show }))
    }))
  };
  return { plan, preview };
}

// Sends an approved plan. `save(progress)` runs after every created item, so a
// crash still leaves a record. Stops at the first failed step.
export async function createCampaign({ platform, accountId, plan, token, save, fetchImpl = fetch }) {
  const adapter = ADAPTERS[platform];
  const ctx = { accountId, token, fetchImpl };
  const made = { campaign_id: null, ad_sets: [], ads: [] };
  const wanted = { ad_sets: plan.groups.length, ads: plan.groups.reduce((n, g) => n + g.ads.length, 0) };
  const fail = (e) => ({
    status: e.unknown ? "unknown" : made.campaign_id ? "partial" : "failed",
    error: `${e.message}${e.unknown ? " (not re-sent; check Ads Manager)" : ""}`, result: { ...made, wanted }
  });
  try {
    made.campaign_id = await adapter.campaign(plan.campaign, ctx);
    await save({ ...made, wanted });
    for (const g of plan.groups) {
      const groupId = await adapter.group(g.body, made.campaign_id, ctx);
      made.ad_sets.push({ id: groupId, name: g.body.name || g.body.adgroup_name });
      await save({ ...made, wanted });
      const results = await Promise.allSettled(g.ads.map((a) => adapter.ad(a, groupId, ctx)));
      results.forEach((r, i) => { if (r.status === "fulfilled") made.ads.push({ id: r.value, name: g.ads[i].body.name || g.ads[i].body.ad_name, ad_set_id: groupId }); });
      await save({ ...made, wanted });
      const bad = results.filter((r) => r.status === "rejected").map((r) => r.reason);
      if (bad.length) throw bad.find((e) => e.unknown) || bad[0];
    }
  } catch (e) { return fail(e); }
  // Read back: it must exist and be paused.
  let check;
  try { check = await adapter.status(made.campaign_id, ctx); } catch { check = null; }
  return {
    status: "created", error: null,
    result: { ...made, wanted, read_back: Boolean(check?.name), paused: check?.name ? check.paused : null }
  };
}
