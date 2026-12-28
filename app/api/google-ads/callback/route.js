
import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { decryptSecret } from "../../../../lib/tokenEncryption.mjs";
import { verifyOAuthState, clearOAuthStateCookie } from "../../../../lib/oauthFoundation.mjs";
import { upsertPlatformConnection } from "../../../../lib/platformConnections";
import { validateOAuthContext, GOOGLE_ADS_SCOPE, GOOGLE_ADS_ACCOUNT_ID, googleAdsConfiguration } from "../../../../lib/googleAdsApi.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  const origin = process.env.NODE_ENV === "production" ? "https://www.metricsflo.com" : new URL(request.url).origin;
  const finish = (status) => {
    const response = clearOAuthStateCookie(NextResponse.redirect(origin + "/connections?google_ads=" + status), "google_ads");
    response.cookies.set("metricsflo_google_ads_context", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/google-ads", maxAge: 0 });
    return response;
  };
  try {
    const { user, workspace } = await getActiveWorkspace(request);
    const params = new URL(request.url).searchParams;
    if (!["owner", "admin"].includes(workspace.role) || !verifyOAuthState(request, "google_ads", params.get("state"))) return finish("invalid_state");
    const context = JSON.parse(decryptSecret(request.cookies.get("metricsflo_google_ads_context")?.value || "") || "null");
    if (!validateOAuthContext(context, { userId: user.id, workspaceId: workspace.id })) return finish("workspace_changed");
    if (params.has("error")) return finish("denied");
    if (!params.get("code") || !googleAdsConfiguration().configured) return finish("setup_required");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let response, data;
    try {
      response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", cache: "no-store", redirect: "error", signal: controller.signal,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: params.get("code"), client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: process.env.GOOGLE_ADS_REDIRECT_URI, grant_type: "authorization_code" })
      });
      data = await response.json();
    } finally { clearTimeout(timer); }
    if (!response.ok || !data.access_token || !String(data.scope || "").split(" ").includes(GOOGLE_ADS_SCOPE)) return finish("authorization_failed");
    // Do not mix a new Google identity with a previous identity\'s refresh token.
    const refreshToken = data.refresh_token;
    if (!refreshToken) return finish("consent_required");
    await upsertPlatformConnection({ request, provider: "google_ads", accountId: GOOGLE_ADS_ACCOUNT_ID, accountName: "Google Ads",
      accessToken: data.access_token, refreshToken, expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString(),
      scopes: [GOOGLE_ADS_SCOPE], metadata: { mode: "reporting_only", discovery: "direct_access" } });
    return finish("connected");
  } catch { return finish("connection_failed"); }
}
