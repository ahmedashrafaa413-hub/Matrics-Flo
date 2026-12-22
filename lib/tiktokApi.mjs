const BASE_URL = "https://business-api.tiktok.com/open_api";

export function buildTikTokApiUrl(path, params = {}, version = "v1.3") {
  const cleanPath = String(path).replace(/^\/+|\/+$/g, "");
  const url = new URL(`${BASE_URL}/${version}/${cleanPath}/`);
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === null || value === "") continue;
    url.searchParams.set(key, typeof value === "string" ? value : JSON.stringify(value));
  }
  return url.toString();
}

export async function fetchTikTokApi({ path, token, params = {}, version = "v1.3" }) {
  const response = await fetch(buildTikTokApiUrl(path, params, version), {
    cache: "no-store",
    headers: { "Access-Token": token }
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || Number(payload.code || 0) !== 0) {
    throw new Error(payload.message || `TikTok API request failed (HTTP ${response.status})`);
  }
  return payload;
}

export async function fetchTikTokAdvertisers(token, fallbackIds = []) {
  let advertiserIds = Array.from(new Set(fallbackIds.map(String).filter(Boolean)));
  if (!advertiserIds.length) {
    const result = await fetchTikTokApi({ path: "oauth2/advertiser/get", token });
    advertiserIds = (result.data?.list || result.data?.advertiser_ids || [])
      .map((item) => String(item.advertiser_id || item.id || item))
      .filter(Boolean);
  }
  if (!advertiserIds.length) return [];

  try {
    const info = await fetchTikTokApi({
      path: "advertiser/info",
      token,
      params: {
        advertiser_ids: advertiserIds,
        fields: ["advertiser_id", "name", "status", "currency", "timezone"]
      }
    });
    return (info.data?.list || []).map((account) => ({
      id: String(account.advertiser_id),
      name: account.name || String(account.advertiser_id),
      currency: account.currency || "USD",
      status: account.status || "",
      timezone: account.timezone || ""
    }));
  } catch {
    return advertiserIds.map((id) => ({ id, name: id, currency: "USD" }));
  }
}
