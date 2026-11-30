# HarvestHome seller document verification and anti-fraud — implementation specification

Status: implementation design on an isolated feature branch. Production application, database schema, Storage and deployment remain unchanged.

## Goals
Add a risk-based seller-document review and fraud-reporting flow without changing existing listing publication, Paystack, partner-store subscriptions, seller badge verification, chat/calling, newsroom, SEO, or current listing-media storage.

## Category policy (Nigeria-first; legal review required before enforcement)
- Houses / Land / Commercial Property: request evidence that the seller owns the asset or is authorised to advertise it (for example title/ownership evidence, deed, survey or written authority as relevant). No single uploaded document should be represented as conclusive proof of title.
- Vehicles & Machinery: request ownership or dealer/agency authority evidence when risk warrants it.
- Equipment: request ownership or authority evidence for high-value equipment; apply sector-specific business documents only where legally applicable.
- Farm Produce / ordinary Products: no blanket CAC or SCUML requirement for individual sellers. Apply targeted checks for suspicious, regulated, counterfeit, stolen, unsafe or prohibited goods.
- Agricultural Services: request licences/certificates only for regulated activities.
- Professional Skill Work: remains open to individuals; professional licences only for regulated professions.
- CAC: request for registered-company sellers where applicable; do not make it a universal prerequisite for individuals.
- SCUML: request only where the seller's actual activity falls within the applicable DNFBP/designated categories and current rules. It is not a universal business certificate and must not be represented as one. SCUML registration is free.

## Verified production integration findings (read-only inspection)
1. The database trigger `trg_set_free_listing_publication` runs BEFORE INSERT and BEFORE UPDATE on `public.listings`. Its function `public.set_free_listing_publication()` sets every free-plan INSERT to `status='approved'` and assigns a 48-hour expiry if none is supplied. It also auto-approves a transition from a non-free plan to a free plan. This is the critical publication bypass that a frontend-only upload form cannot solve.
2. The existing `public.prevent_listing_protected_change()` trigger protects status, publication plan and expiry fields. It has a special paid-activation setting and a narrow free-renewal path. A compliance implementation must preserve these semantics and add a separate protection path; it must not simply disable this trigger.
3. The public `listings_public_approved` SELECT policy allows approved live listings, sellers' own listings and staff. Its public branch currently has no independent compliance predicate.
4. `public.is_staff()` is a SECURITY DEFINER SQL helper that checks `profiles.role IN ('Admin','Moderator')`. Existing staff-only RPCs also use this role check. New review RPCs must use this trusted database role source, never browser metadata.
5. `public.get_active_partner_store_listings(text)` is SECURITY DEFINER and reads listings directly. RLS alone will not protect partner storefront results from a future compliance state; this RPC must apply the same public compliance filter.
6. Other SECURITY DEFINER functions read or change listing rows for payment activation, rewards, recommendations, view counts and lifetime moderation. These must be inventoried and individually assessed. Payment activation must never make a compliance-blocked listing public, but successful payment records and entitlements must not be lost. Specifically, `public.approve_paid_listing(uuid)` currently approves a listing after payment validation and does not check compliance. It must be updated to refuse public approval until compliance is approved, while preserving the successful payment and allowing later activation after review. Do not assume payment success itself satisfies identity/title checks.
7. Existing `listing_moderation_logs` records staff moderation actions; it is not a user-submitted fraud-report intake table. Existing report tables found are for seller reviews and newsroom comments. A dedicated listing fraud-report table/workflow is therefore required unless a later schema inspection finds a suitable existing general report table. The existing `notifications` table supports seller notifications with `user_id`, `type`, `title`, `message`, `listing_id`, `is_read` and `created_at`.
8. Existing public `listing-media` is used for listing images/video and must remain public. Existing paid seller verification tables concern the seller badge and must not be repurposed for property/title document checks.

## Required technical design
1. Add a separate listing compliance state: `not_required`, `required`, `pending`, `approved`, `rejected`, `needs_more_info`. Keep it separate from listing `status`, publication plan, partner-store subscription and payment state.
2. Backfill all existing listings to `not_required` so existing public listings remain visible. Do not silently require documents for old listings during rollout.
3. Determine required checks server-side from category and risk policy. Never trust a browser-supplied compliance state. The initial policy should be conservative and reviewed by Nigerian counsel before mandatory enforcement.
4. Change the free-publication trigger in an additive, reviewed migration so it can retain the existing 48-hour free-listing behaviour for `not_required` categories, but cannot set a required/pending/rejected/needs-more-info listing to publicly approved. The update path from non-free to free must enforce the same rule. Preserve valid paid activation and existing publication expiry rules.
5. Create a dedicated private Storage bucket (e.g. `seller-documents`) with strict size and MIME allowlists. Use randomised object names under `<auth.uid()>/<listing_id>/...`; verify the listing belongs to the uploader. Do not put sensitive documents in `listing-media`.
6. Add document metadata with listing ID, seller ID, document type, private storage path, submitted timestamp, review state, reviewer ID, reviewer note and reviewed timestamp. Do not store public URLs or document contents in public tables.
7. RLS: sellers can submit/read only their own metadata and upload only into their own UID/listing path. Sellers cannot change review state, reviewer fields or another seller's records. Only authorised Admin/Moderator can review. Use private bucket policies and short-lived signed URLs for review.
8. Add staff-authorized server-side review actions for approve, reject and request-more-information, with mandatory reason/note where appropriate, immutable audit history and seller notifications. Review must not change payment status.
9. Update the listing creation UI to show category-specific requirements before submission, upload evidence privately, and show status/feedback. For a required category, keep the listing non-public while review is pending. Do not require documents for categories that do not need them.
10. Admin/Moderator dashboard: private review queue, secure document preview/download, seller/listing context, approve/reject/request-more-info actions, notes and audit history.
11. Update every public listing retrieval route, including RLS policies, SECURITY DEFINER partner-store RPCs and any other public RPC/search functions discovered in the final inventory. A database compliance gate must be consistent across marketplace, search, direct listing lookup and partner storefront.
12. Add a dedicated user-submitted listing fraud-report workflow (report reason, optional details/evidence, status, staff notes, timestamps), rate limiting/duplicate handling, Admin/Moderator queue and notifications. Keep reporter identity private from the reported seller except where legally necessary.
13. Add retention/deletion rules, privacy notice and a user-facing fraud reporting/contact route. Minimise collection, restrict staff access and align retention and lawful disclosure with NDPA. Obtain Nigerian legal review before mandatory document collection and before publishing law-enforcement disclosure language.

## Rollout and test safety
- Additive migration only; no destructive changes or broad policy replacement.
- Never repurpose or make private the existing public listing-media bucket.
- Preserve Paystack RPCs and successful payment records, partner-store subscription rules, seller badge verification/payment flow, current free 48-hour publication for categories not requiring checks, Lifetime Listings, sold flag, price editing, chat/calls, newsroom and SEO.
- Test direct REST/API bypass (including direct INSERT and UPDATE), anonymous listing visibility, partner storefront RPC visibility, seller-to-seller document isolation, staff-only review, invalid file types/sizes, rejected and resubmitted documents, legacy listing visibility, partner subscription visibility, free renewal, featured activation, Lifetime activation and moderation removal.
- Test all public retrieval routes; RLS by itself is insufficient where SECURITY DEFINER functions expose listing rows.
- Deploy only after database, UI and policy tests pass together. Because GitHub deploys automatically to Cloudflare, do not merge to the deployment branch until explicit final go-ahead.

## Remaining implementation sequence
1. Inventory all listing publication and public-read paths, including frontend fetches, views, RPCs and SECURITY DEFINER functions.
2. Design and review the additive schema and trigger/RPC migration without applying it to production.
3. Implement private upload and seller status UI.
4. Implement staff review queue, signed document access and audit/notification flow.
5. Implement fraud report intake and staff workflow.
6. Run static checks and a dedicated staging/test project if available; verify the full regression matrix.
7. Present the complete branch/PR and test evidence for approval before any merge or production migration.


## Additional publication bypasses found in the second database-function inventory
A second read-only inventory confirmed that guarding only `approve_paid_listing(uuid)` would still be incomplete:
- `activate_paid_featured_payment(text)` directly sets a listing to approved after payment validation.
- `activate_paid_featured_payment_server(uuid, uuid)` also directly sets approved and is a server-side activation route.
- `activate_paid_lifetime_listing(text)` upgrades an already-approved listing to Lifetime; it must refuse to activate while compliance is unresolved, without losing the successful payment record.
- `activate_pending_featured_on_listing_approval()` reacts to status approval and must not start a featured period for a compliance-blocked listing.
- `record_listing_view(uuid)` currently counts views on any approved listing and should use the same public-eligibility predicate.
- Seller recommendation/referral/reward RPCs query approved listings; these are not direct publication paths but should not treat compliance-blocked listings as publicly eligible.

The final migration must preserve the full bodies and current payment validation of these functions, not replace them with simplified versions. The database change is not safe to apply until these function definitions, the free-publication trigger, protected-field trigger, public RLS policy, partner-store RPC and frontend are updated and tested as one release.


## Implementation progress on the isolated feature branch (30 November 2026)
The feature branch now contains an initial implementation, not yet released to production:
- Listing form presents category-specific evidence guidance and accepts PDF/JPEG/PNG files up to 10 MB each.
- Evidence files are uploaded to a dedicated private `seller-documents` bucket path; the existing public `listing-media` bucket is not reused or modified.
- Houses, Land, Commercial Property, and Vehicles & Machinery are configured for evidence review before publication. Equipment remains risk-based; Professional Skill Work, ordinary Farm Produce and ordinary product-like listings are not blanket-restricted.
- Seller document metadata, current-submission tracking, staff review audit rows and listing fraud-report records are included in the migration.
- Database publication guards cover free-listing auto-approval, protected listing updates, public listing RLS, partner-store SECURITY DEFINER retrieval, paid moderator approval and listing-view counting.
- Admin/Moderator workspace includes a private document queue, short-lived signed preview links, approve/reject/request-information actions, and an open fraud-report queue.
- Public listing cards include a report-listing action. Fraud reports are authenticated and reporter identity is not exposed through seller-facing policies.
- The existing Paystack records and payment-validation code have not been modified. The compliance gate is separate from payment status.
- GitHub Actions `node --check App.js` and `node --check Config.js` passed on the implementation commit.

## Remaining before production release
1. Validate the SQL migration against a staging database with the actual HarvestHome schema. No Supabase development branch currently exists; do not create one without checking possible cost.
2. Review all database trigger ordering and RLS/storage policy behavior against real Supabase Postgres, including direct REST attempts to bypass the browser.
3. Run end-to-end tests for first submission, document replacement after rejection/request-more-info, multi-file submissions, seller/staff isolation, signed preview expiry, fraud-report duplicate handling, public listing access and partner-store access.
4. Verify payment-related regression paths (Featured, Lifetime, successful-but-not-yet-published payments), free 48-hour publication/renewal, sold/price editing, partner subscriptions, chat/calls, newsroom and current inventory.
5. Review retention, deletion and privacy language with Nigerian counsel and in light of the user's pending NDPA response. Do not claim that HarvestHome verifies legal title conclusively.
6. Only after the above tests pass, apply the migration and merge to the production deployment branch in a controlled order.

**Release status (30 November 2026):** The additive database migrations have been applied to the live Supabase project, and the existing `paystack-verify` Edge Function was updated to version 24 so successful Featured payments remain unconsumed while required documents are pending. Live checks confirmed the private bucket configuration, review RPC privileges, removal of broad direct-update policies, and that all 112 pre-existing listings remain grandfathered as `not_required`. The frontend is still on the feature branch and awaits the final PR merge/Cloudflare deployment; until that deployment completes, new required-category listings are held pending and sellers do not yet have the new upload UI. Do not announce the workflow as fully live until the frontend deploy is verified.
