
import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { encryptSecret } from "../../../../lib/tokenEncryption.mjs";
import { createOAuthState, setOAuthStateCookie } from "../../../../lib/oauthFoundation.mjs";
import { googleAdsConfiguration, GOOGLE_ADS_SCOPE } from "../../../../lib/googleAdsApi.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  try {
    const { user, workspace } = await getActiveWorkspace(request);
    if (!["owner", "admin"].includes(workspace.role)) return NextResponse.json({ success: false, error: "Workspace administrator required" }, { status: 403 });
    if (!googleAdsConfiguration().configured) return NextResponse.json({ success: false, error: "Google Ads setup is incomplete" }, { status: 503 });
    const redirectUri = new URL(process.env.GOOGLE_ADS_REDIRECT_URI);
    const appOrigin = process.env.NODE_ENV === "production" ? "https://www.metricsflo.com" : new URL(request.url).origin;
    if (redirectUri.origin !== appOrigin || redirectUri.pathname !== "/api/google-ads/callback") throw new Error("Invalid Google Ads callback configuration");
    const state = createOAuthState();
    const params = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri.href,
      response_type: "code", access_type: "offline", prompt: "consent", scope: GOOGLE_ADS_SCOPE, state });
    const response = setOAuthStateCookie(NextResponse.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params), "google_ads", state);
    response.cookies.set("metricsflo_google_ads_context", encryptSecret(JSON.stringify({ userId: user.id, workspaceId: workspace.id, createdAt: Date.now() })),
      { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/google-ads", maxAge: 600 });
    return response;
  } catch (error) {
    return NextResponse.json({ success: false, error: "Unable to start Google Ads connection" }, { status: error.status || 500 });
  }
}
