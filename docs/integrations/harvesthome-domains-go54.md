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


## WhoGoHost response received — 24 December 2026
WhoGoHost has now confirmed:
- The standalone domain-availability check is no longer supported through its reseller API.
- Availability checking is available through its WHMCS module. HarvestHome is a custom Cloudflare Worker/Supabase platform and does not use WHMCS, so this is not directly usable as-is.
- The registration endpoint checks availability as part of the registration action. **Do not use registration as a search/availability test** because it can submit a real registration and consume the prepaid reseller wallet.
- A public GET pricing endpoint is available at:
  `/tlds/pricing` under the existing reseller API base. WhoGoHost says it returns pricing information at no charge.
- WhoGoHost explicitly says wholesale registration prices are not provided directly by the API. The reseller panel remains the stated source for live wholesale costs.

### Implementation consequence
The pricing endpoint is a confirmed source to investigate, but its response fields and whether the returned figures are retail, standard, or reseller-facing have not yet been verified. Do not display these figures as HarvestHome customer prices or calculate profit from them until the response format and price category are confirmed. No domain registration, wallet debit, payment, or live availability test is authorized by this response.

### Safe next steps
1. Obtain and validate a sample response from the GET TLD pricing endpoint.
2. Reconcile the returned prices against the reseller panel's wholesale costs and confirm supported TLDs.
3. Build the customer-facing price catalogue using verified cost + an explicit HarvestHome margin.
4. Keep live availability and checkout disabled unless WhoGoHost provides a non-destructive availability mechanism compatible with this custom platform, or confirms an approved alternative.


## Admin-only TLD pricing feed diagnostic — implementation added
- Worker route: `GET /api/domains/tld-pricing`.
- Requires a valid signed-in Supabase session and verifies the caller's `profiles.role = Admin` server-side.
- Fetches only WhoGoHost's published `GET /tlds/pricing` endpoint, with a 10-second timeout and a 500 KB response cap.
- Returns parsed JSON to the admin-only Domains panel for inspection; it labels the price category as unverified.
- The customer-facing Domains page does not consume or display this feed.
- No GO54 reseller API credentials are required or exposed for this public pricing endpoint.
- The diagnostic performs no availability checks, registration, transfer, renewal, payment, or wallet operation.
- This code is on the development PR only. It has not been deployed, and the upstream response could not be independently fetched from this environment. The admin panel can validate the response once the PR is deployed through the normal review process.
