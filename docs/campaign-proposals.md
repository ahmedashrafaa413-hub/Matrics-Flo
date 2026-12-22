# New campaigns through the MetricsFlo MCP server

Claude can **propose** a purchase campaign on Snapchat, Meta or TikTok. Nothing is
created until the MetricsFlo owner approves it on `/campaign-approvals` with the
same approval PIN as Snapchat changes, and everything is then created paused.

It uses the workspace's own connections (own Snapchat, Meta and TikTok apps).

## How it stays safe
- **Off by default.** An ad account must be listed in `CAMPAIGN_CREATE_ACCOUNTS`
  and `SNAPCHAT_APPROVAL_PIN_HASH` must be set.
- **Small spec, no raw fields.** Claude sends names, budgets, bids, audiences and
  the ids of current ads. The server copies creative, pixel, country and
  placements from those ads, and refuses unknown fields.
- **What is approved is what is sent.** The full request is stored with the
  proposal; only the start time is set again at approval.
- **Same approval guards** as `docs/snapchat-write-tools.md`: browser session
  only, owner only, same-origin, PIN, 5 tries per 15 minutes shared by both pages.
- **No retries.** The run stops at the first failed step and records what exists
  (`partial`). No answer from a platform is recorded as `unknown`.

## Tools
| Tool | What it does |
|---|---|
| `list_campaign_assets` | Current ads, new Snapchat videos and audiences to build from |
| `propose_campaign` | Saves a proposal and returns `approve_url` |
| `list_campaign_proposals` | Status and created ids |
| `cancel_campaign_proposal` | Withdraws a pending proposal |
| `get_tiktok_insights` | TikTok numbers by campaign, ad group or ad |

## Limits per ad set (at most 3 ad sets with 4 ads each)
| Platform | Daily budget | Bid |
|---|---|---|
| Snapchat | 40-60 USD | Target Cost or Max Bid, up to 40 USD. No Auto Bid |
| Meta | 20-60 USD | Lowest cost, no bid |
| TikTok | 150-225 SAR | Target cost, 10-80 SAR |

A landing page must be one the account already advertises. A proposal expires
after 6 hours.

## Setup
1. Apply `supabase/migrations/202612220001_ad_campaign_requests.sql`.
2. In Vercel (Production) set `CAMPAIGN_CREATE_ACCOUNTS`, for example
   `snapchat:<ad account id>,meta:act_<id>,tiktok:<advertiser id>`, and redeploy.
   Remove it to switch creation off.

## Known limits
- TikTok uses the Upgraded Smart+ endpoints with manual targeting and bids; the
  older ones stop creating sales campaigns on 2027-01-01.
- On Meta, flexible, carousel and existing-post ads can be reused only unchanged.
- Google Ads is not connected to MetricsFlo.
