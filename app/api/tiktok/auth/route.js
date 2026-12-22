import { NextResponse } from "next/server";
import { requireUser } from "../../../../lib/serverAuth";
import {
  createOAuthState,
  getRequiredEnv,
  setOAuthStateCookie
} from "../../../../lib/oauthFoundation.mjs";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    await requireUser(request);
    const { TIKTOK_AUTH_URL } = getRequiredEnv(["TIKTOK_AUTH_URL"]);
    const state = createOAuthState();
    const authUrl = new URL(TIKTOK_AUTH_URL);
    authUrl.searchParams.set("state", state);
    return setOAuthStateCookie(NextResponse.redirect(authUrl), "tiktok", state);
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error.message || "Unable to start TikTok authorization" },
      { status: error.status || 500 }
    );
  }
}
