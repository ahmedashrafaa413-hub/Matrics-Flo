// Rules and request bodies for campaigns proposed through the MetricsFlo MCP
// server (Snapchat, Meta, TikTok). Pure functions only, so every rule is tested.
//
// Design (see docs/campaign-proposals.md):
//   * Off unless the ad account is listed in CAMPAIGN_CREATE_ACCOUNTS and the
//     approval PIN is configured.
//   * The AI sends a short spec that points at existing ads. The server copies
//     the creative, pixel, placements and location from them, so the AI never
//     sends raw platform fields.
//   * Everything is created PAUSED. Turning it on is a separate step.

import { adsquadCopy } from "./snapchatWritePolicy.mjs";

export const PLATFORMS = ["snapchat", "meta", "tiktok"];
export const MAX_GROUPS = 3;
export const MAX_ADS = 4;

// New ad set budgets follow the owner's $40-60 rule (TikTok: the same in SAR).
export const LIMITS = {
  snapchat: { currency: "USD", budget: [40, 60], bid: [1, 40], strategies: ["TARGET_COST", "LOWEST_COST_WITH_MAX_BID"], headline: 34 },
  meta: { currency: "USD", budget: [20, 60], bid: null, strategies: ["LOWEST_COST"], headline: 255 },
  tiktok: { currency: "SAR", budget: [150, 225], bid: [10, 80], strategies: ["TARGET_COST"], headline: null }
};
const TEXT_MAX = { meta: 2000, tiktok: 100 };
const AGES = [18, 25, 35, 45, 55];
const TIKTOK_AGES = ["AGE_18_24", "AGE_25_34", "AGE_35_44", "AGE_45_54", "AGE_55_100"];

export class SpecError extends Error {}

const CONTROL = /[\u0000-\u0008\u000b-\u001f\u007f]/;
const text = (value, name, max) => {
  const v = typeof value === "string" ? value.trim() : "";
  if (!v || v.length > max || CONTROL.test(v)) throw new SpecError(`${name} must be 1-${max} characters`);
  return v;
};
const id = (value, name) => {
  const v = typeof value === "string" ? value.trim() : "";
  if (!/^[A-Za-z0-9._-]{1,130}$/.test(v)) throw new SpecError(`Invalid ${name}`);
  return v;
};
const number = (value, name, [min, max]) => {
  const v = typeof value === "number" ? value : NaN;
  if (!Number.isFinite(v) || v < min || v > max) throw new SpecError(`${name} must be a number from ${min} to ${max}; got ${JSON.stringify(value)}`);
  return Math.round(v * 100) / 100;
};
const ids = (value, name) => {
  if (value === undefined) return [];
  if (!Array.isArray(value) || value.length > 10) throw new SpecError(`${name} must be a list of up to 10 ids`);
  return [...new Set(value.map((x) => id(x, name)))];
};
const onlyKeys = (object, keys, name) => {
  if (!object || typeof object !== "object" || Array.isArray(object)) throw new SpecError(`${name} must be an object`);
  const extra = Object.keys(object).filter((k) => !keys.includes(k));
  if (extra.length) throw new SpecError(`${name} has unknown fields: ${extra.join(", ")}`);
};

export function parseCreateAccounts(env = process.env) {
  const out = new Set();
  for (const raw of String(env.CAMPAIGN_CREATE_ACCOUNTS || "").split(",")) {
    const entry = raw.trim();
    if (!entry) continue;
    if (!/^(snapchat|meta|tiktok):[A-Za-z0-9_-]{1,64}$/.test(entry)) throw new Error("CAMPAIGN_CREATE_ACCOUNTS has an invalid entry; use platform:account_id, separated by commas");
    out.add(entry);
  }
  return out;
}

export function createBlockReason({ platform, accountId, env = process.env, pinConfigured }) {
  let accounts;
  try { accounts = parseCreateAccounts(env); } catch (e) { return e.message; }
  if (!accounts.size) return "Campaign creation is switched off. The owner can list accounts in CAMPAIGN_CREATE_ACCOUNTS.";
  if (!pinConfigured) return "The approval PIN is not configured.";
  if (platform && !accounts.has(`${platform}:${accountId}`)) return `${platform} account ${accountId} is not in CAMPAIGN_CREATE_ACCOUNTS.`;
  return null;
}

// Checks the AI's spec and returns a clean copy. Throws SpecError.
export function parseSpec(platform, input) {
  const limits = LIMITS[platform];
  if (!limits) throw new SpecError(`platform must be one of ${PLATFORMS.join(", ")}`);
  onlyKeys(input, ["name", "groups"], "The campaign");
  if (!Array.isArray(input.groups) || !input.groups.length || input.groups.length > MAX_GROUPS) throw new SpecError(`groups must hold 1-${MAX_GROUPS} ad sets`);
  const spec = { name: text(input.name, "Campaign name", 200), groups: [] };
  for (const g of input.groups) {
    onlyKeys(g, ["name", "daily_budget", "bid_strategy", "bid", "audience_ids", "exclude_audience_ids", "age_min", "gender", "ads"], "An ad set");
    const name = text(g.name, "Ad set name", 200);
    const strategy = g.bid_strategy === undefined ? limits.strategies[0] : g.bid_strategy;
    if (!limits.strategies.includes(strategy)) throw new SpecError(`bid_strategy on ${platform} must be ${limits.strategies.join(" or ")} (Auto Bid is not allowed on Snapchat)`);
    if (!limits.bid && g.bid !== undefined) throw new SpecError(`${platform} ad sets are created on lowest cost, without a bid`);
    const include = ids(g.audience_ids, "audience_ids");
    const exclude = ids(g.exclude_audience_ids, "exclude_audience_ids");
    if (include.some((x) => exclude.includes(x))) throw new SpecError(`Ad set "${name}" includes and excludes the same audience`);
    const ageMin = g.age_min === undefined ? 18 : g.age_min;
    if (!AGES.includes(ageMin)) throw new SpecError(`age_min must be one of ${AGES.join(", ")}`);
    const gender = g.gender === undefined ? "MALE" : g.gender;
    if (!["MALE", "FEMALE", "ALL"].includes(gender)) throw new SpecError("gender must be MALE, FEMALE or ALL");
    if (!Array.isArray(g.ads) || !g.ads.length || g.ads.length > MAX_ADS) throw new SpecError(`Ad set "${name}" needs 1-${MAX_ADS} ads`);
    const ads = g.ads.map((a) => {
      onlyKeys(a, ["asset_id", "name", "headline", "text", "url"], "An ad");
      const ad = { asset_id: id(a.asset_id, "asset_id") };
      if (a.name !== undefined) ad.name = text(a.name, "Ad name", 200);
      if (a.headline !== undefined) {
        if (!limits.headline) throw new SpecError(`${platform} ads have no headline; use text`);
        ad.headline = text(a.headline, "headline", limits.headline);
      }
      if (a.text !== undefined) {
        if (!TEXT_MAX[platform]) throw new SpecError(`${platform} ads have no text; use headline`);
        ad.text = text(a.text, "text", TEXT_MAX[platform]);
      }
      if (a.url !== undefined) ad.url = text(a.url, "url", 500);
      return ad;
    });
    if (new Set(ads.map((a) => a.asset_id)).size !== ads.length) throw new SpecError(`Ad set "${name}" uses the same ad twice`);
    spec.groups.push({
      name, daily_budget: number(g.daily_budget, `daily_budget of "${name}" (${limits.currency})`, limits.budget), bid_strategy: strategy,
      ...(limits.bid ? { bid: number(g.bid, `bid of "${name}" (${limits.currency})`, limits.bid) } : {}),
      audience_ids: include, exclude_audience_ids: exclude, age_min: ageMin, gender, ads
    });
  }
  if (new Set(spec.groups.map((g) => g.name)).size !== spec.groups.length) throw new SpecError("Ad set names must differ");
  return spec;
}

// A new landing page must be a page the account already advertises, on the same
// host as the source ad. The source ad's tracking parameters are kept.
export function landingUrl(sourceUrl, wanted, knownUrls) {
  if (!wanted) return sourceUrl;
  const bare = (u) => String(u).split(/[?#]/)[0].replace(/\/+$/, "");
  let next; let source;
  try { next = new URL(wanted); source = new URL(sourceUrl); } catch { throw new SpecError(`Invalid landing page: ${wanted}`); }
  if (next.protocol !== "https:" || next.username || next.port || next.hostname.replace(/^www\./, "") !== source.hostname.replace(/^www\./, "")) throw new SpecError(`The landing page must be an https page on ${source.hostname}`);
  if (!knownUrls.some((u) => bare(u) === bare(wanted))) throw new SpecError(`${bare(wanted)} is not a landing page of any current ad in this account`);
  const query = String(sourceUrl).split("#")[0].split("?").slice(1).join("?");
  return bare(wanted) + (query ? `?${query}` : "");
}

const pick = (source, keys) => {
  const out = {};
  for (const k of keys) {
    const v = source?.[k];
    if (v === undefined || v === null || v === "" || v === "UNSET" || (Array.isArray(v) && !v.length)) continue;
    out[k] = JSON.parse(JSON.stringify(v));
  }
  return out;
};

// ---- Snapchat ---------------------------------------------------------------

const SNAP_CREATIVE = ["type", "shareable", "headline", "brand_name", "call_to_action", "top_snap_media_id", "top_snap_crop_position", "web_view_properties", "profile_properties"];

export function snapBodies({ accountId, spec, sources, knownUrls, now = new Date() }) {
  const template = sources[spec.groups[0].ads[0].asset_id];
  const campaign = {
    ...pick(template.campaign, ["objective", "objective_v2_properties", "buy_model"]),
    name: spec.name, ad_account_id: accountId, status: "PAUSED", start_time: now.toISOString()
  };
  const groups = spec.groups.map((g) => {
    const base = sources[g.ads[0].asset_id].group;
    if (base.optimization_goal !== "PIXEL_PURCHASE") throw new SpecError(`"${base.name}" does not optimize for purchases (${base.optimization_goal || "unknown"}); start the ad set with an ad from a purchase ad set`);
    const body = adsquadCopy(base, { name: g.name, dailyBudget: g.daily_budget, bid: g.bid, bidStrategy: g.bid_strategy, now });
    delete body.campaign_id;
    delete body.end_time;
    const person = { min_age: String(g.age_min), ...(g.gender === "ALL" ? {} : { gender: g.gender }) };
    const segments = [];
    if (g.audience_ids.length) segments.push({ segment_id: g.audience_ids, operation: "INCLUDE" });
    if (g.exclude_audience_ids.length) segments.push({ segment_id: g.exclude_audience_ids, operation: "EXCLUDE" });
    body.targeting = {
      ...pick(base.targeting, ["regulated_content", "geos", "enable_targeting_expansion", "auto_expansion_options"]),
      demographics: [person], ...(segments.length ? { segments } : {})
    };
    if (!body.targeting.geos) throw new SpecError(`"${base.name}" has no country targeting to copy`);
    return {
      body,
      ads: g.ads.map((a) => {
        const src = sources[a.asset_id];
        const url = landingUrl(src.url, a.url, knownUrls);
        const changed = (a.headline && a.headline !== src.headline) || url !== src.url || src.isNewMedia;
        const name = a.name || src.name;
        let creative = null;
        if (changed) {
          creative = { ...pick(src.creative, SNAP_CREATIVE), ad_account_id: accountId, name };
          if (a.headline) creative.headline = a.headline;
          if (src.media_id) creative.top_snap_media_id = src.media_id;
          creative.web_view_properties = { ...(creative.web_view_properties || {}), url };
        }
        return { creative, body: { name, type: src.ad_type || "REMOTE_WEBPAGE", status: "PAUSED", ...(creative ? {} : { creative_id: src.creative.id }) }, show: { headline: a.headline || src.headline, url } };
      })
    };
  });
  return { campaign, groups };
}

// ---- Meta -------------------------------------------------------------------

// Manual placements of the source ad set. Left out by Meta when they are automatic.
const META_PLACEMENTS = ["publisher_platforms", "facebook_positions", "instagram_positions", "messenger_positions", "audience_network_positions", "threads_positions", "whatsapp_positions", "device_platforms"];

export function metaBodies({ spec, sources, knownUrls }) {
  const groups = spec.groups.map((g) => {
    const base = sources[g.ads[0].asset_id].group;
    if (base.optimization_goal !== "OFFSITE_CONVERSIONS" || base.promoted_object?.custom_event_type !== "PURCHASE" || !base.promoted_object?.pixel_id) throw new SpecError(`"${base.name}" does not optimize for purchases; start the ad set with an ad from a purchase ad set`);
    if (!base.targeting?.geo_locations) throw new SpecError(`"${base.name}" has no country targeting to copy`);
    const targeting = {
      ...pick(base.targeting, ["geo_locations", ...META_PLACEMENTS]), age_min: g.age_min, age_max: 65,
      ...(g.gender === "ALL" ? {} : { genders: [g.gender === "MALE" ? 1 : 2] }),
      ...(g.audience_ids.length ? { custom_audiences: g.audience_ids.map((x) => ({ id: x })) } : {}),
      ...(g.exclude_audience_ids.length ? { excluded_custom_audiences: g.exclude_audience_ids.map((x) => ({ id: x })) } : {}),
      targeting_automation: { advantage_audience: 0 }
    };
    return {
      body: {
        name: g.name, status: "PAUSED", daily_budget: Math.round(g.daily_budget * 100), billing_event: "IMPRESSIONS",
        optimization_goal: "OFFSITE_CONVERSIONS", bid_strategy: "LOWEST_COST_WITHOUT_CAP",
        promoted_object: pick(base.promoted_object, ["pixel_id", "custom_event_type"]), targeting,
        ...pick(base, ["attribution_spec", "destination_type"])
      },
      ads: g.ads.map((a) => {
        const src = sources[a.asset_id];
        const name = a.name || src.name;
        const url = landingUrl(src.url, a.url, knownUrls);
        const changed = (a.headline && a.headline !== src.headline) || (a.text && a.text !== src.text) || url !== src.url;
        let creative = null;
        if (changed) creative = metaCreativeCopy(src, { name, headline: a.headline, text: a.text, url });
        return { creative, body: { name, status: "PAUSED", ...(creative ? {} : { creative: { creative_id: src.creative.id } }) }, show: { headline: a.headline || src.headline, text: a.text || src.text, url } };
      })
    };
  });
  return {
    campaign: { name: spec.name, objective: "OUTCOME_SALES", status: "PAUSED", buying_type: "AUCTION", special_ad_categories: [], is_adset_budget_sharing_enabled: false },
    groups
  };
}

function metaCreativeCopy(src, { name, headline, text: message, url }) {
  const story = JSON.parse(JSON.stringify(src.creative.object_story_spec || null));
  const data = story?.video_data || story?.link_data;
  // Flexible creatives, carousels and boosted posts cannot be edited safely.
  if (!data || src.creative.asset_feed_spec || data.child_attachments) throw new SpecError(`The ad "${src.name}" can only be reused as it is (no new headline, text or link)`);
  if (story.video_data) {
    if (headline) data.title = headline;
    if (data.call_to_action?.value) data.call_to_action.value.link = url;
    if (data.image_hash) delete data.image_url;
  } else {
    if (headline) data.name = headline;
    data.link = url;
    if (data.call_to_action?.value?.link) data.call_to_action.value.link = url;
    if (data.image_hash) delete data.picture;
  }
  if (message) data.message = message;
  return { name, object_story_spec: story, ...(src.creative.url_tags ? { url_tags: src.creative.url_tags } : {}) };
}

// ---- TikTok (Upgraded Smart+ endpoints with the manual controls) -------------
// The legacy manual endpoints stop creating sales campaigns on 2027-01-01.

// TikTok's name for the website "Complete Payment" (purchase) event.
const TIKTOK_PURCHASE = "SHOPPING";

const TIKTOK_GROUP = [
  "promotion_type", "promotion_website_type", "promotion_target_type", "optimization_goal", "optimization_event", "billing_event", "pixel_id", "custom_conversion_id",
  "placement_type", "placements", "click_attribution_window", "view_attribution_window", "engaged_view_attribution_window", "attribution_event_count",
  "product_source", "catalog_id", "catalog_authorized_bc_id", "comment_disabled", "share_disabled", "video_download_disabled"
];
const TIKTOK_CREATIVE = ["ad_format", "video_info", "image_info", "music_info", "tiktok_item_id", "identity_id", "identity_type", "identity_authorized_bc_id", "aigc_disclosure_type", "vertical_video_strategy"];
const TIKTOK_AD_CONFIG = ["call_to_action_id", "product_specific_type", "product_set_id", "product_ids", "product_display_field_list", "fallback_type", "catalog_creative_toggle", "tracking_info", "utm_params", "identity_id", "identity_type", "identity_authorized_bc_id"];

// schedule_start_time is documented in UTC; a small lead keeps it in the future.
const tiktokStart = (now) => new Date(now.getTime() + 15 * 60_000).toISOString().slice(0, 19).replace("T", " ");

export function tiktokBodies({ accountId, spec, sources, knownUrls, now = new Date() }) {
  const first = sources[spec.groups[0].ads[0].asset_id];
  if (first.campaign.objective_type !== "WEB_CONVERSIONS") throw new SpecError(`"${first.campaign.campaign_name}" is not a website sales campaign`);
  const catalog = Boolean(first.campaign.catalog_enabled);
  const campaign = {
    advertiser_id: accountId, campaign_name: spec.name, objective_type: "WEB_CONVERSIONS", sales_destination: "WEBSITE",
    budget_optimize_on: false, operation_status: "DISABLE",
    ...(catalog ? { catalog_enabled: true, ...pick(first.campaign, ["catalog_type"]) } : {})
  };
  const groups = spec.groups.map((g) => {
    const base = sources[g.ads[0].asset_id].group;
    if (base.optimization_goal !== "CONVERT" || !base.pixel_id || !base.optimization_event) throw new SpecError(`"${base.adgroup_name}" does not optimize for a website conversion; start the ad set with an ad from a purchase ad set`);
    if (base.optimization_event !== TIKTOK_PURCHASE) throw new SpecError(`"${base.adgroup_name}" optimizes for ${base.optimization_event}, not for purchases; start the ad set with an ad from a purchase ad set`);
    const targeting = pick(base.targeting_spec || base, ["location_ids", "languages"]);
    if (!targeting.location_ids) throw new SpecError(`"${base.adgroup_name}" has no country targeting to copy`);
    targeting.age_groups = TIKTOK_AGES.slice(AGES.indexOf(g.age_min));
    targeting.gender = g.gender === "ALL" ? "GENDER_UNLIMITED" : `GENDER_${g.gender}`;
    if (g.audience_ids.length) targeting.audience_ids = g.audience_ids;
    if (g.exclude_audience_ids.length) targeting.excluded_audience_ids = g.exclude_audience_ids;
    return {
      body: {
        advertiser_id: accountId, adgroup_name: g.name, operation_status: "DISABLE", ...pick(base, TIKTOK_GROUP),
        targeting_optimization_mode: "MANUAL", targeting_spec: targeting,
        budget_mode: "BUDGET_MODE_DYNAMIC_DAILY_BUDGET", budget: g.daily_budget, bid_type: "BID_TYPE_CUSTOM", conversion_bid_price: g.bid,
        schedule_type: "SCHEDULE_FROM_NOW", schedule_start_time: tiktokStart(now)
      },
      ads: g.ads.map((a) => {
        const src = sources[a.asset_id];
        if (Boolean(src.campaign.catalog_enabled) !== catalog) throw new SpecError("One campaign cannot mix ads from catalog and non-catalog campaigns");
        const name = a.name || src.name;
        const url = landingUrl(src.url, a.url, knownUrls);
        const caption = a.text || src.text;
        return {
          creative: null,
          body: {
            advertiser_id: accountId, ad_name: name, operation_status: "DISABLE",
            creative_list: [{ creative_info: pick(src.creative, TIKTOK_CREATIVE) }],
            ...(url ? { landing_page_url_list: [{ landing_page_url: url }] } : {}),
            ...(caption ? { ad_text_list: [{ ad_text: caption }] } : {}),
            ...pick(src.ad, ["call_to_action_list"]),
            // "ON" = shown only as an ad, never published on the public profile.
            ad_configuration: { ...pick(src.ad.ad_configuration, TIKTOK_AD_CONFIG), creative_auto_add_toggle: false, creative_auto_enhancement_strategy_list: [], ...(src.creative.tiktok_item_id ? {} : { dark_post_status: "ON" }) }
          },
          show: { text: caption, url }
        };
      })
    };
  });
  return { campaign, groups };
}

// The approval can come hours after the proposal: start times are set again.
export function refreshStart(platform, plan, now = new Date()) {
  const next = JSON.parse(JSON.stringify(plan));
  if (platform === "snapchat") {
    next.campaign.start_time = now.toISOString();
    for (const g of next.groups) g.body.start_time = now.toISOString();
  }
  if (platform === "tiktok") for (const g of next.groups) g.body.schedule_start_time = tiktokStart(now);
  return next;
}
