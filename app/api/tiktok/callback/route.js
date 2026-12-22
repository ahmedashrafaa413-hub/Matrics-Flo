import { NextResponse } from "next/server";
import { requireUser } from "../../../../lib/serverAuth";
import { upsertPlatformConnection } from "../../../../lib/platformConnections";
import { fetchTikTokAdvertisers } from "../../../../lib/tiktokApi.mjs";
import { saveTikTokConnectionFromOAuth } from "../../../../lib/tiktokToken";
import {
  clearOAuthStateCookie,
  getAppUrl,
  getRequiredEnv,
  verifyOAuthState
} from "../../../../lib/oauthFoundation.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  const url = new URL(request.url);
  const authCode = url.searchParams.get("auth_code") || url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const error = url.searchParams.get("error") || url.searchParams.get("message") || "";
  const appUrl = getAppUrl(request);

  try {
    await requireUser(request);
  } catch {
    return NextResponse.redirect(`${appUrl}/login?next=${encodeURIComponent("/connections")}`);
  }
  if (!verifyOAuthState(request, "tiktok", state)) {
    return NextResponse.redirect(`${appUrl}/connections?tiktok_error=Invalid+OAuth+state`);
  }
  if (error || !authCode) {
    return NextResponse.redirect(
      `${appUrl}/connections?tiktok_error=${encodeURIComponent(error || "Missing authorization code")}`
    );
  }

  try {
    const { TIKTOK_APP_ID, TIKTOK_APP_SECRET } = getRequiredEnv([
      "TIKTOK_APP_ID",
      "TIKTOK_APP_SECRET"
    ]);
    const tokenResponse = await fetch(
      "https://business-api.tiktok.com/open_api/v2.0/oauth2/access_token/",
      {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          app_id: TIKTOK_APP_ID,
          secret: TIKTOK_APP_SECRET,
          auth_code: authCode,
          is_long_term: true,
          return_advertiser_ids: true
        })
      }
    );
    const tokenPayload = await tokenResponse.json().catch(() => ({}));
    const token = tokenPayload.data?.access_token;
    if (!tokenResponse.ok || Number(tokenPayload.code || 0) !== 0 || !token) {
      throw new Error(tokenPayload.message || "TikTok access token exchange failed");
    }

    const advertiserIds = tokenPayload.data?.advertiser_ids || [];
    const saved = await saveTikTokConnectionFromOAuth({
      request,
      accessToken: token,
      scopes: tokenPayload.data?.scope || [],
      metadata: { source: "tiktok_oauth_callback", advertiser_ids: advertiserIds }
    });
    if (!saved.saved_to_db) throw new Error("TikTok connection was not saved to the workspace");

    const advertisers = await fetchTikTokAdvertisers(token, advertiserIds);
    for (const account of advertisers) {
      await upsertPlatformConnection({
        request,
        provider: "tiktok",
        accountId: account.id,
        accountName: account.name,
        accountCurrency: account.currency,
        accessToken: "",
        metadata: {
          connection_type: "tiktok_ad_account",
          parent_connection_id: saved.connection?.id,
          status: account.status,
          timezone: account.timezone
        }
      });
    }

    return clearOAuthStateCookie(
      NextResponse.redirect(`${appUrl}/connections?tiktok=connected`),
      "tiktok"
    );
  } catch (error) {
    return NextResponse.redirect(
      `${appUrl}/connections?tiktok_error=${encodeURIComponent(error.message || "TikTok connection failed")}`
    );
  }
}
