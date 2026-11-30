-- HarvestHome seller document verification and fraud-report safeguards.
-- Additive migration. Do not apply until paired frontend and moderator-review UI are tested.
begin;

alter table public.listings
  add column if not exists compliance_status text not null default 'not_required',
  add column if not exists compliance_reviewed_at timestamptz,
  add column if not exists compliance_reviewed_by uuid references auth.users(id),
  add column if not exists compliance_review_note text;

do $$
begin
  if not exists (select 1 from pg_constraint where conrelid='public.listings'::regclass and conname='listings_compliance_status_check') then
    alter table public.listings add constraint listings_compliance_status_check
      check (compliance_status in ('not_required','required','pending','approved','rejected','needs_more_info')) not valid;
  end if;
end $$;
alter table public.listings validate constraint listings_compliance_status_check;

-- Existing inventory is grandfathered; the requirement applies to new listings
-- and category changes, not retroactively to already-published listings.
update public.listings set compliance_status='not_required' where compliance_status is null;

create or replace function public.listing_requires_compliance_documents(p_category text)
returns boolean
language sql immutable
set search_path=''
as $$
  select coalesce(btrim(p_category),'') in
    ('Houses','Land','Commercial Property','Vehicles & Machinery');
$$;

create table if not exists public.seller_listing_documents (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  seller_id uuid not null references auth.users(id) on delete cascade,
  document_type text not null check (document_type in (
    'identity','cac','scuml','ownership','title_deed','certificate_of_occupancy',
    'deed_of_assignment','survey_plan','vehicle_ownership','dealer_authority',
    'professional_licence','permit','other'
  )),
  registration_reference text check (registration_reference is null or char_length(registration_reference)<=120),
  storage_path text not null unique,
  original_file_name text,
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png')),
  file_size_bytes bigint not null check (file_size_bytes > 0 and file_size_bytes <= 10485760),
  review_status text not null default 'pending'
    check (review_status in ('pending','approved','rejected','needs_more_info')),
  is_current boolean not null default true,
  submission_batch_id uuid not null default gen_random_uuid(),
  reviewer_id uuid references auth.users(id),
  reviewer_note text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.seller_listing_documents add column if not exists registration_reference text;
alter table public.seller_listing_documents add column if not exists is_current boolean not null default true;
alter table public.seller_listing_documents add column if not exists submission_batch_id uuid not null default gen_random_uuid();
create index if not exists seller_listing_documents_listing_idx on public.seller_listing_documents(listing_id,created_at desc);
create index if not exists seller_listing_documents_seller_idx on public.seller_listing_documents(seller_id,created_at desc);

create table if not exists public.seller_document_review_audit (
  id uuid primary key default gen_random_uuid(),
  document_id uuid not null references public.seller_listing_documents(id) on delete cascade,
  listing_id uuid not null references public.listings(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  action text not null check (action in ('submitted','approved','rejected','needs_more_info')),
  note text,
  created_at timestamptz not null default now()
);
create index if not exists seller_document_review_audit_listing_idx on public.seller_document_review_audit(listing_id,created_at desc);

create table if not exists public.listing_fraud_reports (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason text not null check (reason in (
    'suspected_scam','fake_or_misleading','stolen_property','counterfeit_goods',
    'prohibited_item','false_ownership_claim','impersonation','other'
  )),
  details text check (details is null or char_length(details) <= 2000),
  status text not null default 'open' check (status in ('open','investigating','actioned','dismissed')),
  staff_notes text,
  reviewed_by uuid references auth.users(id),
  reviewed_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists listing_fraud_reports_status_idx on public.listing_fraud_reports(status,created_at desc);
create index if not exists listing_fraud_reports_listing_idx on public.listing_fraud_reports(listing_id,created_at desc);

create table if not exists public.listing_fraud_report_audit (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.listing_fraud_reports(id) on delete cascade,
  actor_id uuid not null references auth.users(id),
  previous_status text,
  new_status text not null,
  staff_note text,
  created_at timestamptz not null default now()
);
create index if not exists listing_fraud_report_audit_report_idx
  on public.listing_fraud_report_audit(report_id,created_at desc);

alter table public.seller_listing_documents enable row level security;
alter table public.seller_document_review_audit enable row level security;
alter table public.listing_fraud_reports enable row level security;
alter table public.listing_fraud_report_audit enable row level security;

drop policy if exists seller_docs_select_owner_or_staff on public.seller_listing_documents;
create policy seller_docs_select_owner_or_staff on public.seller_listing_documents
for select to authenticated using (seller_id=auth.uid() or public.is_staff());
drop policy if exists seller_docs_insert_owner on public.seller_listing_documents;
create policy seller_docs_insert_owner on public.seller_listing_documents
for insert to authenticated with check (
  seller_id=auth.uid() and review_status='pending' and reviewer_id is null and reviewed_at is null
  and exists(select 1 from public.listings l where l.id=listing_id and l.seller_id=auth.uid()
    and l.compliance_status in ('required','pending','needs_more_info','rejected'))
  and storage_path like auth.uid()::text||'/'||listing_id::text||'/%'
);
drop policy if exists seller_docs_staff_update on public.seller_listing_documents;
create policy seller_docs_staff_update on public.seller_listing_documents
for update to authenticated using (public.is_staff()) with check (public.is_staff());

drop policy if exists seller_doc_audit_staff_select on public.seller_document_review_audit;
create policy seller_doc_audit_staff_select on public.seller_document_review_audit
for select to authenticated using (public.is_staff());
-- Audit rows are written only by SECURITY DEFINER review/report functions.

drop policy if exists fraud_report_audit_staff_select on public.listing_fraud_report_audit;
create policy fraud_report_audit_staff_select on public.listing_fraud_report_audit
for select to authenticated using (public.is_staff());

drop policy if exists fraud_reports_staff_select on public.listing_fraud_reports;
create policy fraud_reports_staff_select on public.listing_fraud_reports
for select to authenticated using (public.is_staff());
drop policy if exists fraud_reports_authenticated_insert on public.listing_fraud_reports;
create policy fraud_reports_authenticated_insert on public.listing_fraud_reports
for insert to authenticated with check (
  reporter_id=auth.uid() and status='open' and reviewed_by is null and reviewed_at is null
  and exists(select 1 from public.listings l where l.id=listing_id and l.status='approved'
    and l.compliance_status in ('not_required','approved'))
);
drop policy if exists fraud_reports_staff_update on public.listing_fraud_reports;
create policy fraud_reports_staff_update on public.listing_fraud_reports
for update to authenticated using (public.is_staff()) with check (public.is_staff());

-- Dedicated private bucket; public listing media is deliberately untouched.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('seller-documents','seller-documents',false,10485760,array['application/pdf','image/jpeg','image/png'])
on conflict(id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists seller_documents_owner_upload on storage.objects;
create policy seller_documents_owner_upload on storage.objects for insert to authenticated
with check (
  bucket_id='seller-documents'
  and coalesce(array_length(storage.foldername(name),1),0)=2
  and (storage.foldername(name))[1]=auth.uid()::text
  and (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  and exists(select 1 from public.listings l where l.id::text=(storage.foldername(name))[2] and l.seller_id=auth.uid())
);
drop policy if exists seller_documents_owner_or_staff_read on storage.objects;
create policy seller_documents_owner_or_staff_read on storage.objects for select to authenticated
using (
  bucket_id='seller-documents'
  and (
    ((storage.foldername(name))[1]=auth.uid()::text
      and exists(select 1 from public.listings l where l.id::text=(storage.foldername(name))[2] and l.seller_id=auth.uid()))
    or public.is_staff()
  )
);

-- New free listings in evidence-required categories stay pending. Existing listings
-- keep their grandfathered not_required status and current expiry behaviour.
create or replace function public.set_free_listing_publication()
returns trigger language plpgsql security definer set search_path='public'
as $$
begin
  if tg_op='INSERT' then
    if public.listing_requires_compliance_documents(new.category) then
      new.compliance_status := 'pending';
      new.status := 'pending';
      new.publish_expires_at := null;
    elsif lower(coalesce(new.publication_plan,'free'))='free' then
      new.compliance_status := 'not_required';
      new.publication_plan := 'free';
      new.status := 'approved';
      new.publish_expires_at := coalesce(new.publish_expires_at,now()+interval '48 hours');
    end if;
  elsif tg_op='UPDATE' then
    if new.category is distinct from old.category
       and public.listing_requires_compliance_documents(new.category) then
      new.compliance_status := 'pending';
      new.status := 'pending';
      new.publish_expires_at := null;
    elsif lower(coalesce(new.publication_plan,''))='free'
       and lower(coalesce(old.publication_plan,'')) is distinct from 'free'
       and new.compliance_status in ('not_required','approved') then
      new.status := 'approved';
      new.publish_expires_at := coalesce(new.publish_expires_at,now()+interval '48 hours');
    end if;
  end if;
  return new;
end;
$$;

-- Preserve the existing protected-field rules and add an invariant that no
-- unresolved compliance listing can ever transition to public approval.
create or replace function public.prevent_listing_protected_change()
returns trigger language plpgsql security definer set search_path='public'
as $$
declare
  v_paid_activation boolean := coalesce(current_setting('app.harvesthome_paid_activation',true),'')='1';
  v_compliance_submission boolean := coalesce(current_setting('app.harvesthome_compliance_submission',true),'')='1';
  v_free_renewal boolean;
begin
  if new.status='approved' and new.compliance_status not in ('not_required','approved') then
    raise exception 'Supporting documents must be approved before this listing can be published';
  end if;
  v_free_renewal :=
    old.seller_id=auth.uid() and old.status='approved' and new.status='approved'
    and lower(coalesce(old.publication_plan,''))='free'
    and lower(coalesce(new.publication_plan,''))='free'
    and (old.publish_expires_at is null or old.publish_expires_at<=now())
    and new.publish_expires_at>now()
    and new.publish_expires_at<=now()+interval '48 hours'
    and new.lifetime_review_due_at is not distinct from old.lifetime_review_due_at;
  if not public.is_staff() then
    if new.seller_id is distinct from old.seller_id
       or new.views is distinct from old.views
       or new.category is distinct from old.category
       or (new.compliance_status is distinct from old.compliance_status and not v_compliance_submission)
       or (new.compliance_reviewed_at is distinct from old.compliance_reviewed_at and not v_compliance_submission)
       or new.compliance_reviewed_by is distinct from old.compliance_reviewed_by
       or new.compliance_review_note is distinct from old.compliance_review_note
       or (new.status is distinct from old.status
         and not (old.seller_id=auth.uid() and new.status='deleted' and old.status is distinct from 'deleted')
         and not v_paid_activation and not v_compliance_submission)
       or (new.publication_plan is distinct from old.publication_plan and not v_paid_activation)
       or (new.lifetime_review_due_at is distinct from old.lifetime_review_due_at and not v_paid_activation)
       or (new.publish_expires_at is distinct from old.publish_expires_at and not (v_paid_activation or v_free_renewal)) then
      raise exception 'Protected listing fields can only be changed by HarvestHome or an authorised publication action';
    end if;
  end if;
  return new;
end;
$$;

-- Every new submission becomes the current evidence set. Older files remain
-- private for audit but no longer block review of the replacement submission.
create or replace function public.on_seller_listing_document_submitted()
returns trigger language plpgsql security definer set search_path='public'
as $function$
begin
  update public.seller_listing_documents
    set is_current=false
    where listing_id=new.listing_id and id<>new.id and is_current=true
      and submission_batch_id is distinct from new.submission_batch_id;
  perform set_config('app.harvesthome_compliance_submission','1',true);
  update public.listings
    set compliance_status='pending',status='pending',publish_expires_at=null
    where id=new.listing_id and seller_id=new.seller_id;
  insert into public.seller_document_review_audit(document_id,listing_id,actor_id,action,note)
    values(new.id,new.listing_id,new.seller_id,'submitted',null);
  return new;
end;
$function$;
drop trigger if exists trg_seller_listing_document_submitted on public.seller_listing_documents;
create trigger trg_seller_listing_document_submitted
after insert on public.seller_listing_documents
for each row execute function public.on_seller_listing_document_submitted();

-- Public listing policy: keep owner/staff access, but only expose approved,
-- currently eligible listings whose compliance review is complete.
drop policy if exists listings_public_approved on public.listings;
create policy listings_public_approved on public.listings for select to anon,authenticated
using (
  (
    status='approved'
    and compliance_status in ('not_required','approved')
    and (
      (publish_expires_at is not null and publish_expires_at>now())
      or (publish_expires_at is null and coalesce(publication_plan,'legacy_paid')<>'free')
      or exists(
        select 1 from public.partner_storefronts f
        join public.partner_store_subscriptions s
          on s.storefront_id=f.id and s.seller_id=f.seller_id
         and s.status='active' and s.starts_at<=now() and s.ends_at>now()
        where f.seller_id=listings.seller_id and f.is_published=true
          and f.partner_submission_status='published' and f.removed_at is null
      )
    )
  )
  or seller_id=auth.uid()
  or public.is_staff()
);

create or replace function public.audit_listing_fraud_report_update()
returns trigger language plpgsql security definer set search_path='public'
as $function$
begin
  if new.status is distinct from old.status or new.staff_notes is distinct from old.staff_notes then
    insert into public.listing_fraud_report_audit(report_id,actor_id,previous_status,new_status,staff_note)
    values(new.id,coalesce(auth.uid(),new.reviewed_by),old.status,new.status,new.staff_notes);
  end if;
  return new;
end;
$function$;
drop trigger if exists trg_audit_listing_fraud_report_update on public.listing_fraud_reports;
create trigger trg_audit_listing_fraud_report_update
after update on public.listing_fraud_reports
for each row execute function public.audit_listing_fraud_report_update();

-- The partner-store RPC is SECURITY DEFINER and therefore repeats the same gate.
create or replace function public.get_active_partner_store_listings(p_slug text)
returns table(
 id uuid,title text,description text,price numeric,currency text,category text,mode text,
 country text,location text,cover_url text,video_url text,publication_plan text,
 publish_expires_at timestamptz,created_at timestamptz,media_path text
)
language sql stable security definer set search_path=''
as $$
  select l.id,l.title,l.description,l.price,l.currency,l.category,l.mode,l.country,l.location,
    l.cover_url,l.video_url,l.publication_plan,l.publish_expires_at,l.created_at,media.storage_path
  from public.partner_storefronts f
  join public.listings l on l.seller_id=f.seller_id and l.status='approved'
    and l.compliance_status in ('not_required','approved')
  left join lateral (
    select lm.storage_path from public.listing_media lm
    where lm.listing_id=l.id and lm.media_type='image'
    order by lm.created_at asc nulls last limit 1
  ) media on true
  where f.slug=p_slug and f.is_published=true
    and f.partner_submission_status='published' and f.removed_at is null
    and (
      (l.publish_expires_at is not null and l.publish_expires_at>now())
      or (l.publish_expires_at is null and coalesce(l.publication_plan,'legacy_paid')<>'free')
      or exists(select 1 from public.partner_store_subscriptions s
        where s.storefront_id=f.id and s.seller_id=f.seller_id and s.status='active'
          and s.starts_at<=now() and s.ends_at>now())
    )
  order by l.created_at desc limit 60;
$$;

create or replace function public.review_seller_listing_document(
  p_document_id uuid,p_action text,p_note text default null
)
returns jsonb language plpgsql security definer set search_path='public'
as $$
declare
  d public.seller_listing_documents%rowtype;
  l public.listings%rowtype;
  v_all_approved boolean;
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'Not authorised'; end if;
  if p_action not in ('approved','rejected','needs_more_info') then raise exception 'Invalid review action'; end if;
  if p_action<>'approved' and length(btrim(coalesce(p_note,'')))<5 then
    raise exception 'A clear review note of at least five characters is required';
  end if;
  select * into d from public.seller_listing_documents where id=p_document_id for update;
  if d.id is null then raise exception 'Document not found'; end if;
  if not d.is_current then raise exception 'This document has been superseded by a newer submission'; end if;
  select * into l from public.listings where id=d.listing_id for update;
  update public.seller_listing_documents
    set review_status=p_action,reviewer_id=auth.uid(),reviewer_note=nullif(btrim(p_note),''),reviewed_at=now()
    where id=d.id;
  insert into public.seller_document_review_audit(document_id,listing_id,actor_id,action,note)
    values(d.id,d.listing_id,auth.uid(),p_action,nullif(btrim(p_note),''));
  if p_action='rejected' then
    update public.listings set compliance_status='rejected',compliance_reviewed_at=now(),
      compliance_reviewed_by=auth.uid(),compliance_review_note=nullif(btrim(p_note),'')
      where id=l.id;
  elsif p_action='needs_more_info' then
    update public.listings set compliance_status='needs_more_info',compliance_reviewed_at=now(),
      compliance_reviewed_by=auth.uid(),compliance_review_note=nullif(btrim(p_note),'')
      where id=l.id;
  else
    select exists(select 1 from public.seller_listing_documents x
      where x.listing_id=l.id and x.is_current=true and x.review_status<>'approved') into v_all_approved;
    if not v_all_approved then
      update public.listings set compliance_status='approved',compliance_reviewed_at=now(),
        compliance_reviewed_by=auth.uid(),compliance_review_note=null
        where id=l.id;
      if coalesce(l.publication_plan,'free')='free' then
        perform set_config('app.harvesthome_paid_activation','1',true);
        update public.listings set status='approved',
          publish_expires_at=coalesce(publish_expires_at,now()+interval '48 hours')
          where id=l.id;
      end if;
    end if;
  end if;
  insert into public.notifications(user_id,type,title,message,listing_id)
  values(d.seller_id,'document_review','Supporting document review',
    case when p_action='approved' then 'A supporting document was approved. Check your listing status.'
      else 'HarvestHome needs you to review or replace a supporting document: '||coalesce(p_note,'Please contact support.')
    end,d.listing_id);
  return jsonb_build_object('success',true,'listing_id',d.listing_id,'document_status',p_action);
end;
$$;
revoke all on function public.review_seller_listing_document(uuid,text,text) from public,anon;
grant execute on function public.review_seller_listing_document(uuid,text,text) to authenticated;

-- Paid approval keeps the original payment checks and now reports the compliance
-- gate explicitly so a successful payment is never mistaken for document approval.
create or replace function public.approve_paid_listing(p_listing_id uuid)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare
  v_seller_id uuid;
  v_title text;
  v_plan text;
  v_compliance text;
  v_payment_found boolean := false;
begin
  if auth.uid() is null or not exists(
    select 1 from public.profiles p where p.id=auth.uid() and p.role in ('Admin','Moderator')
  ) then raise exception 'Not allowed'; end if;

  select seller_id,title,coalesce(publication_plan,'legacy_paid'),coalesce(compliance_status,'not_required')
    into v_seller_id,v_title,v_plan,v_compliance
  from public.listings where id=p_listing_id and status<>'deleted' for update;
  if v_seller_id is null then raise exception 'Listing not found or deleted'; end if;

  if v_compliance not in ('not_required','approved') then
    return jsonb_build_object('approved',false,'payment_found',false,'compliance_required',true,
      'compliance_status',v_compliance,'publication_plan',v_plan,'listing_id',p_listing_id,'title',v_title);
  end if;

  if v_plan<>'free' then
    select exists(
      select 1 from public.payments p
      where p.listing_id=p_listing_id and p.seller_id=v_seller_id and p.user_id=v_seller_id
        and p.status='success' and upper(coalesce(p.currency,'NGN'))='NGN'
        and (
          (v_plan='featured_7' and p.service='featured_7' and p.amount=200000)
          or (v_plan='featured_14' and p.service='featured_14' and p.amount=400000)
          or (v_plan='featured_30' and p.service='featured_30' and p.amount=800000)
          or (v_plan='legacy_paid' and (
            (p.service='featured' and p.amount=200000)
            or (p.service='featured_7' and p.amount=200000)
            or (p.service='featured_14' and p.amount=400000)
            or (p.service='featured_30' and p.amount=800000)
          ))
        )
    ) into v_payment_found;
    if not v_payment_found then
      return jsonb_build_object('approved',false,'payment_found',false,'publication_plan',v_plan,
        'listing_id',p_listing_id,'title',v_title);
    end if;
  end if;

  update public.listings set status='approved',
    publish_expires_at=case when v_plan='free' then coalesce(publish_expires_at,now()+interval '48 hours') else null end,
    updated_at=now()
  where id=p_listing_id;
  return jsonb_build_object('approved',true,'payment_found',v_payment_found,
    'publication_plan',v_plan,'listing_id',p_listing_id,'title',v_title);
end;
$function$;

-- Do not count a view on an item that is not eligible for public display.
create or replace function public.record_listing_view(p_listing_id uuid)
returns integer language plpgsql security definer set search_path='public'
as $function$
declare v_views integer;
begin
  if auth.uid() is null then raise exception 'You must be logged in'; end if;
  if not exists(select 1 from public.listings where id=p_listing_id and status='approved'
    and compliance_status in ('not_required','approved')) then return 0; end if;
  if exists(select 1 from public.listings where id=p_listing_id and seller_id=auth.uid()) then
    select coalesce(views,0) into v_views from public.listings where id=p_listing_id;
    return coalesce(v_views,0);
  end if;
  insert into public.listing_views(listing_id,viewer_id) values(p_listing_id,auth.uid());
  update public.listings set views=coalesce(views,0)+1
    where id=p_listing_id and status='approved' and compliance_status in ('not_required','approved')
    returning views into v_views;
  return coalesce(v_views,0);
end;
$function$;

create or replace function public.submit_listing_fraud_report(
  p_listing_id uuid,p_reason text,p_details text default null
)
returns jsonb language plpgsql security definer set search_path='public'
as $$
declare v_report_id uuid;
begin
  if auth.uid() is null then raise exception 'Sign in to report a listing'; end if;
  if p_reason not in ('suspected_scam','fake_or_misleading','stolen_property','counterfeit_goods',
    'prohibited_item','false_ownership_claim','impersonation','other') then
    raise exception 'Choose a valid report reason';
  end if;
  if length(coalesce(p_details,''))>2000 then raise exception 'Report details are too long'; end if;
  if not exists(select 1 from public.listings where id=p_listing_id and status='approved'
    and compliance_status in ('not_required','approved')) then raise exception 'Listing is not available to report'; end if;
  if (select count(*) from public.listing_fraud_reports where reporter_id=auth.uid() and created_at>now()-interval '24 hours')>=20 then
    raise exception 'Daily listing-report limit reached. Please contact HarvestHome support if the matter is urgent';
  end if;
  if exists(select 1 from public.listing_fraud_reports where listing_id=p_listing_id
    and reporter_id=auth.uid() and created_at>now()-interval '24 hours') then
    raise exception 'You have already reported this listing recently';
  end if;
  insert into public.listing_fraud_reports(listing_id,reporter_id,reason,details)
    values(p_listing_id,auth.uid(),p_reason,nullif(btrim(p_details),'')) returning id into v_report_id;
  return jsonb_build_object('success',true,'report_id',v_report_id);
end;
$$;
revoke all on function public.submit_listing_fraud_report(uuid,text,text) from public,anon;
grant execute on function public.submit_listing_fraud_report(uuid,text,text) to authenticated;

commit;
