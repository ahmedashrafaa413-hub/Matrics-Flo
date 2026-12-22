import {
  getPlatformConnection,
  getPlatformConnectionForWorkspace,
  upsertPlatformConnection
} from "./platformConnections";

const DEFAULT_ACCOUNT_ID = "tiktok_default";

export async function getTikTokToken(request) {
  const { connection } = await getPlatformConnection({
    request,
    provider: "tiktok",
    accountId: DEFAULT_ACCOUNT_ID,
    requireConnected: false
  });
  return connection?.access_token || null;
}

export async function getTikTokTokenForWorkspace(workspaceId) {
  const connection = await getPlatformConnectionForWorkspace({
    workspaceId,
    provider: "tiktok",
    accountId: DEFAULT_ACCOUNT_ID,
    requireConnected: false
  });
  return connection?.access_token || null;
}

export async function saveTikTokConnectionFromOAuth({ request, accessToken, scopes = [], metadata = {} }) {
  const { workspace, connection } = await upsertPlatformConnection({
    request,
    provider: "tiktok",
    accountId: DEFAULT_ACCOUNT_ID,
    accountName: "TikTok Ads Connection",
    accountCurrency: "USD",
    accessToken,
    refreshToken: "",
    tokenType: "Bearer",
    expiresAt: null,
    scopes,
    metadata
  });
  return { saved_to_db: Boolean(connection?.id), workspace_id: workspace?.id, connection };
}
