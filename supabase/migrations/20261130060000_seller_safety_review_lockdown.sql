-- Tighten review authority and preserve successful paid activation while compliance is pending.
begin;

-- Trigger-only SECURITY DEFINER functions must not be exposed as callable RPCs.
revoke all on function public.audit_listing_fraud_report_update() from public,anon,authenticated;
revoke all on function public.on_seller_listing_document_submitted() from public,anon,authenticated;

-- Document review RPC performs controlled updates; direct staff table updates are unnecessary.
drop policy if exists seller_docs_staff_update on public.seller_listing_documents;

-- Fraud report review: staff may change only the review status and private staff note.
drop policy if exists fraud_reports_staff_update on public.listing_fraud_reports;

create or replace function public.review_listing_fraud_report(
  p_report_id uuid,p_status text,p_staff_note text default null
)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare r public.listing_fraud_reports%rowtype;
begin
  if auth.uid() is null or not public.is_staff() then raise exception 'Not authorised'; end if;
  if p_status not in ('investigating','actioned','dismissed') then
    raise exception 'Invalid fraud-report status';
  end if;
  if length(coalesce(p_staff_note,''))>2000 then raise exception 'Staff note is too long'; end if;
  select * into r from public.listing_fraud_reports where id=p_report_id for update;
  if r.id is null then raise exception 'Fraud report not found'; end if;
  update public.listing_fraud_reports
    set status=p_status,staff_notes=nullif(btrim(p_staff_note),''),
        reviewed_by=auth.uid(),reviewed_at=now()
    where id=r.id;
  return jsonb_build_object('success',true,'report_id',r.id,'status',p_status);
end;
$function$;
revoke all on function public.review_listing_fraud_report(uuid,text,text) from public,anon;
grant execute on function public.review_listing_fraud_report(uuid,text,text) to authenticated;

-- Paid Featured callbacks return a pending-compliance result instead of throwing,
-- preserving the successful payment for retry after the evidence review.
create or replace function public.activate_paid_featured_payment(p_reference text)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare
  v_payment public.payments%rowtype;
  v_days integer;
  v_plan text;
  v_expires timestamptz;
  v_user_id uuid;
  v_compliance text;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  v_user_id:=auth.uid();
  select * into v_payment from public.payments
  where reference=p_reference and user_id=v_user_id and status='success' for update;
  if v_payment.id is null then raise exception 'Successful Featured payment not found'; end if;
  v_days:=case
    when v_payment.service in ('featured','featured_7') and v_payment.amount=115000 then 7
    when v_payment.service='featured_14' and v_payment.amount=215000 then 14
    when v_payment.service='featured_30' and v_payment.amount=415000 then 30
    else null end;
  if v_days is null then raise exception 'Invalid Featured payment plan'; end if;
  if v_payment.listing_id is null then raise exception 'Featured payment is missing its listing reference'; end if;
  select compliance_status into v_compliance from public.listings
    where id=v_payment.listing_id and seller_id=v_user_id and status<>'deleted' for update;
  if not found then raise exception 'Listing is not available for this Featured payment'; end if;
  if coalesce(v_compliance,'not_required') not in ('not_required','approved') then
    return jsonb_build_object('activated',false,'pending_compliance',true,
      'compliance_status',v_compliance,'reference',p_reference,'listing_id',v_payment.listing_id);
  end if;
  v_plan:='featured_'||v_days;
  v_expires:=now()+make_interval(days=>v_days);
  perform set_config('app.harvesthome_paid_activation','1',true);
  update public.listings set publication_plan=v_plan,publish_expires_at=null,status='approved',updated_at=now()
    where id=v_payment.listing_id;
  insert into public.featured_listings(listing_id,starts_at,ends_at,created_by,source_payment_id,activation_pending)
    values(v_payment.listing_id,now(),v_expires,v_user_id,v_payment.id,false)
    on conflict(listing_id) do update set starts_at=now(),ends_at=excluded.ends_at,
      created_by=v_user_id,source_payment_id=excluded.source_payment_id,activation_pending=false;
  update public.payments set activated_at=coalesce(activated_at,now()) where id=v_payment.id;
  return jsonb_build_object('activated',true,'pending_approval',false,
    'already_activated',v_payment.activated_at is not null,'reference',p_reference,
    'service',v_payment.service,'days',v_days,'listing_id',v_payment.listing_id);
end;
$function$;

create or replace function public.activate_paid_featured_payment_server(p_payment_id uuid,p_user_id uuid)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare
  v_payment public.payments%rowtype;
  v_days integer;
  v_plan text;
  v_expires timestamptz;
  v_compliance text;
begin
  select * into v_payment from public.payments
    where id=p_payment_id and user_id=p_user_id and status='success' for update;
  if v_payment.id is null then raise exception 'Successful Featured payment not found'; end if;
  v_days:=case
    when v_payment.service in ('featured','featured_7') and v_payment.amount=200000 then 7
    when v_payment.service='featured_14' and v_payment.amount=400000 then 14
    when v_payment.service='featured_30' and v_payment.amount=800000 then 30
    else null end;
  if v_days is null then raise exception 'Invalid Featured payment plan'; end if;
  if v_payment.listing_id is null then raise exception 'Featured payment is missing its listing reference'; end if;
  select compliance_status into v_compliance from public.listings
    where id=v_payment.listing_id and seller_id=p_user_id and status<>'deleted' for update;
  if not found then raise exception 'Listing is not available for this Featured payment'; end if;
  if coalesce(v_compliance,'not_required') not in ('not_required','approved') then
    return jsonb_build_object('activated',false,'pending_compliance',true,
      'compliance_status',v_compliance,'reference',v_payment.reference,'listing_id',v_payment.listing_id);
  end if;
  v_plan:='featured_'||v_days;v_expires:=now()+make_interval(days=>v_days);
  perform set_config('app.harvesthome_paid_activation','1',true);
  update public.listings set publication_plan=v_plan,publish_expires_at=null,status='approved',updated_at=now()
    where id=v_payment.listing_id and seller_id=p_user_id;
  if not exists(select 1 from public.listings where id=v_payment.listing_id and status='approved' and publication_plan=v_plan) then
    raise exception 'Featured listing activation did not complete';
  end if;
  insert into public.featured_listings(listing_id,starts_at,ends_at,created_by,source_payment_id,activation_pending)
    values(v_payment.listing_id,now(),v_expires,p_user_id,v_payment.id,false)
    on conflict(listing_id) do update set starts_at=now(),ends_at=excluded.ends_at,
      created_by=p_user_id,source_payment_id=excluded.source_payment_id,activation_pending=false;
  update public.payments set activated_at=coalesce(activated_at,now()) where id=v_payment.id;
  return jsonb_build_object('activated',true,'pending_approval',false,'reference',v_payment.reference,
    'service',v_payment.service,'days',v_days,'ends_at',v_expires,'listing_id',v_payment.listing_id);
end;
$function$;

create or replace function public.activate_paid_lifetime_listing(p_reference text)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare
  v_payment public.payments%rowtype;
  v_listing public.listings%rowtype;
  v_review_due timestamptz;
  v_already_activated boolean;
begin
  if auth.uid() is null then raise exception 'Sign in required'; end if;
  select * into v_payment from public.payments
    where reference=p_reference and user_id=auth.uid() and status='success' for update;
  if v_payment.id is null then raise exception 'Successful Lifetime Listing payment not found'; end if;
  if v_payment.service<>'lifetime_listing' or v_payment.amount<>815000
    or upper(coalesce(v_payment.currency,'NGN'))<>'NGN' then raise exception 'Invalid Lifetime Listing payment'; end if;
  if v_payment.listing_id is null then raise exception 'Lifetime Listing payment is missing its listing reference'; end if;
  select * into v_listing from public.listings where id=v_payment.listing_id for update;
  if v_listing.id is null or v_listing.seller_id<>auth.uid() or v_listing.status='deleted' then
    raise exception 'This listing is not available for Lifetime activation';
  end if;
  if coalesce(v_listing.compliance_status,'not_required') not in ('not_required','approved') then
    return jsonb_build_object('activated',false,'pending_compliance',true,
      'compliance_status',v_listing.compliance_status,'listing_id',v_listing.id,'reference',p_reference);
  end if;
  if v_listing.status<>'approved' then raise exception 'Only an approved listing can be upgraded to Lifetime Listing'; end if;
  v_already_activated:=v_payment.activated_at is not null;
  v_review_due:=coalesce(v_listing.lifetime_review_due_at,now()+interval '1 year');
  perform set_config('app.harvesthome_paid_activation','1',true);
  update public.listings set publication_plan='lifetime',publish_expires_at=null,
    lifetime_review_due_at=v_review_due,updated_at=now() where id=v_listing.id;
  update public.payments set activated_at=coalesce(activated_at,now()) where id=v_payment.id;
  return jsonb_build_object('activated',true,'already_activated',v_already_activated,
    'publication_plan','lifetime','review_due_at',v_review_due,'listing_id',v_listing.id,'reference',p_reference);
end;
$function$;

-- Only start a pending featured timer when the listing has passed compliance.
create or replace function public.activate_pending_featured_on_listing_approval()
returns trigger language plpgsql security definer set search_path='public'
as $function$
begin
  if new.status='approved' and old.status is distinct from 'approved'
     and coalesce(new.compliance_status,'not_required') in ('not_required','approved') then
    update public.featured_listings set activation_pending=false,starts_at=now(),ends_at=now()+interval '7 days'
      where listing_id=new.id and activation_pending=true;
  end if;
  return new;
end;
$function$;
revoke all on function public.activate_pending_featured_on_listing_approval() from public,anon,authenticated;

-- Staff can release free listings after all current files are approved. Paid Featured
-- purchases are activated only after evidence approval, preserving their full paid term.
create or replace function public.review_seller_listing_document(
 p_document_id uuid,p_action text,p_note text default null
)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare
 d public.seller_listing_documents%rowtype;
 l public.listings%rowtype;
 v_has_unapproved boolean;
 v_payment public.payments%rowtype;
 v_days integer;
 v_featured_plan text;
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
 update public.seller_listing_documents set review_status=p_action,reviewer_id=auth.uid(),
   reviewer_note=nullif(btrim(p_note),''),reviewed_at=now() where id=d.id;
 insert into public.seller_document_review_audit(document_id,listing_id,actor_id,action,note)
   values(d.id,d.listing_id,auth.uid(),p_action,nullif(btrim(p_note),''));
 if p_action='rejected' then
   update public.listings set compliance_status='rejected',compliance_reviewed_at=now(),
     compliance_reviewed_by=auth.uid(),compliance_review_note=nullif(btrim(p_note),'') where id=l.id;
 elsif p_action='needs_more_info' then
   update public.listings set compliance_status='needs_more_info',compliance_reviewed_at=now(),
     compliance_reviewed_by=auth.uid(),compliance_review_note=nullif(btrim(p_note),'') where id=l.id;
 else
   select exists(select 1 from public.seller_listing_documents x
     where x.listing_id=l.id and x.is_current=true and x.review_status<>'approved') into v_has_unapproved;
   if not v_has_unapproved then
     update public.listings set compliance_status='approved',compliance_reviewed_at=now(),
       compliance_reviewed_by=auth.uid(),compliance_review_note=null where id=l.id;
     if coalesce(l.publication_plan,'free')='free' then
       perform set_config('app.harvesthome_paid_activation','1',true);
       update public.listings set status='approved',
         publish_expires_at=coalesce(publish_expires_at,now()+interval '48 hours') where id=l.id;
     elsif coalesce(l.publication_plan,'') in ('featured_7','featured_14','featured_30') then
       select * into v_payment from public.payments p
        where p.listing_id=l.id and p.seller_id=l.seller_id and p.user_id=l.seller_id
          and p.status='success' and upper(coalesce(p.currency,'NGN'))='NGN'
          and (
            (l.publication_plan='featured_7' and p.service in ('featured','featured_7') and p.amount=115000)
            or (l.publication_plan='featured_14' and p.service='featured_14' and p.amount=215000)
            or (l.publication_plan='featured_30' and p.service='featured_30' and p.amount=415000)
          )
          and p.activated_at is null
        order by p.created_at desc limit 1 for update;
       if v_payment.id is not null then
         v_days:=case when l.publication_plan='featured_7' then 7 when l.publication_plan='featured_14' then 14 else 30 end;
         perform set_config('app.harvesthome_paid_activation','1',true);
         update public.listings set status='approved',publish_expires_at=null where id=l.id;
         insert into public.featured_listings(listing_id,starts_at,ends_at,created_by,source_payment_id,activation_pending)
          values(l.id,now(),now()+make_interval(days=>v_days),l.seller_id,v_payment.id,false)
          on conflict(listing_id) do update set starts_at=now(),ends_at=excluded.ends_at,
            created_by=l.seller_id,source_payment_id=excluded.source_payment_id,activation_pending=false;
         update public.payments set activated_at=now() where id=v_payment.id;
       end if;
     end if;
   end if;
 end if;
 insert into public.notifications(user_id,type,title,message,listing_id)
 values(d.seller_id,'document_review','Supporting document review',
   case when p_action='approved' then 'A supporting document was approved. Check your listing status.'
     else 'HarvestHome needs you to review or replace a supporting document: '||coalesce(p_note,'Please contact support.') end,
   d.listing_id);
 return jsonb_build_object('success',true,'listing_id',d.listing_id,'document_status',p_action);
end;
$function$;
revoke all on function public.review_seller_listing_document(uuid,text,text) from public,anon;
grant execute on function public.review_seller_listing_document(uuid,text,text) to authenticated;

commit;
