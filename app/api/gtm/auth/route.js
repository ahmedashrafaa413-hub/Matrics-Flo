
import { NextResponse } from "next/server";
import { getActiveWorkspace } from "../../../../lib/workspace";
import { encryptSecret } from "../../../../lib/tokenEncryption.mjs";
import { createOAuthState, setOAuthStateCookie } from "../../../../lib/oauthFoundation.mjs";
import { gtmConfiguration, GTM_SCOPE } from "../../../../lib/gtmApi.mjs";
export const dynamic = "force-dynamic";
export async function GET(request) {
  try {
    const { user, workspace } = await getActiveWorkspace(request);
    if (!["owner", "admin"].includes(workspace.role)) return NextResponse.json({ success: false, error: "Workspace administrator required" }, { status: 403 });
    if (!gtmConfiguration().configured) return NextResponse.json({ success: false, error: "Google Tag Manager setup is incomplete" }, { status: 503 });
    const redirectUri = new URL(process.env.GTM_REDIRECT_URI);
    const appOrigin = process.env.NODE_ENV === "production" ? "https://www.metricsflo.com" : new URL(request.url).origin;
    if (redirectUri.origin !== appOrigin || redirectUri.pathname !== "/api/gtm/callback") throw new Error("Invalid Google Tag Manager callback configuration");
    const state = createOAuthState();
    const params = new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, redirect_uri: redirectUri.href,
      response_type: "code", access_type: "offline", prompt: "consent", scope: GTM_SCOPE, state });
    const response = setOAuthStateCookie(NextResponse.redirect("https://accounts.google.com/o/oauth2/v2/auth?" + params), "gtm", state);
    response.cookies.set("metricsflo_gtm_context", encryptSecret(JSON.stringify({ userId: user.id, workspaceId: workspace.id, createdAt: Date.now() })),
      { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/api/gtm", maxAge: 600 });
    return response;
  } catch (error) {
    return NextResponse.json({ success: false, error: "Unable to start Google Tag Manager connection" }, { status: error.status || 500 });
  }
}
