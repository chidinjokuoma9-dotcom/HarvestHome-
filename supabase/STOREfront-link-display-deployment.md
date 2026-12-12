# Paystack Storefront link-display deployment

Deploy this feature in the following order. Do not deploy the updated Paystack webhook before the database migration exists.

1. Apply the migration to the HarvestHome Supabase project:
   `supabase db push`
2. Deploy the public checkout initializer and verifier with JWT verification disabled (the handlers validate the request and Paystack transaction themselves):
   `supabase functions deploy paystack-storefront-link-initialize --no-verify-jwt`
   `supabase functions deploy paystack-storefront-link-verify --no-verify-jwt`
3. Deploy the updated existing webhook with its current public webhook configuration:
   `supabase functions deploy paystack-webhook --no-verify-jwt`
4. Confirm the Paystack dashboard webhook still points to the existing `paystack-webhook` endpoint. Do not create a second endpoint.
5. Test with a Paystack test-mode transaction before accepting live customer payments. Confirm a successful payment appears in the staff queue as `paid_pending_review`, then publish from `/paystack-storefront-admin.html`. Publication creates a 12-month public listing at `/paystack-storefronts`.

The storefront link-display price is fixed server-side at NGN 5,150 (515,000 kobo). The customer cannot change the amount. A successful payment does not publish automatically; an Admin must review the public URL and approve it. Storefront creation/setup remains a separate quoted service and is not included in this payment.
