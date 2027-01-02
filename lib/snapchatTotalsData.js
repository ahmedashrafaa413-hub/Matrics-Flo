// Saved Snapchat account totals: reading them, and replacing them with a live answer.
import { createSupabaseAdminClient } from "./supabaseServer";
import { snapchatTimeRange } from "./mcpDateRange.mjs";
import { fetchSnapchatLiveInsights } from "./snapchatLive";
import { refreshPlan, rowsFromReport } from "./snapchatTotals.mjs";

const TABLE = "snapchat_account_totals";
const check = ({ data, error }) => { if (error) throw new Error(`Snapchat totals unavailable: ${error.message}`); return data; };

export async function readSnapchatTotals({ workspaceId, accountId, since, until }) {
  const rows = [];
  for (let from = 0; ; from += 1000) {
    const page = check(await createSupabaseAdminClient().from(TABLE).select("since,until,totals,fetched_at")
      .eq("workspace_id", workspaceId).eq("account_id", accountId).gte("since", since).lte("until", until)
      .order("since").order("until").range(from, from + 999));
    rows.push(...page);
    if (page.length < 1000) return rows;
  }
}

const running = new Map();

// Two tabs asking for the same thing share one run.
export function refreshSnapchatTotals(args) {
  const key = JSON.stringify([args.workspaceId, args.accountId, args.range]);
  if (!running.has(key)) running.set(key, refresh(args).finally(() => running.delete(key)));
  return running.get(key);
}

async function refresh({ workspaceId, accountId, token, timezone, range, timeBudgetMs }) {
  const deadline = Date.now() + timeBudgetMs;
  const pass = refreshPlan(await readSnapchatTotals({ workspaceId, accountId, ...range }), range, timezone);
  if (!pass) return false;
  const started = Date.now();
  const fetched_at = new Date(started).toISOString();
  const report = await fetchSnapchatLiveInsights({
    token, accountId, level: "account", ...snapchatTimeRange(pass), daily: pass.daily, coreOnly: true,
    // A purchase counts on the day it happened, as in Ads Manager and on the MCP server.
    actionReportTime: "conversion",
    timeBudgetMs: Math.max(0, deadline - started)
  });
  console.info(`[snapchat-totals] ${pass.since}..${pass.until} daily=${pass.daily} checked=${report.entities_checked} unchecked=${report.entities_unchecked} failed=${report.failed_requests} ms=${Date.now() - started}`);
  // A partial answer never replaces the last complete one.
  if (!report.complete) throw new Error("Snapchat report incomplete");
  check(await createSupabaseAdminClient().from(TABLE).upsert(
    rowsFromReport(pass, report.summary).map((row) => ({ workspace_id: workspaceId, account_id: accountId, ...row, fetched_at })),
    { onConflict: "workspace_id,account_id,since,until" }));
  return true;
}
