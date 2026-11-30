# HarvestHome seller document verification — implementation specification

Status: preparation only. This document does not change production code, database schema, storage, or the deployed website.

## Goals
Add a risk-based seller-document review flow without changing existing listing publication, Paystack, partner-store subscriptions, seller badge verification, chat/calling, newsroom, SEO, or current listing-media storage.

## Category policy (Nigeria-first; legal review required before enforcement)
- Houses / Land / Commercial Property: request evidence that the seller owns the asset or is authorised to advertise it (for example title/ownership evidence, deed, survey or written authority as relevant). Do not imply one document proves title conclusively.
- Vehicles & Machinery: request vehicle/equipment ownership or dealer/agency authority evidence when risk warrants it.
- Equipment: request ownership or authority evidence for high-value equipment; apply sector-specific business documents only where legally applicable.
- Farm Produce / ordinary Products: no blanket CAC or SCUML requirement for individual sellers. Apply targeted checks for suspicious, regulated, counterfeit, stolen, unsafe or prohibited goods.
- Agricultural Services: request licences/certificates only for regulated activities.
- Professional Skills: open to individuals; professional licences only for regulated professions.
- CAC: request for registered-company sellers where applicable; do not make it a universal prerequisite for individuals.
- SCUML: request only where the seller's actual activity falls within the applicable DNFBP/designated categories and current rules. It is not a universal business certificate and must not be represented as one.

## Required technical design
1. Add a separate compliance state to listings: `not_required`, `required`, `pending`, `approved`, `rejected`, `needs_more_info`. Keep it separate from the existing listing `status`, publication plan, and payment state.
2. Backfill all existing listings to `not_required` so existing public listings remain visible and current paid/free listing behavior is preserved.
3. Determine required checks server-side from category and risk policy. Never trust a browser-supplied compliance state.
4. Create a dedicated private Storage bucket (e.g. `seller-documents`) with strict size/MIME allowlists. Never put sensitive documents in public `listing-media`.
5. Add a document metadata table with listing ID, seller ID, document type, private storage path, submitted timestamp, review state, reviewer ID, reviewer note and reviewed timestamp. Do not store public URLs or document contents in public tables.
6. RLS: seller may insert/read only their own document metadata and upload only within their own UID/listing path; seller cannot approve, reject, change reviewer fields, or read another seller's documents. Only authorised Admin/Moderator can review. Staff access should be explicit and verified against the existing staff authorization helper after its exact implementation is confirmed.
7. Public listing reads must exclude listings whose compliance state is required/pending/rejected/needs_more_info. Seller and staff access to their own/unpublished listings must remain possible.
8. Approval/rejection must be performed through a server-side, staff-authorized function that records an audit trail. A seller must never be able to change compliance state directly.
9. Listing submission UI must explain the exact document(s) needed for the chosen category, allow private uploads, and show status and review feedback. Do not require documents for categories that do not need them.
10. Admin/Moderator dashboard needs a private review queue, secure document preview/download via short-lived signed URLs, approve/reject/request-more-info actions, reviewer notes and audit history.
11. Fraud reporting and moderation should reuse the existing reports/moderation facilities where suitable; do not create duplicate report systems without checking current schema.
12. Add retention/deletion rules, privacy notice and user-facing fraud reporting/contact route. Minimise collection and restrict staff access. Align retention and lawful disclosure with NDPA and obtain Nigerian legal review.

## Rollout safety
- Additive migration only; no destructive changes or broad policy replacement.
- Never repurpose or make private the existing public listing-media bucket.
- Preserve Paystack RPCs, partner-store subscription rules, seller verification badge/payment flow, current free 48-hour publication, lifetime listings, sold flag, price editing, chat/calls, newsroom and SEO.
- Test direct REST/API bypass, anonymous listing visibility, seller-to-seller isolation, staff-only review, invalid file types/sizes, rejected and resubmitted documents, existing listing visibility, partner store visibility and payment flows.
- Deploy only after database, UI and policy tests pass together. Because GitHub deploys automatically to Cloudflare, do not merge to the deployment branch until explicit final go-ahead.

## Known integration facts confirmed during read-only inspection
- Listing creation currently creates a pending row, uploads media to public `listing-media`, then marks a free listing approved for 48 hours.
- Public listing reads and partner storefront logic use existing listing status/publication fields.
- Existing seller verification request tables are for the paid seller badge flow and must not be repurposed.
- Existing listing moderation logs are available for moderation history.
- Existing storage buckets include public `listing-media`; sensitive verification files therefore need a separate private bucket.
