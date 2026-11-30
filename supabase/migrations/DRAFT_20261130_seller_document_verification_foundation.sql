-- DRAFT ONLY — NOT APPLIED TO ANY SUPABASE PROJECT.
-- HarvestHome seller-document verification foundation.
-- Review with the complete App.js / RPC changes before applying.
-- This file intentionally does not replace the existing free-publication trigger,
-- paid-approval RPC, public listing policy, or partner-store RPC yet.

begin;

alter table public.listings
  add column if not exists compliance_status text not null default 'not_required',
  add column if not exists compliance_reviewed_at timestamptz,
  add column if not exists compliance_reviewed_by uuid references auth.users(id),
  add column if not exists compliance_review_note text;

do $
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.listings'::regclass
      and conname = 'listings_compliance_status_check'
  ) then
    alter table public.listings
      add constraint listings_compliance_status_check
      check (compliance_status in ('not_required','required','pending','approved','rejected','needs_more_info'))
      not valid;
  end if;
end $;

alter table public.listings validate constraint listings_compliance_status_check;

-- Existing listings are grandfathered to avoid unexpectedly hiding current inventory.
update public.listings
set compliance_status = 'not_required'
where compliance_status is null;

create table if not exists public.seller_listing_documents (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  document_type text not null check (document_type in (
    'identity','cac','scuml','ownership','title_deed','certificate_of_occupancy',
    'deed_of_assignment','survey_plan','vehicle_ownership','dealer_authority',
    'professional_licence','permit','other'
  )),
  storage_path text not null unique,
  original_file_name text,
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  review_status text not null default 'pending'
    check (review_status in ('pending','approved','rejected','needs_more_info')),
  reviewer_id uuid references auth.users(id),
  reviewer_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint seller_listing_documents_owner_match
    check (seller_id is not null)
);

create index if not exists seller_listing_documents_listing_idx
  on public.seller_listing_documents(listing_id, created_at desc);
create index if not exists seller_listing_documents_seller_idx
  on public.seller_listing_documents(seller_id, created_at desc);

create table if not exists public.seller_document_review_audit (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.seller_listing_documents(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('submitted','approved','rejected','needs_more_info')),
  note text,
  created_at timestamptz not null default now()
);

create table if not exists public.listing_fraud_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in (
    'suspected_scam','fake_or_misleading','stolen_property','counterfeit_goods',
    'prohibited_item','false_ownership_claim','impersonation','other'
  )),
  details text,
  status text not null default 'open'
    check (status in ('open','investigating','actioned','dismissed')),
  staff_notes text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists listing_fraud_reports_status_idx
  on public.listing_fraud_reports(status, created_at desc);
create index if not exists listing_fraud_reports_listing_idx
  on public.listing_fraud_reports(listing_id, created_at desc);

alter table public.seller_listing_documents enable row level security;
alter table public.seller_document_review_audit enable row level security;
alter table public.listing_fraud_reports enable row level security;

drop policy if exists seller_docs_select_owner_or_staff on public.seller_listing_documents;
create policy seller_docs_select_owner_or_staff
on public.seller_listing_documents for select to authenticated
using (seller_id = auth.uid() or public.is_staff());

drop policy if exists seller_docs_insert_owner on public.seller_listing_documents;
create policy seller_docs_insert_owner
on public.seller_listing_documents for insert to authenticated
with check (
  seller_id = auth.uid()
  and exists (
    select 1 from public.listings l
    where l.id = listing_id and l.seller_id = auth.uid()
  )
  and review_status = 'pending'
  and reviewer_id is null
  and reviewed_at is null
);

drop policy if exists seller_docs_staff_update on public.seller_listing_documents;
create policy seller_docs_staff_update
on public.seller_listing_documents for update to authenticated
using (public.is_staff())
with check (public.is_staff());

drop policy if exists seller_doc_audit_staff_select on public.seller_document_review_audit;
create policy seller_doc_audit_staff_select
on public.seller_document_review_audit for select to authenticated
using (public.is_staff());

drop policy if exists seller_doc_audit_insert_staff on public.seller_document_review_audit;
create policy seller_doc_audit_insert_staff
on public.seller_document_review_audit for insert to authenticated
with check (public.is_staff() and actor_id = auth.uid());

drop policy if exists fraud_reports_reporter_or_staff_select on public.listing_fraud_reports;
create policy fraud_reports_reporter_or_staff_select
on public.listing_fraud_reports for select to authenticated
using (reporter_id = auth.uid() or public.is_staff());

drop policy if exists fraud_reports_authenticated_insert on public.listing_fraud_reports;
create policy fraud_reports_authenticated_insert
on public.listing_fraud_reports for insert to authenticated
with check (
  reporter_id = auth.uid()
  and status = 'open'
  and reviewed_by is null
  and reviewed_at is null
  and exists (select 1 from public.listings l where l.id = listing_id and l.status = 'approved')
);

drop policy if exists fraud_reports_staff_update on public.listing_fraud_reports;
create policy fraud_reports_staff_update
on public.listing_fraud_reports for update to authenticated
using (public.is_staff())
with check (public.is_staff());

-- Private bucket: never reuse the public listing-media bucket.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('seller-documents','seller-documents',false,10485760,
        array['application/pdf','image/jpeg','image/png'])
on conflict (id) do nothing;

drop policy if exists seller_documents_owner_upload on storage.objects;
create policy seller_documents_owner_upload
on storage.objects for insert to authenticated
with check (
  bucket_id = 'seller-documents'
  and (storage.foldername(name))[1] = auth.uid()::text
  and coalesce(array_length(storage.foldername(name), 1), 0) >= 3
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}
);

drop policy if exists seller_documents_owner_or_staff_read on storage.objects;
create policy seller_documents_owner_or_staff_read
on storage.objects for select to authenticated
using (
  bucket_id = 'seller-documents'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_staff()
  )
);

-- Storage object names must use: <seller-uuid>/<listing-uuid>/<random-file-name>.
-- Compare the listing UUID as text after validating its shape; never cast an
-- untrusted path segment directly to uuid (malformed paths would raise errors).
-- No seller UPDATE/DELETE policies: replace files by submitting a new document.
-- Staff review and signed-URL access should be exposed through narrowly scoped RPCs.
-- The application migration must additionally:
-- 1. replace set_free_listing_publication() so document-required categories remain pending;
-- 2. guard all status='approved' transitions, including approve_paid_listing();
-- 3. add compliance_status='approved' OR 'not_required' to public listings RLS;
-- 4. add the same predicate to get_active_partner_store_listings(text);
-- 5. add staff review RPCs with mandatory notes and audit writes;
-- 6. add seller notifications and frontend upload/review/report screens.
-- Those changes are deliberately omitted until the full existing RPC/trigger bodies
-- and UI flows can be modified and tested together.

commit;

  and exists (
    select 1 from public.listings l
    where l.id::text = (storage.foldername(name))[2]
      and l.seller_id = auth.uid()
  )
);

drop policy if exists seller_documents_owner_or_staff_read on storage.objects;
create policy seller_documents_owner_or_staff_read
on storage.objects for select to authenticated
using (
  bucket_id = 'seller-documents'
  and (
    (storage.foldername(name))[1] = auth.uid()::text
    or public.is_staff()
  )
);

-- No seller UPDATE/DELETE policies: replace files by submitting a new document.
-- Staff review and signed-URL access should be exposed through narrowly scoped RPCs.
-- The application migration must additionally:
-- 1. replace set_free_listing_publication() so document-required categories remain pending;
-- 2. guard all status='approved' transitions, including approve_paid_listing();
-- 3. add compliance_status='approved' OR 'not_required' to public listings RLS;
-- 4. add the same predicate to get_active_partner_store_listings(text);
-- 5. add staff review RPCs with mandatory notes and audit writes;
-- 6. add seller notifications and frontend upload/review/report screens.
-- Those changes are deliberately omitted until the full existing RPC/trigger bodies
-- and UI flows can be modified and tested together.

commit;
