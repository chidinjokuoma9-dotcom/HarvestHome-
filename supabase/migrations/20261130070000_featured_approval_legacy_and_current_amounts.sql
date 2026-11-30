-- Preserve support for both historical and current Featured price points.
-- This is intentionally separate from payment initialization and Paystack secrets.
begin;
create or replace function public.approve_paid_listing(p_listing_id uuid)
returns jsonb language plpgsql security definer set search_path='public'
as $function$
declare
  v_seller_id uuid;
  v_title text;
  v_plan text;
  v_compliance text;
  v_payment_found boolean:=false;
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
          (v_plan='featured_7' and p.service in ('featured','featured_7') and p.amount in (115000,200000))
          or (v_plan='featured_14' and p.service='featured_14' and p.amount in (215000,400000))
          or (v_plan='featured_30' and p.service='featured_30' and p.amount in (415000,800000))
          or (v_plan='legacy_paid' and (
            (p.service in ('featured','featured_7') and p.amount in (115000,200000))
            or (p.service='featured_14' and p.amount in (215000,400000))
            or (p.service='featured_30' and p.amount in (415000,800000))
          ))
        )
    ) into v_payment_found;
    if not v_payment_found then
      return jsonb_build_object('approved',false,'payment_found',false,'publication_plan',v_plan,
        'listing_id',p_listing_id,'title',v_title);
    end if;
  end if;

  perform set_config('app.harvesthome_paid_activation','1',true);
  update public.listings set status='approved',
    publish_expires_at=case when v_plan='free' then coalesce(publish_expires_at,now()+interval '48 hours') else null end,
    updated_at=now()
  where id=p_listing_id;
  return jsonb_build_object('approved',true,'payment_found',v_payment_found,
    'publication_plan',v_plan,'listing_id',p_listing_id,'title',v_title);
end;
$function$;
commit;
