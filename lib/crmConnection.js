// The CRM address of a workspace, stored like every other provider credential:
// platform_connections, provider="crm", encrypted in access_token.
import { getPlatformConnection, getPlatformConnectionForWorkspace, updatePlatformConnection, upsertPlatformConnection } from "./platformConnections";

const PROVIDER = "crm";
const ACCOUNT_ID = "crm_default";
export const CRM_STORE_NAME = "LORD Men's Care";

const usable = (connection) => (connection?.access_token ? { endpoint: connection.access_token, store_name: connection.account_name || CRM_STORE_NAME } : null);

export async function getCrmConnection(request) {
  const { workspace, connection } = await getPlatformConnection({ request, provider: PROVIDER, accountId: ACCOUNT_ID, requireConnected: false });
  return { workspace, crm: usable(connection) };
}

export async function getCrmConnectionForWorkspace(workspaceId) {
  return usable(await getPlatformConnectionForWorkspace({ workspaceId, provider: PROVIDER, accountId: ACCOUNT_ID, requireConnected: false }));
}

export async function saveCrmConnection({ request, endpoint }) {
  return upsertPlatformConnection({
    request, provider: PROVIDER, accountId: ACCOUNT_ID, accountName: CRM_STORE_NAME, accountCurrency: "SAR",
    accessToken: endpoint, tokenType: "url", metadata: { source: "crm_mcp" }
  });
}

export async function disconnectCrm(request) {
  const { workspace, connection } = await getPlatformConnection({ request, provider: PROVIDER, accountId: ACCOUNT_ID, requireConnected: false });
  if (connection) await updatePlatformConnection({ workspaceId: workspace.id, connectionId: connection.id, updates: { is_active: false, access_token: null } });
}
