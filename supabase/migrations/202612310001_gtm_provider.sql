-- Production currently has no provider check. Preserve that configuration.
-- Older installations with the original named check retain its provider list,
-- extended for CRM and GTM.
do $$
begin
 if exists (select 1 from pg_constraint where conrelid='public.platform_connections'::regclass and conname='platform_connections_provider_check') then
  alter table public.platform_connections drop constraint platform_connections_provider_check;
  alter table public.platform_connections add constraint platform_connections_provider_check check (provider in ('meta','snapchat','salla','ga4','shopify','google_ads','tiktok','crm','gtm'));
 end if;
end $$;
