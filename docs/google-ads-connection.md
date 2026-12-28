# Google Ads connection — phase one

Implemented: isolated Google Ads OAuth grant per workspace, encrypted credentials, owner/admin-only authorization and disconnect, refresh, and direct-access customer discovery. GA4 connection is unchanged.

This connector has no campaign writes. Google's adwords scope is broad and not a read-only OAuth scope; use a Google user with read-only account access where possible.

## Setup
1. Enable Google Ads API in the Google Cloud project used by GOOGLE_CLIENT_ID.
2. Register https://www.metricsflo.com/api/google-ads/callback on the web OAuth client.
3. Add GOOGLE_ADS_REDIRECT_URI with that exact value.
4. On the Google Ads API Overview page in that Google Cloud project, apply for Explorer (or appropriate higher) access for production accounts. Developer tokens were sunset on September 9, 2026; do not apply through the old MCC API Center. MCC is only needed when linking/managing multiple accounts.
5. Existing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET and TOKEN_ENCRYPTION_KEY are reused.
6. Redeploy. In Connections authorize Google as workspace owner/admin; then click Discover accounts.

Until required settings exist, the authorization link remains unavailable. Never paste tokens in issues, chat, URLs or client bundles.

## Verification still required
- Consent cancellation, wrong user, changed workspace and expired state.
- Refresh, reconnect without a new refresh token must request fresh consent rather than mixing identities, disconnect and cross-workspace isolation.
- Cloud project production access and live direct account discovery.
- Current platform_connections schema compatibility (the initial migration and current helper use different legacy column names; existing providers already use the helper).

## Follow-up
MCC child-account discovery, account selection, GAQL campaign reporting, pagination, currency/timezone normalization, Ads dashboard and overview totals. Direct-access discovery must never be described as complete MCC coverage.

## Official references
- https://developers.google.com/google-ads/api/rest/auth
- https://developers.google.com/google-ads/api/docs/account-management/listing-accounts

Current onboarding reference: https://developers.google.com/google-ads/api/docs/api-policy/developer-token
