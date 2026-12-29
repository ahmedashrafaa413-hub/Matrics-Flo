const DEFAULT_ACCOUNT_IDS = new Set([
  "meta_default",
  "snapchat_default",
  "tiktok_default",
  "ga4_default",
  "salla_default",
  "crm_default"
]);

function publicAccount(connection) {
  return {
    id: connection.account_id,
    name: connection.account_name || connection.account_id,
    currency: connection.account_currency || "SAR"
  };
}

export function buildConnectionStatus(connections = []) {
  const active = connections.filter((connection) => connection?.is_active !== false);
  const forProvider = (provider) =>
    active.filter((connection) => connection.provider === provider);

  const meta = forProvider("meta");
  const snapchat = forProvider("snapchat");
  const tiktok = forProvider("tiktok");
  const ga4 = forProvider("ga4")[0] || null;
  const salla = forProvider("salla")[0] || null;
  const crm = forProvider("crm")[0] || null;

  const metaAccounts = meta
    .filter(
      (connection) =>
        connection.metadata?.connection_type === "meta_ad_account" ||
        !DEFAULT_ACCOUNT_IDS.has(connection.account_id)
    )
    .map(publicAccount);

  const snapchatAccounts = snapchat
    .filter(
      (connection) =>
        connection.metadata?.connection_type === "snapchat_ad_account" ||
        !DEFAULT_ACCOUNT_IDS.has(connection.account_id)
    )
    .map(publicAccount);

  const tiktokAccounts = tiktok
    .filter(
      (connection) =>
        connection.metadata?.connection_type === "tiktok_ad_account" ||
        !DEFAULT_ACCOUNT_IDS.has(connection.account_id)
    )
    .map(publicAccount);

  return {
    meta: {
      connected: meta.length > 0,
      accounts: metaAccounts
    },
    ga4: {
      connected: Boolean(ga4),
      property_name: ga4?.metadata?.property_name || ga4?.account_name || ""
    },
    salla: {
      connected: Boolean(salla),
      store_name: salla?.account_name || ""
    },
    crm: {
      connected: Boolean(crm),
      store_name: crm?.account_name || ""
    },
    snapchat: {
      connected: snapchat.length > 0,
      accounts: snapchatAccounts,
      account_name:
        snapchatAccounts[0]?.name || snapchat[0]?.account_name || ""
    },
    tiktok: {
      connected: tiktok.length > 0,
      accounts: tiktokAccounts,
      account_name: tiktokAccounts[0]?.name || tiktok[0]?.account_name || ""
    }
  };
}
