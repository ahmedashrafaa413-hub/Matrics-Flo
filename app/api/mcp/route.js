import { NextResponse } from "next/server";
import { createSupabaseAdminClient } from "../../../lib/supabaseServer";
import { userHasWorkspaceAccess, getUserWorkspaces } from "../../../lib/workspace";
import { consumeRateLimit } from "../../../lib/rateLimit.mjs";
import { clientMayUseTool, isReadOnlyClient, oauthClientId } from "../../../lib/mcpClientAccess.mjs";
import { listCanonicalFields } from "../../../lib/mcpFieldDictionary.mjs";
import {
  getAdAccounts,
  getGa4OverviewForWorkspace,
  getIntegrationsByWorkspace,
  getMetaInsightsForWorkspace,
  getPerformanceOverviewForWorkspace,
  getSnapchatChangeHistoryForWorkspace,
  getSnapchatInsightsForWorkspace,
  getTikTokInsightsForWorkspace
} from "../../../lib/mcpWorkspaceData";
import { MAX_HOURLY_DAYS, getAllPlatformsForWorkspace, getGoogleChangesForWorkspace, getGoogleInsightsForWorkspace, getStoreHoursForWorkspace, getStoreSalesForWorkspace, listGoogleAccountsForWorkspace } from "../../../lib/mcpGoogleStore";
import { GOOGLE_CHANGE_DAYS, GOOGLE_LEVELS, MAX_GOOGLE_DAILY_DAYS } from "../../../lib/googleAdsInsights.mjs";
import { MAX_RANGE_DAYS, parseCustomRange } from "../../../lib/mcpDateRange.mjs";
import { MAX_DAILY_RANGE_DAYS } from "../../../lib/snapchatDaily.mjs";
import { ACTION_REPORT_TIMES } from "../../../lib/snapchatApi";
import { WriteRefused, listSnapchatChanges, proposeSnapchatChange, proposeSnapchatUndo, writeStatus } from "../../../lib/snapchatWrite";
import { SpecError, closeProposal, createStatus, listCampaignAssets, listCampaignProposals, proposeCampaign } from "../../../lib/campaignWrite";
import { LIMITS, MAX_ADS, MAX_GROUPS, PLATFORMS } from "../../../lib/campaignSpec.mjs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const PRESETS = ["today", "yesterday", "last_7d", "last_30d", "maximum"];
const RANGE_PROPS = {
  since: { type: "string", description: `Custom range start, YYYY-MM-DD (Asia/Riyadh), inclusive. Give with until; overrides date_preset. Max ${MAX_RANGE_DAYS} days.` },
  until: { type: "string", description: "Custom range end, YYYY-MM-DD (Asia/Riyadh), inclusive. Give with since." }
};
const FIELDS_TOOL = { name: "list_fields", description: "Discover canonical marketing metrics and platform mappings. Mappings do not assert live availability.", inputSchema: { type: "object", properties: { platform: { type: "string", enum: ["snapchat", "meta", "tiktok", "google"] } }, additionalProperties: false } };
const ACCOUNTS_TOOL = { name: "list_accounts", description: "Discover accessible MetricsFlo accounts. Account IDs are workspace UUIDs; missing integration status is null, never invented.", inputSchema: { type: "object", properties: {}, additionalProperties: false } };
const WORKSPACES_TOOL = { name: "list_workspaces", description: "List workspaces available to the authenticated MetricsFlo owner.", inputSchema: { type: "object", properties: {}, additionalProperties: false } };
const TOOL = {
  name: "get_performance_overview",
  description: "Cross-platform performance for a workspace: totals in SAR plus one row per Meta and Snapchat ad account (all connected accounts unless an account ID is given), and GA4. Meta and Snapchat are live from the ad platforms. Accepts a date_preset or a custom since/until range. Never infer missing metrics.",
  inputSchema: {
    type: "object",
    properties: {
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      workspace_id: { type: "string", description: "Workspace UUID authorized for this user" },
      snapchat_account_id: { type: "string", description: "Optional Snapchat ad account ID from list_ad_accounts. If omitted, every connected Snapchat account is included." },
      meta_account_id: { type: "string", description: "Optional Meta ad account ID (act_...) from list_ad_accounts. If omitted, every connected Meta account is included." },
      all_platforms: { type: "boolean", description: "true adds an all_platforms block with TikTok and Google Ads accounts, a four-platform ad total, and the connected store's sales. totals and by_platform stay Meta + Snapchat only either way." }
    },
    required: ["workspace_id"],
    additionalProperties: false
  }
};
const LIST_AD_ACCOUNTS_TOOL = {
  name: "list_ad_accounts",
  description: "List Meta, Snapchat, TikTok, and Google Ads accounts connected to a workspace. Returns account IDs, names, currencies, and connection status.",
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" }
    },
    required: ["workspace_id"],
    additionalProperties: false
  }
};
const GET_META_INSIGHTS_TOOL = {
  name: "get_meta_insights",
  description: "Live Meta Ads performance (spend, impressions, clicks, purchases, revenue, ROAS, funnel and video metrics) by account, campaign, ad set or ad, for a date preset or a custom since/until range.",
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Meta ad account ID (e.g. act_123456789) from list_ad_accounts" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      level: { type: "string", enum: ["account", "campaign", "adset", "ad"], description: "Aggregation level (default: campaign)" }
    },
    required: ["workspace_id", "account_id"],
    additionalProperties: false
  }
};
const GET_SNAPCHAT_INSIGHTS_TOOL = {
  name: "get_snapchat_insights",
  description: "Live Snapchat Ads performance from the Snapchat Marketing API (spend, impressions, swipes, purchases, revenue, ROAS) by account, campaign, ad squad or ad, for a date preset or a custom since/until range. Attribution: 7-day swipe, 1-day view; purchases on the day they happened (conversion time) unless action_report_time is impression.",
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Snapchat ad account ID from list_ad_accounts" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      level: { type: "string", enum: ["account", "campaign", "adsquad", "ad"], description: "Aggregation level (default: campaign). adsquad and ad drill down from the campaigns that spent; on large accounts pass campaign_id (or adsquad_id for ads) for complete numbers." },
      campaign_id: { type: "string", description: "Optional: limit adsquad or ad level to this campaign ID (from a campaign-level row)." },
      adsquad_id: { type: "string", description: "Optional: at ad level, only this ad squad's ads; at adsquad level, only this ad squad (e.g. with daily, its days around a budget or bid edit)." },
      daily: { type: "boolean", description: `Optional: add a day-by-day series (date, spend, revenue, purchases, add_to_cart, initiate_checkout, impressions, swipes, roas, cpa, ctr, cpm) to every row and to summary, for lining edits from get_snapchat_change_history up with the days before and after. Core metrics only (no extended). Range up to ${MAX_DAILY_RANGE_DAYS} days; not with date_preset maximum.` },
      action_report_time: { type: "string", enum: ACTION_REPORT_TIMES, description: "Optional: conversion (default) counts a purchase on the day it happened, as Ads Manager does with conversion-time reporting; impression counts it on the day of the ad impression it is attributed to." }
    },
    required: ["workspace_id", "account_id"],
    additionalProperties: false
  }
};
const CHANGE_CATEGORIES = ["budget", "bid", "status", "schedule", "targeting", "optimization", "creative", "name", "other"];
const GET_SNAPCHAT_CHANGE_HISTORY_TOOL = {
  name: "get_snapchat_change_history",
  description: "Live Snapchat change history (Snapchat audit logs): every edit to ad squads (default), campaigns or ads in a date range, with before and after values, who made it and when. Budgets and bids are in account currency, with delta and delta_pct, so budget increases and bid changes can be lined up with get_snapchat_insights.",
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Snapchat ad account ID from list_ad_accounts" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      level: { type: "string", enum: ["campaign", "adsquad", "ad"], description: "Which entities' changes to read (default: adsquad). ad needs campaign_id." },
      campaign_id: { type: "string", description: "Optional: only this campaign (its ad squads or ads at those levels)." },
      entity_id: { type: "string", description: "Optional: one campaign or ad squad ID (matching level) for its full history in the range." },
      categories: { type: "array", items: { type: "string", enum: CHANGE_CATEGORIES }, description: "Optional: only these kinds of change, e.g. [\"budget\", \"bid\"]. Default: all." }
    },
    required: ["workspace_id", "account_id"],
    additionalProperties: false
  }
};
const GET_GA4_OVERVIEW_TOOL = {
  name: "get_ga4_overview",
  description: "Fetch Google Analytics 4 website metrics (sessions, users, bounce rate, engagement rate, pageviews, conversions) for a date preset or a custom since/until range.",
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      property_id: { type: "string", description: "Optional GA4 property ID (digits). Default: the property selected in MetricsFlo, or the only one on the Google account. If neither exists the error lists the available properties." }
    },
    required: ["workspace_id"],
    additionalProperties: false
  }
};

const SNAP_PROPOSE_CHANGE_TOOL = {
  name: "snap_propose_change",
  description: "PROPOSE one Snapchat change; it does NOT change anything. The owner approves it on the MetricsFlo approval page with a PIN that Claude never has, and only then it runs. kinds: adsquad_budget (adsquad_id, daily_budget), adsquad_bid (adsquad_id, bid, optional bid_strategy TARGET_COST or LOWEST_COST_WITH_MAX_BID), status (level campaign/adsquad/ad, entity_id, status ACTIVE or PAUSED), duplicate_adsquad (adsquad_id, name, daily_budget 40-60, bid, optional bid_strategy, optional ad_ids up to 4; the copy and its ads are created PAUSED, unless start_date is given: then approving also schedules it to start on that day). Money is in account currency (USD for REAL FIETNES). Hard caps and Ahmed's rules (no Auto Bid, max 4 ads per ad squad, budget/bid raise limits per step and per 24h) refuse anything outside them. The answer includes recent_changes (last 72h edits from Snapchat change history) and approve_url: give the owner the summary, warnings and approve_url. Off unless the owner enabled writes for the account.",
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Snapchat ad account ID from list_ad_accounts" },
      kind: { type: "string", enum: ["adsquad_budget", "adsquad_bid", "status", "duplicate_adsquad"] },
      adsquad_id: { type: "string", description: "Ad squad ID (adsquad_budget, adsquad_bid, duplicate_adsquad)" },
      level: { type: "string", enum: ["campaign", "adsquad", "ad"], description: "status only" },
      entity_id: { type: "string", description: "status only: campaign, ad squad or ad ID" },
      status: { type: "string", enum: ["ACTIVE", "PAUSED"], description: "status only" },
      daily_budget: { type: "number", description: "New daily budget in account currency (adsquad_budget, duplicate_adsquad)" },
      bid: { type: "number", description: "Bid / target cost in account currency (adsquad_bid, duplicate_adsquad)" },
      bid_strategy: { type: "string", enum: ["TARGET_COST", "LOWEST_COST_WITH_MAX_BID"], description: "Optional; default keeps the current one" },
      name: { type: "string", description: "duplicate_adsquad: name of the new ad squad (put the real bid in the name)" },
      start_date: { type: "string", description: "duplicate_adsquad, optional: YYYY-MM-DD, tomorrow or later. The approved copy is turned on and starts by itself at 00:00 Riyadh that day. Leave out to create it PAUSED." },
      ad_ids: { type: "array", items: { type: "string" }, description: "duplicate_adsquad: ads to copy (max 4). Default: the source's active ads." },
      reason: { type: "string", description: "Why: the evidence (7/1 ROAS, CPA, spend vs budget) shown to the owner on the approval page" }
    },
    required: ["workspace_id", "account_id", "kind"],
    additionalProperties: false
  }
};
const SNAP_PROPOSE_UNDO_TOOL = {
  name: "snap_propose_undo",
  description: "PROPOSE undoing an applied Snapchat change (from snap_list_changes): budget/bid/status go back to their before values; a duplicate is paused (never deleted). Needs the owner's approval like any change.",
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Snapchat ad account ID" },
      change_id: { type: "string", description: "change_id of an applied change" },
      reason: { type: "string" }
    },
    required: ["workspace_id", "account_id", "change_id"],
    additionalProperties: false
  }
};
const SNAP_LIST_CHANGES_TOOL = {
  name: "snap_list_changes",
  description: "The Snapchat change log of this server: proposals and their status (pending, applied, rejected, expired, stale, failed, unknown) with before/after values, result and approve_url for pending ones. Also says whether changes are enabled for the account and the safety limits in force.",
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Optional Snapchat ad account ID" },
      status: { type: "string", enum: ["pending", "applied", "rejected", "expired", "stale", "failed", "unknown"] },
      limit: { type: "number", description: "Default 20, max 100" }
    },
    required: ["workspace_id"],
    additionalProperties: false
  }
};

const GET_TIKTOK_INSIGHTS_TOOL = {
  name: "get_tiktok_insights",
  description: "Live TikTok Ads performance (spend, impressions, clicks, purchases, revenue, ROAS, CPA) by campaign, ad group or ad, for a date preset or a custom since/until range. Purchases use the attribution window set on each ad group. Money is in the account's currency.",
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "TikTok advertiser ID from list_ad_accounts" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      level: { type: "string", enum: ["campaign", "adgroup", "ad"], description: "Aggregation level (default: campaign)" }
    },
    required: ["workspace_id", "account_id"],
    additionalProperties: false
  }
};
const GET_GOOGLE_ADS_INSIGHTS_TOOL = {
  name: "get_google_ads_insights",
  description: "Live Google Ads performance (spend, clicks, purchases, purchase value, ROAS, CPA) by account, campaign, ad group, Performance Max asset group, ad, keyword or search term. Campaign rows include status, daily budget, bidding strategy, target ROAS (percent) and target CPA. Purchases count PURCHASE conversion actions only, with the account's attribution settings; null means they could not be read. Money is in the account's currency.",
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Google Ads customer ID (10 digits) from list_ad_accounts" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      level: { type: "string", enum: GOOGLE_LEVELS, description: "Aggregation level (default: campaign)" },
      campaign_id: { type: "string", description: "Optional: only this campaign. Not for level account." },
      daily: { type: "boolean", description: `true adds a day-by-day series to every row. Max ${MAX_GOOGLE_DAILY_DAYS} days.` },
      limit: { type: "integer", description: "Rows returned, highest spend first (1-2000, default 300). The summary always covers every row." }
    },
    required: ["workspace_id", "account_id"],
    additionalProperties: false
  }
};
const GET_GOOGLE_ADS_CHANGE_HISTORY_TOOL = {
  name: "get_google_ads_change_history",
  description: `Edits made in a Google Ads account (target ROAS, budgets, status, assets and so on) with old and new values, newest first. Google keeps only the last ${GOOGLE_CHANGE_DAYS} days. Target ROAS values are ratios: 4.5 means 450%. Money is in the account's currency; times are in the account's timezone.`,
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      account_id: { type: "string", description: "Google Ads customer ID (10 digits) from list_ad_accounts" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      campaign_id: { type: "string", description: "Optional: only edits to this campaign and what is inside it" },
      limit: { type: "integer", description: "Edits returned, newest first (1-2000, default 300)" }
    },
    required: ["workspace_id", "account_id"],
    additionalProperties: false
  }
};
const GET_STORE_SALES_TOOL = {
  name: "get_store_sales",
  description: "Real store sales of the one store connected to the workspace (from its CRM when connected, otherwise Salla): orders, revenue, average order value, statuses, payment methods, products and abandoned carts. Cancelled and returned orders are left out of orders and revenue. store_name says which store it is: do not compare it with another brand's ad spend. Set hourly for orders and revenue per hour of each day (Asia/Riyadh); it needs the CRM and replaces the other fields.",
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object",
    properties: {
      workspace_id: { type: "string", description: "Workspace UUID" },
      date_preset: { type: "string", enum: PRESETS },
      ...RANGE_PROPS,
      hourly: { type: "boolean", description: `Return hours instead of the store report: days[].hours has 24 [orders, revenue] pairs, hour 0 to 23, and averages per hour and weekday. A null hour is unknown, not zero. Over ${MAX_HOURLY_DAYS} days only the averages are returned.` }
    },
    required: ["workspace_id"],
    additionalProperties: false
  }
};
const CAMPAIGN_ACCOUNT_PROPS = {
  workspace_id: { type: "string", description: "Workspace UUID" },
  platform: { type: "string", enum: PLATFORMS },
  account_id: { type: "string", description: "Ad account ID from list_ad_accounts" }
};
const LIST_CAMPAIGN_ASSETS_TOOL = {
  name: "list_campaign_assets",
  description: "What a new campaign can be built from in one ad account: current ads (asset_id, name, headline or text, landing page, ad set, campaign), on Snapchat also uploaded videos without an ad yet (new_video), and audiences. Read-only; use before propose_campaign.",
  annotations: { readOnlyHint: true },
  inputSchema: { type: "object", properties: CAMPAIGN_ACCOUNT_PROPS, required: ["workspace_id", "platform", "account_id"], additionalProperties: false }
};
const PROPOSE_CAMPAIGN_TOOL = {
  name: "propose_campaign",
  description: `PROPOSE one new purchase campaign on Snapchat, Meta or TikTok; it creates NOTHING. The owner approves it on the MetricsFlo page (approve_url) with a PIN that Claude never has; it is then created PAUSED. Up to ${MAX_GROUPS} ad sets with up to ${MAX_ADS} ads each, built from asset_ids of list_campaign_assets. Pixel, country, placements and tracking are copied from the ad set of the first ad in each ad set. ` +
    PLATFORMS.map((p) => `${p}: daily_budget ${LIMITS[p].budget.join("-")} ${LIMITS[p].currency}, ${LIMITS[p].bid ? `bid ${LIMITS[p].bid.join("-")}, ` : "no bid, "}${LIMITS[p].strategies.join("/")}`).join("; ") +
    ". Snapchat ads take headline (max 34 characters), Meta headline and text, TikTok text (max 100). url must be a landing page the account already advertises. Give the owner the summary and approve_url. Off unless the owner enabled the account.",
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  inputSchema: {
    type: "object",
    properties: {
      ...CAMPAIGN_ACCOUNT_PROPS,
      campaign: {
        type: "object",
        properties: {
          name: { type: "string" },
          groups: {
            type: "array", minItems: 1, maxItems: MAX_GROUPS, description: "Ad sets",
            items: {
              type: "object",
              properties: {
                name: { type: "string" },
                daily_budget: { type: "number" },
                bid_strategy: { type: "string", enum: ["TARGET_COST", "LOWEST_COST_WITH_MAX_BID", "LOWEST_COST"] },
                bid: { type: "number" },
                audience_ids: { type: "array", items: { type: "string" }, description: "Optional; empty = broad" },
                exclude_audience_ids: { type: "array", items: { type: "string" } },
                age_min: { type: "integer", enum: [18, 25, 35, 45, 55], description: "Default 18" },
                gender: { type: "string", enum: ["MALE", "FEMALE", "ALL"], description: "Default MALE" },
                ads: {
                  type: "array", minItems: 1, maxItems: MAX_ADS,
                  items: {
                    type: "object",
                    properties: {
                      asset_id: { type: "string" },
                      name: { type: "string", description: "Default: the source ad's or video's name" },
                      headline: { type: "string" }, text: { type: "string" }, url: { type: "string" }
                    },
                    required: ["asset_id"], additionalProperties: false
                  }
                }
              },
              required: ["name", "daily_budget", "ads"], additionalProperties: false
            }
          }
        },
        required: ["name", "groups"], additionalProperties: false
      },
      reason: { type: "string", description: "Why, shown to the owner on the approval page" }
    },
    required: ["workspace_id", "platform", "account_id", "campaign"],
    additionalProperties: false
  }
};
const LIST_CAMPAIGN_PROPOSALS_TOOL = {
  name: "list_campaign_proposals",
  description: "Campaign proposals of this workspace and what happened to each: pending (with approve_url), created, partial, rejected, cancelled, expired, failed or unknown, with the created IDs.",
  annotations: { readOnlyHint: true },
  inputSchema: {
    type: "object",
    properties: { workspace_id: { type: "string", description: "Workspace UUID" }, limit: { type: "integer", minimum: 1, maximum: 100, description: "Default 20" } },
    required: ["workspace_id"], additionalProperties: false
  }
};
const CANCEL_CAMPAIGN_PROPOSAL_TOOL = {
  name: "cancel_campaign_proposal",
  description: "Withdraw a pending campaign proposal, e.g. before proposing a corrected one. Changes nothing on the ad platforms.",
  annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false },
  inputSchema: {
    type: "object",
    properties: { workspace_id: { type: "string", description: "Workspace UUID" }, proposal_id: { type: "string" } },
    required: ["workspace_id", "proposal_id"], additionalProperties: false
  }
};
const CAMPAIGN_TOOLS = [LIST_CAMPAIGN_ASSETS_TOOL, PROPOSE_CAMPAIGN_TOOL, LIST_CAMPAIGN_PROPOSALS_TOOL, CANCEL_CAMPAIGN_PROPOSAL_TOOL];
// A campaign proposal with Arabic copy is larger than any other call.
const MAX_BODY = 32768;

function rpc(id, result) { return NextResponse.json({ jsonrpc: "2.0", id, result }, { headers: { "Cache-Control": "no-store", "MCP-Protocol-Version": "2025-03-26" } }); }
function fail(id, code, message, status = 400, requestUrl = null) {
  const headers = { "Cache-Control": "no-store" };
  if (status === 401) {
    // RFC 9728: advertise protected-resource metadata to OAuth-capable MCP clients.
    const origin = requestUrl;
    try {
      const url = new URL(origin);
      if (url.protocol === "https:" && !url.username && !url.password && !url.port &&
          (url.hostname === "metricsflo.com" || url.hostname === "www.metricsflo.com" ||
           /^ad-intelligence-platform-[a-z0-9-]+-ahmed-ashraf-projects\.vercel\.app$/.test(url.hostname))) {
        headers["WWW-Authenticate"] = `Bearer resource_metadata="${new URL("/.well-known/oauth-protected-resource/mcp", url)}"`;
      } else {
        headers["WWW-Authenticate"] = "Bearer";
      }
    } catch { headers["WWW-Authenticate"] = "Bearer"; }
  }
  return NextResponse.json({ jsonrpc: "2.0", id, error: { code, message } }, { status, headers });
}

export async function GET(request) {
  // Unauthenticated discovery probes must receive the same OAuth challenge as POST.
  // Do not expose MCP tools or user data on GET.
  return fail(null, -32001, "Bearer authentication required", 401, request.url);
}

export async function POST(request) {
  // Bound the request before parsing untrusted JSON.
  const declaredLength = Number(request.headers.get("content-length") || 0);
  if (declaredLength > MAX_BODY) return fail(null, -32600, "Request too large", 413);
  let body;
  try {
    const raw = await request.text();
    if (raw.length > MAX_BODY) return fail(null, -32600, "Request too large", 413);
    body = JSON.parse(raw);
  } catch { return fail(null, -32700, "Invalid JSON"); }
  const id = body && typeof body === "object" && !Array.isArray(body) ? (body.id ?? null) : null;
  if (body === null || typeof body !== "object" || Array.isArray(body) || body.jsonrpc !== "2.0" || typeof body.method !== "string") return fail(id, -32600, "Invalid JSON-RPC request");

  // Always advertise OAuth to unauthenticated clients before checking deployment policy.
  // The owner policy still fails closed for every authenticated request.
  const authorization = request.headers.get("authorization") || "";
  if (!/^Bearer [^\s]+$/.test(authorization)) return fail(id, -32001, "Bearer authentication required", 401, request.url);
  const ownerId = process.env.METRICSFLO_AI_OWNER_USER_ID;
  if (!ownerId) return fail(id, -32003, "AI integration is disabled", 403);

  // MCP accepts only the explicitly supplied bearer token; never fall back to browser cookies or refresh sessions.
  const token = authorization.slice("Bearer ".length);
  let user;
  try {
    const { data, error } = await createSupabaseAdminClient().auth.getUser(token);
    if (error || !data?.user) return fail(id, -32001, "Invalid or expired access token", 401, request.url);
    user = data.user;
  } catch { return fail(id, -32001, "Invalid or expired access token", 401); }
  if (user.id !== ownerId) return fail(id, -32003, "AI integration is not enabled for this account", 403);
  // Read only after getUser verified the token.
  const clientId = oauthClientId(token);

  // Shared database-backed limit, fail closed if storage is unavailable.
  try {
    const quota = await consumeRateLimit({
      scope: "private_mcp",
      // A read-only client gets its own allowance, so its background reads cannot block the owner's Claude.
      identity: isReadOnlyClient(clientId) ? `${user.id}:${clientId}` : user.id,
      limit: 60,
      windowSeconds: 60
    });
    if (!quota.allowed) return fail(id, -32029, "Rate limit exceeded", 429);
  } catch { return fail(id, -32000, "Rate limit storage unavailable", 503); }

  if (body.method === "initialize") {
    if (!body.params || typeof body.params.protocolVersion !== "string") return fail(id, -32602, "Missing MCP protocol version");
    return rpc(id, {
    protocolVersion: "2025-03-26",
    capabilities: { tools: {} },
    serverInfo: { name: "metricsflo-private", version: "0.1.0" }
  });
  }
  if (body.method === "notifications/initialized") return new Response(null, { status: 202, headers: { "Cache-Control": "no-store" } });
  if (body.method === "ping") return rpc(id, {});
  if (body.method === "tools/list") return rpc(id, { tools: [ACCOUNTS_TOOL, FIELDS_TOOL, WORKSPACES_TOOL, TOOL, LIST_AD_ACCOUNTS_TOOL, GET_META_INSIGHTS_TOOL, GET_SNAPCHAT_INSIGHTS_TOOL, GET_SNAPCHAT_CHANGE_HISTORY_TOOL, GET_GA4_OVERVIEW_TOOL, SNAP_LIST_CHANGES_TOOL, SNAP_PROPOSE_CHANGE_TOOL, SNAP_PROPOSE_UNDO_TOOL, GET_TIKTOK_INSIGHTS_TOOL, GET_GOOGLE_ADS_INSIGHTS_TOOL, GET_GOOGLE_ADS_CHANGE_HISTORY_TOOL, GET_STORE_SALES_TOOL, ...CAMPAIGN_TOOLS].filter((tool) => clientMayUseTool(clientId, tool.name)) });
  if (body.method !== "tools/call") return fail(id, -32601, "Method not found", 404);

  const { name, arguments: args = {} } = body.params || {};
  if (!args || typeof args !== "object" || Array.isArray(args)) return fail(id, -32602, "Invalid tool arguments");

  const TOOL_ARGS = {
    [FIELDS_TOOL.name]: ["platform"],
    [ACCOUNTS_TOOL.name]: [],
    [WORKSPACES_TOOL.name]: [],
    [TOOL.name]: ["workspace_id", "date_preset", "since", "until", "snapchat_account_id", "meta_account_id", "all_platforms"],
    [LIST_AD_ACCOUNTS_TOOL.name]: ["workspace_id"],
    [GET_META_INSIGHTS_TOOL.name]: ["workspace_id", "account_id", "date_preset", "since", "until", "level"],
    [GET_SNAPCHAT_INSIGHTS_TOOL.name]: ["workspace_id", "account_id", "date_preset", "since", "until", "level", "campaign_id", "adsquad_id", "daily", "action_report_time"],
    [GET_SNAPCHAT_CHANGE_HISTORY_TOOL.name]: ["workspace_id", "account_id", "date_preset", "since", "until", "level", "campaign_id", "entity_id", "categories"],
    [GET_GA4_OVERVIEW_TOOL.name]: ["workspace_id", "date_preset", "since", "until", "property_id"],
    [SNAP_PROPOSE_CHANGE_TOOL.name]: ["workspace_id", "account_id", "kind", "adsquad_id", "level", "entity_id", "status", "daily_budget", "bid", "bid_strategy", "name", "ad_ids", "start_date", "reason"],
    [SNAP_PROPOSE_UNDO_TOOL.name]: ["workspace_id", "account_id", "change_id", "reason"],
    [SNAP_LIST_CHANGES_TOOL.name]: ["workspace_id", "account_id", "status", "limit"],
    [GET_TIKTOK_INSIGHTS_TOOL.name]: ["workspace_id", "account_id", "date_preset", "since", "until", "level"],
    [GET_GOOGLE_ADS_INSIGHTS_TOOL.name]: ["workspace_id", "account_id", "date_preset", "since", "until", "level", "campaign_id", "daily", "limit"],
    [GET_GOOGLE_ADS_CHANGE_HISTORY_TOOL.name]: ["workspace_id", "account_id", "date_preset", "since", "until", "campaign_id", "limit"],
    [GET_STORE_SALES_TOOL.name]: ["workspace_id", "date_preset", "since", "until", "hourly"],
    [LIST_CAMPAIGN_ASSETS_TOOL.name]: ["workspace_id", "platform", "account_id"],
    [PROPOSE_CAMPAIGN_TOOL.name]: ["workspace_id", "platform", "account_id", "campaign", "reason"],
    [LIST_CAMPAIGN_PROPOSALS_TOOL.name]: ["workspace_id", "limit"],
    [CANCEL_CAMPAIGN_PROPOSAL_TOOL.name]: ["workspace_id", "proposal_id"]
  };
  const allowedArgs = TOOL_ARGS[name];
  if (!allowedArgs) return fail(id, -32602, "Unknown tool");
  if (!clientMayUseTool(clientId, name)) return fail(id, -32003, "This connection is read-only", 403);
  if (Object.keys(args).some((key) => !allowedArgs.includes(key))) return fail(id, -32602, "Unexpected arguments");

  // Tool failures are returned as MCP tool errors (HTTP 200, isError) so the
  // client shows the reason instead of a bare "Bad Gateway".
  const ok = (payload) => rpc(id, { content: [{ type: "text", text: JSON.stringify(payload) }] });
  const toolError = (message) => rpc(id, { isError: true, content: [{ type: "text", text: JSON.stringify({ success: false, error: message }) }] });

  if (name === FIELDS_TOOL.name) {
    try { return ok({ fields: listCanonicalFields(args.platform) }); }
    catch { return fail(id, -32602, "Unsupported platform"); }
  }

  if (name === ACCOUNTS_TOOL.name || name === WORKSPACES_TOOL.name) {
    try {
      const workspaces = await getUserWorkspaces(user.id);
      if (name === WORKSPACES_TOOL.name) return ok(workspaces.map(({ id: wsId, name: wsName, role }) => ({ id: wsId, name: wsName, role })));
      const integrations = await getIntegrationsByWorkspace(workspaces.map((w) => w.id));
      return ok({
        accounts: workspaces.map(({ id: wsId, name: wsName, role, default_currency, timezone }) => ({
          account_id: wsId,
          name: wsName,
          role,
          currency: default_currency || null,
          timezone: timezone || null,
          contribution_margin: null,
          platforms: integrations[wsId] || []
        }))
      });
    } catch (e) { return toolError(`Workspaces unavailable: ${e.message}`); }
  }

  // Every remaining tool is scoped to one workspace the user belongs to.
  const workspaceId = args.workspace_id;
  if (typeof workspaceId !== "string" || !/^[0-9a-f]{8}-[0-9a-f-]{27,36}$/i.test(workspaceId)) return fail(id, -32602, "Invalid workspace_id");
  if (!(await userHasWorkspaceAccess(user.id, workspaceId))) return fail(id, -32003, "Workspace access denied", 403);

  const datePreset = args.date_preset ?? "last_30d";
  if (!PRESETS.includes(datePreset)) return fail(id, -32602, "Invalid date_preset");
  const range = parseCustomRange(args.since, args.until);
  if (range?.error) return fail(id, -32602, range.error);
  // What the caller sees as the period of the numbers.
  const period = range ? { date_preset: "custom", date_range: { since: range.since, until: range.until } } : { date_preset: datePreset };

  if (name === SNAP_PROPOSE_CHANGE_TOOL.name || name === SNAP_PROPOSE_UNDO_TOOL.name || name === SNAP_LIST_CHANGES_TOOL.name) {
    const accountId = typeof args.account_id === "string" ? args.account_id.trim() : "";
    if (accountId && !/^[A-Za-z0-9-]{1,64}$/.test(accountId)) return fail(id, -32602, "Invalid account_id");
    const origin = (process.env.METRICSFLO_PUBLIC_ORIGIN || "https://www.metricsflo.com").replace(/\/+$/, "");
    let account = null;
    if (accountId) {
      try {
        const { snapchat } = await getAdAccounts(workspaceId, { discoverLive: false });
        account = snapchat.accounts.find((a) => a.id === accountId);
      } catch (e) { return toolError(`Ad accounts unavailable: ${e.message}`); }
      if (!account) return toolError(`Snapchat account ${accountId} is not connected to this workspace. Use list_ad_accounts to see valid IDs.`);
    } else if (name !== SNAP_LIST_CHANGES_TOOL.name) return fail(id, -32602, "account_id is required");
    try {
      if (name === SNAP_LIST_CHANGES_TOOL.name) {
        if (args.status !== undefined && !["pending", "applied", "rejected", "expired", "stale", "failed", "unknown"].includes(args.status)) return fail(id, -32602, "Invalid status");
        const limit = args.limit === undefined ? 20 : Number(args.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) return fail(id, -32602, "limit must be 1-100");
        const { policy, blocked } = writeStatus(accountId);
        const changes = await listSnapchatChanges({ workspaceId, accountId, status: args.status || "", limit, origin });
        return ok({
          success: true,
          writes_enabled: !blocked,
          ...(blocked ? { writes_blocked_reason: blocked } : {}),
          ...(policy ? { limits: {
            currency: account?.currency || "account currency",
            max_adsquad_daily_budget: policy.maxAdsquadDailyBudget, min_daily_budget: policy.minDailyBudget,
            max_budget_raise_per_step_pct: policy.maxBudgetStepPct, max_budget_raise_per_24h_pct: policy.maxBudget24hPct,
            max_bid: policy.maxBid, max_bid_raise_per_step_pct: policy.maxBidStepPct,
            max_added_daily_budget_per_24h: policy.maxAddedBudget24h,
            new_adsquad_budget: [policy.newAdsquadMinBudget, policy.newAdsquadMaxBudget],
            max_ads_per_adsquad: policy.maxAdsPerAdsquad, auto_bid_allowed: policy.allowAutoBid,
            approval_expires_after_hours: policy.approvalTtlHours
          } } : {}),
          changes
        });
      }
      if (name === SNAP_PROPOSE_UNDO_TOOL.name) {
        const changeId = typeof args.change_id === "string" ? args.change_id.trim() : "";
        if (!/^[0-9a-f-]{36}$/i.test(changeId)) return fail(id, -32602, "Invalid change_id");
        const reason = typeof args.reason === "string" ? args.reason.slice(0, 600) : "";
        return ok(await proposeSnapchatUndo({ workspaceId, accountId, changeId, currency: account.currency || null, origin, reason }));
      }
      const { workspace_id: _w, account_id: _a, ...changeArgs } = args;
      return ok(await proposeSnapchatChange({ workspaceId, accountId, args: changeArgs, currency: account.currency || null, origin }));
    } catch (e) {
      if (e instanceof WriteRefused) return toolError(e.message);
      return toolError(`Snapchat change tool failed: ${e.message}`);
    }
  }

  if (CAMPAIGN_TOOLS.some((tool) => tool.name === name)) {
    const origin = (process.env.METRICSFLO_PUBLIC_ORIGIN || "https://www.metricsflo.com").replace(/\/+$/, "");
    try {
      if (name === LIST_CAMPAIGN_PROPOSALS_TOOL.name) {
        const limit = args.limit === undefined ? 20 : Number(args.limit);
        if (!Number.isInteger(limit) || limit < 1 || limit > 100) return fail(id, -32602, "limit must be 1-100");
        const blocked = createStatus();
        return ok({ success: true, creation_enabled: !blocked, ...(blocked ? { blocked_reason: blocked } : {}), proposals: await listCampaignProposals({ workspaceId, limit, origin }) });
      }
      if (name === CANCEL_CAMPAIGN_PROPOSAL_TOOL.name) {
        const proposalId = typeof args.proposal_id === "string" ? args.proposal_id.trim() : "";
        if (!/^[0-9a-f-]{36}$/i.test(proposalId)) return fail(id, -32602, "Invalid proposal_id");
        return ok(await closeProposal({ workspaceId, id: proposalId, status: "cancelled" }));
      }
      const { platform } = args;
      if (!PLATFORMS.includes(platform)) return fail(id, -32602, `platform must be one of ${PLATFORMS.join(", ")}`);
      const accountId = typeof args.account_id === "string" ? args.account_id.trim() : "";
      const account = (await getAdAccounts(workspaceId))[platform].accounts.find((a) => a.id === accountId);
      if (!account) return toolError(`${platform} account ${accountId} is not connected to this workspace. Use list_ad_accounts to see valid IDs.`);
      if (name === LIST_CAMPAIGN_ASSETS_TOOL.name) {
        const blocked = createStatus(platform, accountId);
        return ok({
          success: true, platform, account_id: accountId, account_name: account.name, limits: LIMITS[platform],
          creation_enabled: !blocked, ...(blocked ? { blocked_reason: blocked } : {}), ...(await listCampaignAssets({ workspaceId, platform, accountId }))
        });
      }
      return ok(await proposeCampaign({ workspaceId, platform, account, campaign: args.campaign, reason: args.reason, origin }));
    } catch (e) {
      return toolError(e instanceof SpecError ? e.message : `Campaign tool failed: ${e.message}`);
    }
  }

  if (name === GET_TIKTOK_INSIGHTS_TOOL.name) {
    const accountId = typeof args.account_id === "string" ? args.account_id.trim() : "";
    const level = args.level ?? "campaign";
    if (!/^\d{8,30}$/.test(accountId)) return fail(id, -32602, "Invalid account_id");
    if (!["campaign", "adgroup", "ad"].includes(level)) return fail(id, -32602, "Invalid level");
    try {
      const { tiktok } = await getAdAccounts(workspaceId, { discoverLive: false });
      const account = tiktok.accounts.find((a) => a.id === accountId);
      if (!account) return toolError(`TikTok account ${accountId} is not connected to this workspace. Use list_ad_accounts to see valid IDs.`);
      const result = await getTikTokInsightsForWorkspace({ workspaceId, accountId, datePreset, level, range });
      return ok({ platform: "tiktok", account_id: accountId, account_name: account.name, ...period, level, currency: account.currency || null, ...result });
    } catch (e) { return toolError(`TikTok insights unavailable: ${e.message}`); }
  }

  if (name === GET_STORE_SALES_TOOL.name) {
    if (args.hourly !== undefined && typeof args.hourly !== "boolean") return fail(id, -32602, "Invalid hourly");
    const read = args.hourly ? getStoreHoursForWorkspace : getStoreSalesForWorkspace;
    try { return ok({ success: true, ...period, ...(await read({ workspaceId, datePreset, range })) }); }
    catch (e) { return toolError(`Store sales unavailable: ${e.message}`); }
  }

  if (name === GET_GOOGLE_ADS_INSIGHTS_TOOL.name || name === GET_GOOGLE_ADS_CHANGE_HISTORY_TOOL.name) {
    const accountId = typeof args.account_id === "string" ? args.account_id.trim().replace(/-/g, "") : "";
    if (!/^\d{10}$/.test(accountId)) return fail(id, -32602, "Invalid account_id");
    const campaignId = args.campaign_id === undefined ? "" : String(args.campaign_id).trim();
    if (args.campaign_id !== undefined && !/^\d{1,20}$/.test(campaignId)) return fail(id, -32602, "Invalid campaign_id");
    const limit = args.limit === undefined ? 300 : Number(args.limit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 2000) return fail(id, -32602, "limit must be 1-2000");
    const shared = { workspaceId, accountId, datePreset, range, campaignId, limit };
    try {
      if (name === GET_GOOGLE_ADS_CHANGE_HISTORY_TOOL.name) {
        return ok({ success: true, platform: "google_ads", ...(await getGoogleChangesForWorkspace(shared)) });
      }
      const level = args.level ?? "campaign";
      if (!GOOGLE_LEVELS.includes(level)) return fail(id, -32602, "Invalid level");
      if (campaignId && level === "account") return fail(id, -32602, "campaign_id does not apply to level account");
      if (args.daily !== undefined && ![true, false, "true", "false"].includes(args.daily)) return fail(id, -32602, "daily must be true or false");
      const daily = args.daily === true || args.daily === "true";
      if (daily && (range ? range.days > MAX_GOOGLE_DAILY_DAYS : datePreset === "maximum")) return fail(id, -32602, `daily is limited to ${MAX_GOOGLE_DAILY_DAYS} days`);
      return ok({ success: true, platform: "google_ads", ...period, level, ...(await getGoogleInsightsForWorkspace({ ...shared, level, daily })) });
    } catch (e) { return toolError(`Google Ads unavailable: ${e.message}`); }
  }

  if (name === LIST_AD_ACCOUNTS_TOOL.name) {
    try {
      const [{ meta, snapchat, tiktok }, google_ads] = await Promise.all([getAdAccounts(workspaceId), listGoogleAccountsForWorkspace(workspaceId)]);
      return ok({ workspace_id: workspaceId, meta, snapchat, tiktok, google_ads });
    } catch (e) { return toolError(`Ad accounts unavailable: ${e.message}`); }
  }

  if (name === GET_META_INSIGHTS_TOOL.name || name === GET_SNAPCHAT_INSIGHTS_TOOL.name) {
    const isMeta = name === GET_META_INSIGHTS_TOOL.name;
    const accountId = typeof args.account_id === "string" ? args.account_id.trim() : "";
    const level = args.level ?? "campaign";
    const levels = isMeta ? ["account", "campaign", "adset", "ad"] : ["account", "campaign", "adsquad", "ad"];
    if (!accountId || accountId.length > 100 || !/^[A-Za-z0-9_-]+$/.test(accountId)) return fail(id, -32602, "Invalid account_id");
    if (!levels.includes(level)) return fail(id, -32602, "Invalid level");
    const scope = {};
    for (const [arg, field] of [["campaign_id", "campaignId"], ["adsquad_id", "adsquadId"]]) {
      if (args[arg] === undefined) continue;
      const value = typeof args[arg] === "string" ? args[arg].trim() : "";
      if (!/^[A-Za-z0-9-]{1,64}$/.test(value)) return fail(id, -32602, `Invalid ${arg}`);
      scope[field] = value;
    }
    if (scope.adsquadId && !(level === "ad" || (!isMeta && level === "adsquad"))) return fail(id, -32602, "adsquad_id only applies to levels adsquad and ad");
    if (scope.adsquadId && scope.campaignId && level === "adsquad") return fail(id, -32602, "Give campaign_id or adsquad_id at level adsquad, not both");
    let daily = false;
    if (!isMeta && args.daily !== undefined) {
      // Clients holding an older copy of the tool schema send "true"/"false".
      const value = typeof args.daily === "string" ? args.daily.trim().toLowerCase() : args.daily;
      if (value !== true && value !== false && value !== "true" && value !== "false") return fail(id, -32602, "daily must be true or false");
      daily = value === true || value === "true";
    }
    if (daily && (range ? range.days > MAX_DAILY_RANGE_DAYS : datePreset === "maximum")) {
      return fail(id, -32602, `daily is limited to ${MAX_DAILY_RANGE_DAYS} days; pass a shorter since/until range`);
    }
    if (scope.campaignId && !["adsquad", "ad"].includes(level)) return fail(id, -32602, "campaign_id only applies to levels adsquad and ad");
    let actionReportTime = "conversion";
    if (!isMeta && args.action_report_time !== undefined) {
      const value = typeof args.action_report_time === "string" ? args.action_report_time.trim().toLowerCase() : "";
      if (!ACTION_REPORT_TIMES.includes(value)) return fail(id, -32602, `action_report_time must be one of ${ACTION_REPORT_TIMES.join(", ")}`);
      actionReportTime = value;
    }

    // The account must belong to this workspace.
    let account;
    try {
      const { meta, snapchat } = await getAdAccounts(workspaceId);
      account = (isMeta ? meta : snapchat).accounts.find((a) => a.id === accountId);
    } catch (e) { return toolError(`Ad accounts unavailable: ${e.message}`); }
    if (!account) return toolError(`${isMeta ? "Meta" : "Snapchat"} account ${accountId} is not connected to this workspace. Use list_ad_accounts to see valid IDs.`);

    const platform = isMeta ? "meta" : "snapchat";
    try {
      const result = isMeta
        ? await getMetaInsightsForWorkspace({ workspaceId, accountId, datePreset, level, range })
        : await getSnapchatInsightsForWorkspace({ workspaceId, accountId, datePreset, level, range, ...scope, ...(daily ? { daily } : {}), actionReportTime });
      if (!result.success) return ok({ success: false, platform, account_id: accountId, ...period, message: result.message });

      if (isMeta) {
        return ok({
          success: true,
          platform,
          account_id: accountId,
          account_name: account.name,
          ...period,
          level,
          currency: result.currency || account.currency || null,
          summary: result.summary,
          rows: result.data.map((r) => ({
            id: r.ad_id || r.adset_id || r.campaign_id || r.account_id,
            name: r.ad_name || r.adset_name || r.campaign_name || r.account_name,
            ...(level !== "campaign" && level !== "account" ? { campaign_name: r.campaign_name } : {}),
            ...(level === "ad" ? { adset_name: r.adset_name } : {}),
            spend: Number(r.spend || 0),
            impressions: Number(r.impressions || 0),
            reach: Number(r.reach || 0),
            frequency: Number(r.frequency || 0),
            clicks: Number(r.clicks || 0),
            link_clicks: Number(r.inline_link_clicks || 0),
            ctr: Number(r.ctr || 0),
            cpc: Number(r.cpc || 0),
            cpm: Number(r.cpm || 0),
            landing_page_views: r.landing_page_views,
            view_content: r.view_content,
            add_to_cart: r.add_to_cart,
            initiate_checkout: r.initiate_checkout,
            purchases: r.purchases,
            revenue: r.purchase_value,
            roas: r.roas,
            cpa: r.cpa,
            hook_rate: r.hook_rate,
            hold_rate: r.hold_rate,
            date_start: r.date_start,
            date_stop: r.date_stop
          })),
          pages_loaded: result.pages_loaded
        });
      }

      const common = {
        success: true,
        platform,
        source: result.source,
        account_id: accountId,
        account_name: account.name,
        ...period,
        level,
        currency: result.summary?.currency || account.currency || "USD",
        summary: result.summary
      };
      if (result.source === "live") {
        return ok({
          ...common,
          rows: result.rows,
          total_rows: result.rows.length,
          complete: result.complete,
          account_spend: result.account_spend,
          spend_coverage_pct: result.spend_coverage_pct,
          entities_total: result.entities_total,
          entities_skipped_out_of_range: result.entities_skipped_out_of_range,
          entities_checked: result.entities_checked,
          entities_unchecked: result.entities_unchecked,
          failed_requests: result.failed_requests,
          parents_unlisted: result.parents_unlisted,
          upstream_incomplete: result.upstream_incomplete,
          ...(result.missing_campaigns ? { missing_campaigns: result.missing_campaigns, missing_campaigns_total: result.missing_campaigns_total } : {}),
          ...(daily ? { daily: true } : {}),
          ...(result.ads_manager_note ? { ads_manager_note: result.ads_manager_note } : {}),
          extended_metrics: result.extended_metrics,
          ...(scope.campaignId ? { campaign_id: scope.campaignId } : {}),
          ...(scope.adsquadId ? { adsquad_id: scope.adsquadId } : {}),
          ...(result.complete
            ? {}
            : { note: result.missing_campaigns?.length
                ? "Not every entity could be checked in time. summary covers the checked entities only (spend_coverage_pct of account_spend). missing_campaigns lists the campaigns whose ad squads are not fully covered: ask again with campaign_id for each to complete them."
                : "Not every entity could be checked in time. summary covers the checked entities only (spend_coverage_pct of account_spend); pass campaign_id (or adsquad_id for ads) or a shorter date range for full coverage." }),
          attribution: result.attribution,
          start_time: result.start_time,
          end_time: result.end_time
        });
      }
      return ok({
        ...common,
        rows: result.rows.map(({ raw, ...r }) => r),
        total_rows: result.total_rows,
        has_more: result.has_more,
        snapshot_date: result.metric_date,
        last_synced_at: result.last_synced_at,
        is_cached_data: true,
        live_error: result.live_error,
        note: "The live Snapchat request failed, so these numbers are the most recent MetricsFlo sync for this date preset."
      });
    } catch (e) {
      return toolError(`${isMeta ? "Meta" : "Snapchat"} insights unavailable: ${e.message}`);
    }
  }

  if (name === GET_SNAPCHAT_CHANGE_HISTORY_TOOL.name) {
    const accountId = typeof args.account_id === "string" ? args.account_id.trim() : "";
    if (!accountId || accountId.length > 100 || !/^[A-Za-z0-9_-]+$/.test(accountId)) return fail(id, -32602, "Invalid account_id");
    const level = args.level ?? "adsquad";
    if (!["campaign", "adsquad", "ad"].includes(level)) return fail(id, -32602, "Invalid level");
    const ids = {};
    for (const arg of ["campaign_id", "entity_id"]) {
      if (args[arg] === undefined) continue;
      const value = typeof args[arg] === "string" ? args[arg].trim() : "";
      if (!/^[A-Za-z0-9-]{1,64}$/.test(value)) return fail(id, -32602, `Invalid ${arg}`);
      ids[arg] = value;
    }
    if (ids.entity_id && level === "ad") return fail(id, -32602, "entity_id applies to levels campaign and adsquad");
    if (level === "ad" && !ids.campaign_id) return fail(id, -32602, "level ad needs campaign_id");
    let categories = [];
    if (args.categories !== undefined) {
      if (!Array.isArray(args.categories) || args.categories.some((c) => !CHANGE_CATEGORIES.includes(c))) return fail(id, -32602, "Invalid categories");
      categories = [...new Set(args.categories)];
    }
    let account;
    try {
      const { snapchat } = await getAdAccounts(workspaceId);
      account = snapchat.accounts.find((a) => a.id === accountId);
    } catch (e) { return toolError(`Ad accounts unavailable: ${e.message}`); }
    if (!account) return toolError(`Snapchat account ${accountId} is not connected to this workspace. Use list_ad_accounts to see valid IDs.`);
    try {
      const result = await getSnapchatChangeHistoryForWorkspace({
        workspaceId, accountId, datePreset, range, level, categories,
        campaignId: ids.campaign_id || "", entityId: ids.entity_id || ""
      });
      if (!result.success) return ok({ success: false, platform: "snapchat", account_id: accountId, ...period, message: result.message });
      const { success, ...history } = result;
      return ok({
        success: true,
        platform: "snapchat",
        source: "live",
        account_id: accountId,
        account_name: account.name,
        currency: account.currency || null,
        ...period,
        ...(categories.length ? { categories } : {}),
        ...history,
        ...(history.complete ? {} : { note: "Some entities could not be checked in time or failed; pass campaign_id or entity_id, or a shorter range, for full coverage." }),
        money_note: "Budget and bid values (fields ending in _micro in Snapchat) are converted to account currency."
      });
    } catch (e) {
      return toolError(`Snapchat change history unavailable: ${e.message}`);
    }
  }

  if (name === GET_GA4_OVERVIEW_TOOL.name) {
    try {
      let propertyId = "";
      if (args.property_id !== undefined) {
        propertyId = typeof args.property_id === "string" ? args.property_id.trim().replace(/^properties\//, "") : "";
        if (!/^\d{1,20}$/.test(propertyId)) return fail(id, -32602, "Invalid property_id");
      }
      const result = await getGa4OverviewForWorkspace({ workspaceId, datePreset, range, propertyId });
      return ok({ platform: "ga4", ...period, ...result });
    } catch (e) { return toolError(`GA4 data unavailable: ${e.message}`); }
  }

  // get_performance_overview
  const clean = (value) => (typeof value === "string" ? value.trim() : "");
  if (args.all_platforms !== undefined && ![true, false, "true", "false"].includes(args.all_platforms)) return fail(id, -32602, "all_platforms must be true or false");
  const allPlatforms = args.all_platforms === true || args.all_platforms === "true";
  try {
    const extraTask = allPlatforms ? getAllPlatformsForWorkspace({ workspaceId, datePreset, range }) : null;
    extraTask?.catch(() => {});
    const overview = await getPerformanceOverviewForWorkspace({
      workspaceId,
      datePreset,
      range,
      metaAccountId: clean(args.meta_account_id),
      snapchatAccountId: clean(args.snapchat_account_id)
    });
    if (extraTask) overview.all_platforms = (await extraTask)(overview);
    const text = JSON.stringify(overview);
    if (text.length > 512000) return toolError("Overview too large; pass meta_account_id or snapchat_account_id to narrow it");
    return rpc(id, { content: [{ type: "text", text }] });
  } catch (e) {
    return toolError(`Performance overview unavailable: ${e.message}`);
  }
}
