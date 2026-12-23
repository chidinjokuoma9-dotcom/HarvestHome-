# HarvestHome Domains — GO54 integration foundation

## Status
Development-only foundation on the isolated pull-request branch. No production deployment, live database change, registrar request, or payment has been made.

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

## Data foundation added on this branch
The additive SQL migration `supabase/migrations/20261223120000_harvesthome_domains_foundation.sql` creates:
- `domain_orders`: customer order, quote snapshot, payment state and registrar processing state.
- `customer_domains`: domain ownership, expiry, nameservers and sync state.
- `domain_order_events`: append-oriented operational/audit history.

RLS permits authenticated customers to read only their own records and staff to read all records. Browser roles receive no write privileges; writes are reserved for trusted server-side functions using the Supabase service role. The migration has not been applied to the live Supabase project.

## Safety requirements
- Never expose the GO54 API key or generated token to browser code.
- Never call the register action to test availability.
- Do not initiate registration, transfer, renewal, or wallet funding without explicit customer/admin authorization and successful payment verification.
- Do not hardcode or invent availability results or registrar prices.
- Do not deploy or alter existing HarvestHome production routes as part of this foundation.
- Keep all work isolated from existing marketplace, Paystack, Supabase, seller verification, chat/calling, News & Insights, SEO and ImageKit features.

## Dashboard previews added on this branch
- `/my-domains`: authenticated customer view of their own domain records and order history.
- `/domains-admin`: read-only Admin-only view of domain orders; it checks the existing `profiles.role` value and relies on the migration's staff RLS policy.
- Both pages are noindex, use the existing public `Config.js` Supabase settings, and do not offer payment, pricing edits, or registrar commands.
- These pages are static assets and route aliases in the PR only; they are not live until reviewed and deployed.

## Outstanding GO54 confirmation
The published API action list supplied so far does not show a domain availability-check action or a documented price-quote action. GO54 must confirm the exact availability/quote API operation and response format before a live search-and-checkout flow can be safely completed.

## Next implementation sequence
1. Confirm availability and price-quote API actions and supported TLDs.
2. Build the server-side GO54 proxy and domain search only against the confirmed operations.
3. Add a dedicated Paystack domain-order initialization/verification path, isolated from existing payment services.
4. Add customer domain management and a restricted admin order/pricing view.
5. Test on the isolated branch; open a pull request for review. Do not merge/deploy without owner approval.
