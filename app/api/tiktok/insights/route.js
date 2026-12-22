import { NextResponse } from "next/server";
import { fetchTikTokReport } from "../../../../lib/tiktokApi.mjs";
import { getTikTokToken } from "../../../../lib/tiktokToken";

export const dynamic = "force-dynamic";

function isoDate(date) {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Riyadh", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
}

function dateRange(preset) {
  const now = new Date();
  const end = new Date(now);
  const start = new Date(now);
  if (preset === "yesterday") { start.setDate(start.getDate() - 1); end.setDate(end.getDate() - 1); }
  else if (preset === "last_7d") start.setDate(start.getDate() - 6);
  else if (preset === "last_30d") start.setDate(start.getDate() - 29);
  else if (preset === "last_90d") start.setDate(start.getDate() - 89);
  else if (preset === "maximum") start.setDate(start.getDate() - 364);
  else if (preset === "this_month") start.setDate(1);
  return { startDate: isoDate(start), endDate: isoDate(end) };
}

export async function GET(request) {
  try {
    const url = new URL(request.url);
    const advertiserId = url.searchParams.get("account_id") || "";
    const level = url.searchParams.get("level") || "campaign";
    if (!/^\d{8,30}$/.test(advertiserId)) return NextResponse.json({ success: false, error: "Invalid TikTok account" }, { status: 400 });
    if (!["campaign", "adgroup", "ad"].includes(level)) return NextResponse.json({ success: false, error: "Invalid level" }, { status: 400 });
    const token = await getTikTokToken(request);
    if (!token) return NextResponse.json({ success: false, error: "TikTok is not connected" }, { status: 401 });
    const startDate = url.searchParams.get("since");
    const endDate = url.searchParams.get("until");
    const range = startDate && endDate ? { startDate, endDate } : dateRange(url.searchParams.get("date_preset") || "last_7d");
    const data = await fetchTikTokReport({ token, advertiserId, level, ...range });
    return NextResponse.json({ success: true, provider: "TikTok Ads", account_id: advertiserId, level, range, ...data });
  } catch (error) {
    return NextResponse.json({ success: false, error: error.message || "Failed to load TikTok performance", request_id: error.requestId || "" }, { status: error.status || 500 });
  }
}
