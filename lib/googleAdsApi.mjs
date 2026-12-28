
export const GOOGLE_ADS_SCOPE = "https://www.googleapis.com/auth/adwords";
export const GOOGLE_ADS_ACCOUNT_ID = "google_ads_default";
export const GOOGLE_ADS_REQUIRED = ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "GOOGLE_ADS_DEVELOPER_TOKEN", "GOOGLE_ADS_REDIRECT_URI", "TOKEN_ENCRYPTION_KEY"];
export function googleAdsConfiguration(env = process.env) {
  const missing = GOOGLE_ADS_REQUIRED.filter(key => !env[key]);
  return { configured: !missing.length, missing };
}
export function validateOAuthContext(context, { userId, workspaceId, now = Date.now() }) {
  return Boolean(context && context.userId === userId && context.workspaceId === workspaceId &&
    Number.isFinite(context.createdAt) && now >= context.createdAt && now - context.createdAt <= 600000);
}
export async function googleAdsJson(path, { accessToken, developerToken, fetchImpl = fetch, version = "v26" }) {
  if (!accessToken || !developerToken) throw new Error("Google Ads credentials are not configured");
  // Only the account-discovery operation is allowed in this initial connector.
  if (path !== "customers:listAccessibleCustomers" || !/^v\d+$/.test(version)) throw new Error("Unsupported Google Ads operation");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 20000);
  try {
    const response = await fetchImpl("https://googleads.googleapis.com/" + version + "/" + path, {
      method: "GET", cache: "no-store", redirect: "error", signal: controller.signal,
      headers: { Authorization: "Bearer " + accessToken, "developer-token": developerToken, Accept: "application/json" }
    });
    const data = await response.json().catch(() => null);
    if (!response.ok || !data) {
      const error = new Error("Google Ads account discovery failed");
      error.status = response.status === 401 ? 401 : 502;
      throw error;
    }
    if (!Array.isArray(data.resourceNames)) throw new Error("Invalid Google Ads account response");
    return [...new Set(data.resourceNames.map(name => /^customers\/(\d{10})$/.exec(name)?.[1]).filter(Boolean))]
      .map(id => ({ id, name: id, discovery: "direct_access" }));
  } finally { clearTimeout(timer); }
}
