import { NextResponse } from "next/server";
import { fetchTikTokAdvertisers } from "../../../../lib/tiktokApi.mjs";
import { getTikTokToken } from "../../../../lib/tiktokToken";

export const dynamic = "force-dynamic";

export async function GET(request) {
  try {
    const token = await getTikTokToken(request);
    if (!token) {
      return NextResponse.json({ success: false, error: "Not connected to TikTok" }, { status: 401 });
    }
    const data = await fetchTikTokAdvertisers(token);
    return NextResponse.json({ success: true, provider: "TikTok Ads", data });
  } catch (error) {
    return NextResponse.json(
      { success: false, error: error.message || "Failed to load TikTok accounts" },
      { status: error.status || 500 }
    );
  }
}
