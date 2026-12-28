# Unified platform spend

The performance overview now lists Meta, Snapchat, TikTok and Google Ads separately with a SAR sum. Scope is one explicitly selected advertising account per platform, not every account or brand accessible to the user.

Snapchat spend is read from the live account TOTAL stats endpoint with fields=spend. Raw micros are divided by 1,000,000 exactly once. Cached conversions remain separate, and stale/mismatched cached Snapchat conversion figures are suppressed.

TikTok uses a spend-only campaign report, including every returned page up to a bounded 20-page limit. Any failure or truncated report is unavailable, never a zero. Account currency is fetched from advertiser metadata.

Google uses read-only GAQL customer cost_micros reports, validates direct/MCC account access and shows discovered customer names. MCC children are included without adding manager spend or duplicating a customer. Production reporting still requires Google's API access approval.

SAR remains SAR; USD uses 3.75. Other currency conversion remains unavailable until an approved FX source/rate is provided. Original amount/currency remain visible. Date labels apply to each provider's account timezone; Snapchat uses explicit Riyadh boundaries.

All four platform slots remain visible. Missing/unselected/failed platforms prevent a full total; the UI explicitly labels the available subtotal and excludes those platforms. MER requires the complete four-platform denominator. Existing GA4 realtime and store sales are not treated as advertising spend sources.

Validation: unit tests cover totals, failures, real zero, unsupported FX, pagination and micros. Live reconciliation and selection of intended brand accounts are required before claiming Ads Manager parity.

References:
- https://developers.google.com/google-ads/api/rest/common/search
- https://developers.google.com/google-ads/api/fields/v26/customer_client
