# Snapchat changes through the MetricsFlo MCP server

Claude can **propose** Snapchat changes. Nothing changes on Snapchat until the
MetricsFlo owner approves the proposal on `/snap-approvals` with the approval PIN.

## Why this is safer than a shared-login MCP
- **Own Snapchat OAuth app only.** Tokens come from the workspace's Snapchat
  connection (`SNAPCHAT_CLIENT_ID` / `SNAPCHAT_CLIENT_SECRET` in Vercel, tokens
  encrypted in Supabase). No third-party login broker ever sees a token.
- **Read-only by default.** Writes need `SNAPCHAT_WRITES_ENABLED=true`, the ad
  account in `SNAPCHAT_WRITE_ACCOUNT_IDS`, and `SNAPCHAT_APPROVAL_PIN_HASH`.
- **A real human approval.** The MCP tools only insert a `pending` row. The
  approval endpoint accepts the browser session cookie only (requests with an
  `Authorization` header, which is how the MCP connector signs in, are refused),
  only the owner (`METRICSFLO_AI_OWNER_USER_ID`), only same-origin, and only
  with the PIN (PBKDF2 hash in Vercel; 5 wrong tries per 15 minutes).
- **Re-checked at approval.** The item is re-read; if it changed on Snapchat
  after the preview, or a limit would now be broken, nothing is sent.
- **Created PAUSED.** Duplicated ad squads and their ads start paused; turning
  them on is a separate approval that counts their budget.
- **Change log + undo.** Every proposal/result is in `snapchat_change_requests`
  with before/after values; `snap_propose_undo` proposes the reverse (a
  duplicate is paused, never deleted). Writes are never retried; a transport
  failure is recorded as `unknown`.

## Duplicates

- Snapchat never returns `placement_v2` on reads but requires it on create, so a
  copy uses automatic placements and the approval page says so.
- Without `start_date` the copy and its ads are created PAUSED. With `start_date`
  (tomorrow or later) one approval creates it, then turns it on last, starting at
  00:00 Riyadh that day; its daily budget counts toward the 24-hour cap.

## Tools
| Tool | What it does |
|---|---|
| `snap_list_changes` | Change log, write status and limits in force |
| `snap_propose_change` | `adsquad_budget`, `adsquad_bid`, `status`, `duplicate_adsquad` |
| `snap_propose_undo` | Reverse an applied change |

Every proposal shows the last 72 hours of Snapchat change history for the item
(edits by anyone, also in Ads Manager) and warns about edits in the last 24h.

## Limits (account currency; Vercel env, invalid value = writes off)
| Env | Default | Meaning |
|---|---|---|
| `SNAP_MAX_ADSQUAD_DAILY_BUDGET` | 600 | Highest daily budget of one ad squad |
| `SNAP_MIN_DAILY_BUDGET` | 20 | Lowest daily budget |
| `SNAP_MAX_BUDGET_STEP_PCT` | 50 | Largest budget raise in one step |
| `SNAP_MAX_BUDGET_24H_PCT` | 100 | Largest raise vs the lowest budget in the last 24h |
| `SNAP_MAX_BID` | 40 | Highest bid / target cost |
| `SNAP_MAX_BID_STEP_PCT` | 25 | Largest bid raise in one step |
| `SNAP_MAX_ADDED_BUDGET_24H` | 1000 | Most new daily budget all approved changes may add in 24h |
| `SNAP_NEW_ADSQUAD_MIN_BUDGET` / `_MAX_BUDGET` | 40 / 60 | Budget of a new (duplicated) ad squad |
| `SNAP_MAX_ADS_PER_ADSQUAD` | 4 | Ads per new ad squad |
| `SNAP_ALLOW_AUTO_BID` | false | Auto Bid is refused unless true |
| `SNAP_APPROVAL_TTL_HOURS` | 6 | A proposal expires after this |
| `SNAP_LATE_EDIT_HOUR_RIYADH` | 18 | Budget raises after this hour get a warning |

## Setup
1. Apply `supabase/migrations/202612120001_snapchat_change_requests.sql`.
2. Open `/snap-approvals/pin`, make the PIN hash in the browser, and put it in
   Vercel as `SNAPCHAT_APPROVAL_PIN_HASH` (Production).
3. Set `SNAPCHAT_WRITE_ACCOUNT_IDS` to the ad account id(s) and
   `SNAPCHAT_WRITES_ENABLED=true`, then redeploy. Remove the flag to go back to
   read-only at any time.

## Known limits
- Anyone who can edit the Vercel project (including an AI with a Vercel
  connector) could change these settings. The rule is: only the owner edits them.
- Creating campaigns or ads from new media is not included yet; duplicates
  reuse the source creatives (so music setting and link/UTMs follow the source).

Some design ideas (preview bound to item state, 24h caps, paused-by-default)
follow the MIT-licensed github.com/Usame794/snapchat-ads-mcp. No code was copied.
