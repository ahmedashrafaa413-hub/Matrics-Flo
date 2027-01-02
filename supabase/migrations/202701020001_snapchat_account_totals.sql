-- Snapchat account totals. Snapchat gives conversions per campaign only, so one
-- account total costs hundreds of requests (about 30 seconds on a large account).
-- The last complete answer is kept here so pages can show it at once while a new
-- one is fetched. A row is one day (since = until) or one whole range.
-- Server-only table: browser roles have no grants or policies.
create table if not exists public.snapchat_account_totals (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  account_id text not null,
  since date not null,
  until date not null check (until >= since),
  -- { clicks, impressions, purchases, sales } in the account's currency.
  totals jsonb not null check (jsonb_typeof(totals) = 'object'),
  fetched_at timestamptz not null,
  primary key (workspace_id, account_id, since, until)
);
alter table public.snapchat_account_totals enable row level security;
revoke all on table public.snapchat_account_totals from anon, authenticated;
grant all on table public.snapchat_account_totals to service_role;
