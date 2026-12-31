
import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { decryptSecret } from "../../../../lib/tokenEncryption.mjs";
import { verifyOAuthState, clearOAuthStateCookie } from "../../../../lib/oauthFoundation.mjs";
import { upsertPlatformConnection } from "../../../../lib/platformConnections";
import { validateOAuthContext, GTM_SCOPE, GTM_ACCOUNT_ID, gtmConfiguration } from "../../../../lib/gtmApi.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  const origin = process.env.NODE_ENV === "production" ? "https://www.metricsflo.com" : new URL(request.url).origin;
  const finish = (status) => {
    const response = clearOAuthStateCookie(NextResponse.redirect(origin + "/connections?gtm=" + status), "gtm");
    response.cookies.set("metricsflo_gtm_context", "", { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/gtm", maxAge: 0 });
    return response;
  };
  try {
    const { user, workspace } = await getActiveWorkspace(request);
    const params = new URL(request.url).searchParams;
    if (!["owner", "admin"].includes(workspace.role) || !verifyOAuthState(request, "gtm", params.get("state"))) return finish("invalid_state");
    const context = JSON.parse(decryptSecret(request.cookies.get("metricsflo_gtm_context")?.value || "") || "null");
    if (!validateOAuthContext(context, { userId: user.id, workspaceId: workspace.id })) return finish("workspace_changed");
    if (params.has("error")) return finish("denied");
    if (!params.get("code") || !gtmConfiguration().configured) return finish("setup_required");
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    let response, data;
    try {
      response = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", cache: "no-store", redirect: "error", signal: controller.signal,
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code: params.get("code"), client_id: process.env.GOOGLE_CLIENT_ID,
          client_secret: process.env.GOOGLE_CLIENT_SECRET, redirect_uri: process.env.GTM_REDIRECT_URI, grant_type: "authorization_code" })
      });
      data = await response.json();
    } finally { clearTimeout(timer); }
    if (!response.ok || !data.access_token || !String(data.scope || "").split(" ").includes(GTM_SCOPE)) return finish("authorization_failed");
    // Do not mix a new Google identity with a previous identity\'s refresh token.
    const refreshToken = data.refresh_token;
    if (!refreshToken) return finish("consent_required");
    await upsertPlatformConnection({ request, provider: "gtm", accountId: GTM_ACCOUNT_ID, accountName: "Google Tag Manager",
      accessToken: data.access_token, refreshToken, expiresAt: new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString(),
      scopes: [GTM_SCOPE], metadata: { mode: "read_only" } });
    return finish("connected");
  } catch { return finish("connection_failed"); }
}
