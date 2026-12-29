-- Store sales by hour. The CRM only reports whole days, so hours come from
-- two places: an orders file the owner uploads (exact, already added up per hour,
-- no order or customer data), and a reading of the day's running total that is
-- taken every hour. Server-only tables: browser roles have no grants or policies.

create table if not exists public.store_hour_days (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  day date not null,
  -- 24 pairs [orders, revenue SAR], hour 0 to 23 in Asia/Riyadh.
  hours jsonb not null check (jsonb_typeof(hours) = 'array' and jsonb_array_length(hours) = 24),
  imported_at timestamptz not null default now(),
  primary key (workspace_id, day)
);

create table if not exists public.store_hour_readings (
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  day date not null,
  -- Hours of the day already finished at the reading: 1 = after 00:00-00:59, 24 = the whole day.
  closed_hours smallint not null check (closed_hours between 1 and 24),
  orders integer not null,
  revenue numeric not null,
  read_at timestamptz not null default now(),
  primary key (workspace_id, day, closed_hours)
);

alter table public.store_hour_days enable row level security;
alter table public.store_hour_readings enable row level security;
revoke all on table public.store_hour_days, public.store_hour_readings from anon, authenticated;
grant all on table public.store_hour_days, public.store_hour_readings to service_role;

-- The hourly job. Its secret is made here and never leaves the database except
-- in the job's own request, which the app checks with is_job_secret().
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net;

do $$
begin
  if not exists (select 1 from vault.secrets where name = 'store_hours_job') then
    perform vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'store_hours_job', 'Hourly store reading');
  end if;
end $$;

create or replace function public.is_job_secret(p_name text, p_secret text)
returns boolean language sql security definer set search_path = '' as $$
  select exists (select 1 from vault.decrypted_secrets where name = p_name and decrypted_secret = p_secret);
$$;
revoke all on function public.is_job_secret(text, text) from public, anon, authenticated;
grant execute on function public.is_job_secret(text, text) to service_role;

-- Minute 1 closes the hour; minute 6 only fills in if minute 1 failed.
select cron.schedule('store-hours', '1,6 * * * *', $job$
  select net.http_post(
    url := 'https://www.metricsflo.com/api/store/hours/capture',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-job-secret',
      (select decrypted_secret from vault.decrypted_secrets where name = 'store_hours_job')),
    body := '{}'::jsonb,
    timeout_milliseconds := 55000
  );
$job$);
