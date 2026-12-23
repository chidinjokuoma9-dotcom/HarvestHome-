# HarvestHome Domains — GO54 integration foundation

## Status
Development-only foundation. No production files changed and no deployment performed.

## Confirmed GO54 integration details
- API base: `https://www.whogohost.com/host/modules/addons/DomainsReseller/api/index.php`
- Authentication headers:
  - `username`: reseller account email
  - `token`: generated server-side for each request using the permanent API key and GO54's documented hourly HMAC formula.
- Register action: `POST /order/domains/register`
- Registration requires domain, registration period, at least two nameservers, and registrant/technical/billing/admin contact records.
- Reseller wallet is prepaid; GO54 confirmed minimum initial funding of ₦1,500.
- No sandbox/staging environment is available.
- Reseller sets retail margins; live wholesale prices are visible in the GO54 reseller panel.

## Safety requirements
- Never expose the GO54 API key or generated token to browser code.
- Never call the register action to test availability.
- Do not initiate registration, transfer, renewal, or wallet funding without explicit customer/admin authorization and successful payment verification.
- Do not deploy or alter existing HarvestHome production routes as part of this foundation.
- Keep all work isolated from existing marketplace, Paystack, Supabase, seller verification, chat/calling, News & Insights, SEO and ImageKit features.

## Outstanding GO54 confirmation
The published API action list supplied so far does not show a domain availability-check action or a documented price-quote action. GO54 must confirm the exact availability/quote API operation and response format before a live search-and-checkout flow can be safely completed.

## Implementation sequence
1. Confirm availability and price-quote API actions and supported TLDs with GO54.
2. Inspect current HarvestHome routing, navigation, authentication and payment conventions before adding files or routes.
3. Build a standalone Domains search/landing experience and server-side Worker API proxy.
4. Add checkout and registration only after verified payment, using the confirmed wholesale price and customer contact details.
5. Add customer domain management and a restricted admin order/pricing view.
6. Test on the isolated branch; open a pull request for review. Do not merge/deploy without owner approval.
