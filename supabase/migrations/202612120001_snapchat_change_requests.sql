-- Snapchat changes proposed by the MetricsFlo MCP server.
-- The AI can only insert 'pending' rows (through the server). A row runs only
-- after the owner approves it on /snap-approvals with the approval PIN.
-- Applied rows are the change log (before/after values, who approved, result).
-- Server-only table: browser roles have no grants or policies.

create table if not exists public.snapchat_change_requests (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  ad_account_id text not null,
  kind text not null check (kind in ('adsquad_budget', 'adsquad_bid', 'status', 'duplicate_adsquad')),
  entity_level text not null check (entity_level in ('campaign', 'adsquad', 'ad')),
  entity_id text not null,
  entity_name text,
  campaign_name text,
  params jsonb not null default '{}'::jsonb,
  before jsonb,
  after jsonb,
  state jsonb,
  summary text not null,
  reason text,
  warnings jsonb not null default '[]'::jsonb,
  recent_changes jsonb not null default '[]'::jsonb,
  added_daily_budget numeric not null default 0,
  currency text,
  undo_of uuid references public.snapchat_change_requests(id) on delete set null,
  status text not null default 'pending'
    check (status in ('pending', 'executing', 'applied', 'rejected', 'expired', 'stale', 'failed', 'unknown')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  decided_at timestamptz,
  decided_by uuid references auth.users(id) on delete set null,
  applied_at timestamptz,
  result jsonb,
  error text
);

alter table public.snapchat_change_requests enable row level security;
revoke all on table public.snapchat_change_requests from anon, authenticated;
grant all on table public.snapchat_change_requests to service_role;

create index if not exists idx_snapchat_change_requests_ws_created
  on public.snapchat_change_requests (workspace_id, created_at desc);

create index if not exists idx_snapchat_change_requests_account_applied
  on public.snapchat_change_requests (ad_account_id, applied_at desc)
  where status = 'applied';
