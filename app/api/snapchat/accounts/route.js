import { NextResponse } from "next/server";
import { getSnapchatToken } from "../../../../lib/snapchatToken";
import { createSupabaseAdminClient } from "../../../../lib/supabaseServer";
import {
  getPlatformConnection,
  upsertPlatformConnection
} from "../../../../lib/platformConnections";

export const dynamic = "force-dynamic";

const SNAPCHAT_API_BASE = "https://adsapi.snapchat.com/v1";

function jsonResponse(payload, status = 200) {
  return NextResponse.json(payload, { status });
}

async function snapFetch(path, token) {
  const url = `${SNAPCHAT_API_BASE}${path}`;

  const response = await fetch(url, {
    method: "GET",
    cache: "no-store",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/json"
    }
  });

  const text = await response.text();

  let data = null;

  try {
    data = JSON.parse(text);
  } catch {
    return {
      ok: false,
      status: response.status,
      data: null,
      error: `Snapchat API did not return JSON. Response starts with: ${text.slice(
        0,
        120
      )}`
    };
  }

  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      data,
      error:
        data?.request_status ||
        data?.debug_message ||
        data?.message ||
        `Snapchat API request failed: ${response.status}`
    };
  }

  return {
    ok: true,
    status: response.status,
    data,
    error: null
  };
}

function extractOrganizations(data) {
  const organizations = data?.organizations || data?.organization || [];

  if (!Array.isArray(organizations)) return [];

  return organizations
    .map((item) => item?.organization || item)
    .filter((org) => org?.id);
}

function extractAdAccounts(data) {
  const adaccounts =
    data?.adaccounts || data?.ad_accounts || data?.accounts || [];

  if (!Array.isArray(adaccounts)) return [];

  return adaccounts
    .map((item) => item?.adaccount || item?.ad_account || item?.account || item)
    .filter((account) => account?.id);
}

function normalizeAccount(account, organizationId = "") {
  return {
    id: account.id,
    name: account.name || account.account_name || "Snapchat Account",
    currency: account.currency || account.account_currency || "USD",
    org_id: account.organization_id || organizationId,
    status: account.status || account.account_status || "UNKNOWN",
    timezone: account.timezone || "Asia/Riyadh"
  };
}

async function saveAccountsToWorkspace(request, accounts) {
  const { workspace, connection: defaultConnection } = await getPlatformConnection({
    request,
    provider: "snapchat",
    accountId: "snapchat_default",
    requireConnected: false
  });

  if (!defaultConnection?.access_token && !defaultConnection?.refresh_token) {
    return {
      saved: 0,
      skipped: accounts.length,
      reason: "No default Snapchat workspace connection found"
    };
  }

  // Every write checks the session again, so only new or changed accounts are saved.
  const { data: existing } = await createSupabaseAdminClient()
    .from("platform_connections")
    .select("account_id,account_name,account_currency,is_active,metadata")
    .eq("workspace_id", workspace.id)
    .eq("provider", "snapchat");
  const known = new Map((existing || []).map((row) => [row.account_id, row]));
  const unchanged = (account) => {
    const row = known.get(account.id);
    return Boolean(row?.is_active) && row.account_name === account.name && row.account_currency === (account.currency || "USD") &&
      row.metadata?.organization_id === account.org_id && row.metadata?.status === account.status &&
      row.metadata?.timezone === account.timezone && row.metadata?.parent_connection_id === defaultConnection.id;
  };

  let saved = 0;
  const errors = [];

  await Promise.all(accounts.map(async (account) => {
    if (unchanged(account)) { saved += 1; return; }
    try {
      await upsertPlatformConnection({
        request,
        provider: "snapchat",
        accountId: account.id,
        accountName: account.name,
        accountCurrency: account.currency || "USD",
        accessToken: "",
        refreshToken: "",
        tokenType: defaultConnection.token_type || "Bearer",
        expiresAt: null,
        scopes: [],
        metadata: {
          organization_id: account.org_id,
          status: account.status,
          timezone: account.timezone,
          parent_connection_id: defaultConnection.id,
          connection_type: "snapchat_ad_account"
        }
      });

      saved += 1;
    } catch (error) {
      errors.push({
        account_id: account.id,
        account_name: account.name,
        error: error.message
      });
    }
  }));

  return {
    saved,
    skipped: accounts.length - saved,
    errors
  };
}

export async function GET(request) {
  try {
    const token = await getSnapchatToken(request);

    if (!token) {
      return jsonResponse(
        {
          success: false,
          error: "Missing Snapchat access token. Please reconnect Snapchat.",
          data: [],
          accounts: []
        },
        401
      );
    }

    const orgsResult = await snapFetch("/me/organizations", token);

    if (!orgsResult.ok) {
      return jsonResponse(
        {
          success: false,
          error: orgsResult.error,
          status: orgsResult.status,
          data: [],
          accounts: []
        },
        orgsResult.status || 500
      );
    }

    const organizations = extractOrganizations(orgsResult.data);

    if (!organizations.length) {
      return jsonResponse({
        success: true,
        provider: "Snapchat Ads",
        warning: "No Snapchat organizations found for this token.",
        data: [],
        accounts: []
      });
    }

    const allAccounts = [];
    const errors = [];

    const accountResults = await Promise.all(organizations.map((org) =>
      snapFetch(`/organizations/${encodeURIComponent(org.id)}/adaccounts`, token)));

    for (const [index, org] of organizations.entries()) {
      const accountsResult = accountResults[index];

      if (!accountsResult.ok) {
        errors.push({
          organization_id: org.id,
          status: accountsResult.status,
          error: accountsResult.error
        });
        continue;
      }

      const accounts = extractAdAccounts(accountsResult.data).map((account) =>
        normalizeAccount(account, org.id)
      );

      allAccounts.push(...accounts);
    }

    const uniqueAccounts = Array.from(
      new Map(allAccounts.map((account) => [account.id, account])).values()
    );

    const saveResult = await saveAccountsToWorkspace(request, uniqueAccounts);

    return jsonResponse({
      success: true,
      provider: "Snapchat Ads",
      version: "snapchat-accounts-workspace-v1",
      organizations: organizations.map((org) => ({
        id: org.id,
        name: org.name || org.organization_name || "Organization"
      })),
      count: uniqueAccounts.length,
      saved_to_platform_connections: saveResult.saved,
      save_errors: saveResult.errors || [],
      data: uniqueAccounts,
      accounts: uniqueAccounts,
      errors
    });
  } catch (error) {
    return jsonResponse(
      {
        success: false,
        error: error.message || "Failed to load Snapchat accounts",
        data: [],
        accounts: []
      },
      error.status || 500
    );
  }
}
