-- New campaigns proposed by the MetricsFlo MCP server (Snapchat, Meta, TikTok).
-- The AI can only insert 'pending' rows (through the server) and cancel its own
-- pending ones. A row runs only after the owner approves it on
-- /campaign-approvals with the approval PIN, and everything is created paused.
-- Server-only table: browser roles have no grants or policies.

create table if not exists public.ad_campaign_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  platform text not null check (platform in ('snapchat', 'meta', 'tiktok')),
  ad_account_id text not null,
  account_name text,
  currency text,
  name text not null,
  preview jsonb not null,
  plan jsonb not null,
  reason text,
  status text not null default 'pending'
    check (status in ('pending', 'executing', 'created', 'partial', 'rejected', 'cancelled', 'expired', 'failed', 'unknown')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  finished_at timestamptz,
  result jsonb,
  error text
);

alter table public.ad_campaign_requests enable row level security;
revoke all on table public.ad_campaign_requests from anon, authenticated;
grant all on table public.ad_campaign_requests to service_role;

create index if not exists idx_ad_campaign_requests_ws_created
  on public.ad_campaign_requests (workspace_id, created_at desc);
