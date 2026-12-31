-- Extend existing provider allowlist without removing existing providers.
alter table public.platform_connections drop constraint if exists platform_connections_provider_check;
alter table public.platform_connections add constraint platform_connections_provider_check check (provider in ('meta','snapchat','salla','ga4','shopify','google_ads','tiktok','gtm'));
