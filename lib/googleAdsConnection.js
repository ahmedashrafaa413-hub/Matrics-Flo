
import { getPlatformConnection, getPlatformConnectionForWorkspace, updatePlatformConnection } from "./platformConnections";
import { GOOGLE_ADS_ACCOUNT_ID } from "./googleAdsApi.mjs";

export async function getGoogleAdsConnection(request) {
  const context = await getPlatformConnection({ request, provider: "google_ads", accountId: GOOGLE_ADS_ACCOUNT_ID, requireConnected: false });
  if (!context.connection) return context;
  return { ...context, connection: await withFreshToken(context.connection, context.workspace.id) };
}

// For callers without cookies (MCP), after the workspace was authorized.
export async function getGoogleAdsConnectionForWorkspace(workspaceId) {
  const connection = await getPlatformConnectionForWorkspace({ workspaceId, provider: "google_ads", accountId: GOOGLE_ADS_ACCOUNT_ID, requireConnected: false });
  return connection ? withFreshToken(connection, workspaceId) : null;
}

async function withFreshToken(connection, workspaceId) {
  const expiry = Date.parse(connection.expires_at || "");
  if (connection.access_token && Number.isFinite(expiry) && expiry > Date.now() + 60000) return connection;
  if (!connection.refresh_token) throw new Error("Reconnect Google Ads");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST", cache: "no-store", redirect: "error", signal: controller.signal,
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ client_id: process.env.GOOGLE_CLIENT_ID, client_secret: process.env.GOOGLE_CLIENT_SECRET,
        refresh_token: connection.refresh_token, grant_type: "refresh_token" })
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok || !data.access_token) throw new Error("Reconnect Google Ads");
    return await updatePlatformConnection({ workspaceId, connectionId: connection.id,
      updates: { access_token: data.access_token, expires_at: new Date(Date.now() + Number(data.expires_in || 3600) * 1000).toISOString() } });
  } finally { clearTimeout(timer); }
}
