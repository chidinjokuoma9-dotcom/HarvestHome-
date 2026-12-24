# HarvestHome Domains — secure checkout implementation plan

## Current state
This is a development-only, fail-closed implementation on the HarvestHome Domains PR branch. The SQL foundation and customer/admin read-only pages remain unchanged. No production deployment, live database migration, Paystack transaction, GO54 request, or wallet funding has occurred.

## Dedicated payment boundary
The new Edge Function source is:
- `supabase/functions/domains-payment-initialize/index.ts`

It is intentionally not deployed. If deployed for early route wiring, it:
- accepts POST only (plus CORS preflight);
- requires a valid Supabase user session;
- does not accept a browser-supplied amount, quote, price, or payment reference;
- performs no database writes;
- makes no Paystack or GO54 calls;
- always returns `503 DOMAIN_CHECKOUT_NOT_READY` while the provider quote integration remains unconfirmed.

This is a safety boundary, not a working payment initializer. Do not add this function to production until the complete quote and payment lifecycle is implemented and reviewed.

## Required live lifecycle (must be implemented before checkout opens)

1. **Availability and quote**
   - Confirm the exact GO54 availability and wholesale quote operations with GO54.
   - Call them only from a server-side function using the permanent API key stored as a Supabase secret.
   - Generate GO54's hourly HMAC token server-side; never expose the API key or token.
   - Normalize the domain and validate supported TLDs server-side.
   - Persist a quote snapshot: domain, action, registration years, currency, wholesale amount, HarvestHome retail amount, provider quote reference, and expiry.
   - Reject expired quotes and never accept a price supplied by the browser.

2. **Order creation and payment initialization**
   - Require a signed-in user and an unexpired quote owned by that user.
   - Create one order with a server-generated unique payment reference and an idempotency constraint.
   - Calculate NGN amount in kobo on the server from the stored quote and configured margin.
   - Initialize Paystack with the server-held secret; metadata must bind the transaction to the order ID, user ID, domain, and quote reference.
   - Persist the Paystack reference before returning the authorization URL.
   - Never reuse or modify the existing generic `paystack-initialize` function.

3. **Payment verification**
   - Verify the transaction directly with Paystack from the server.
   - Match canonical reference, order ID, user ID, amount, and NGN currency against the stored order.
   - Make verification idempotent; a repeated callback/webhook must not create duplicate domain registrations.
   - Do not treat a browser redirect or client-supplied status as proof of payment.

4. **Registrar submission**
   - Only after verified payment and a separate explicit customer confirmation, enqueue the exact paid order.
   - Recheck order ownership, quote expiry, amount, payment state, and domain availability where GO54 supports it.
   - Submit registration/transfer/renewal once, with a durable idempotency/dispatch lock.
   - GO54 registration can consume the prepaid reseller wallet. Never use registration as an availability test.
   - Record provider request/result identifiers and append audit events; do not store registrar credentials in customer-visible rows.

5. **Reconciliation and administration**
   - Webhook and scheduled reconciliation must be idempotent.
   - Admin actions must be role-checked server-side, audited, and separated from customer actions.
   - Customers may read only their own orders/domains; all writes remain server-side.
   - Handle payment success with registrar failure as a support/refund/retry state; never silently charge again.

## External blocker
The GO54 action list provided so far documents registration but not the availability-check or quote endpoint. Until GO54 supplies exact operation names, methods, parameters, response examples, supported TLDs, and price-quote semantics, the live checkout remains disabled.


## WhoGoHost update — 24 December 2026
WhoGoHost has confirmed a free GET endpoint for TLD pricing:
`https://www.whogohost.com/host/modules/addons/DomainsReseller/api/index.php/tlds/pricing`.
However, it also states that wholesale registration prices are not provided directly by the API and that the separate availability check is no longer supported through the reseller API (availability is available through its WHMCS module). The registration action performs an availability check but is a real registration action and must never be called merely to test a domain.

The endpoint response has not yet been independently validated, and the price category/field semantics are not confirmed. Therefore the checkout remains fail-closed and no returned figures may be treated as HarvestHome retail prices until reconciled with the reseller panel. No API request, registration, wallet funding, payment, or production change has been made.
