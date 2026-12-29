// What an AI client that signed in through OAuth may do with the owner's token.
// Supabase puts the OAuth client's ID in the access token as `client_id`; a
// token from a normal website login has none.

// The Claude and ChatGPT connectors registered before read-only clients existed.
// Every other client is read-only, so a newly registered one starts locked.
const FULL_ACCESS_CLIENTS = new Set([
  "f56ab7f7-f12c-4d50-a146-bc14ebb95427", // MetricsFlo Claude Connector
  "a86e989b-d668-481a-8105-6fc1a74d9f39", // MetricsFlo Claude Connector V2
  "2bf4a17b-bed2-49ad-a010-75a2a4137be5", // MetricsFlo ChatGPT Business
  "fbda56b8-ead9-43af-8f4f-648c5765a59f" // MetricsFlo ChatGPT Business v2
]);

// An allowlist: a tool added later stays closed to read-only clients until it is listed here.
export const READ_ONLY_TOOLS = new Set([
  "list_accounts", "list_workspaces", "list_fields", "list_ad_accounts",
  "get_performance_overview", "get_meta_insights", "get_snapchat_insights",
  "get_snapchat_change_history", "get_ga4_overview", "get_tiktok_insights",
  "get_google_ads_insights", "get_google_ads_change_history", "get_store_sales",
  "snap_list_changes", "list_campaign_assets", "list_campaign_proposals"
]);

// The OAuth client a token was issued to, or null for a website login. This only
// decodes: the caller must have had the token verified. A token that cannot be
// decoded counts as an unknown client, never as a website login.
export function oauthClientId(token) {
  try {
    const claims = JSON.parse(Buffer.from(String(token).split(".")[1], "base64url").toString("utf8"));
    if (!claims || typeof claims !== "object") return "unknown";
    return claims.client_id === undefined || claims.client_id === null ? null : String(claims.client_id) || "unknown";
  } catch { return "unknown"; }
}

export function isReadOnlyClient(clientId) {
  return clientId !== null && !FULL_ACCESS_CLIENTS.has(clientId);
}

export function clientMayUseTool(clientId, toolName) {
  return !isReadOnlyClient(clientId) || READ_ONLY_TOOLS.has(toolName);
}
