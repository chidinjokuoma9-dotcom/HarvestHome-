insert into auth.users(id) values
 ('11111111-1111-4111-8111-111111111111'),
 ('22222222-2222-4222-8222-222222222222');
insert into public.profiles(id,role) values
 ('11111111-1111-4111-8111-111111111111','Seller'),
 ('22222222-2222-4222-8222-222222222222','Admin');

grant select on public.listings,public.partner_storefronts,public.partner_store_subscriptions to authenticated;
grant insert,select on public.seller_listing_documents to authenticated;
grant usage on schema storage to authenticated;
grant insert,select on storage.objects to authenticated;

select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into public.listings(id,seller_id,category,title,status,publication_plan)
values('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa','11111111-1111-4111-8111-111111111111','Houses','Test house','pending','free');
do $test$
begin
 if not exists(select 1 from public.listings where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   and status='pending' and compliance_status='pending' and publish_expires_at is null) then
   raise exception 'Required-category free listing did not remain pending';
 end if;
 begin
   update public.listings set status='approved' where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
   raise exception 'Publication guard failed to block unresolved listing';
 exception when others then
   if sqlerrm='Publication guard failed to block unresolved listing' then raise; end if;
 end;
end $test$;

set role authenticated;
insert into storage.objects(bucket_id,name) values
 ('seller-documents','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/evidence.pdf'),
 ('seller-documents','11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/title.pdf');
insert into public.seller_listing_documents(
 id,listing_id,seller_id,document_type,submission_batch_id,storage_path,original_file_name,mime_type,file_size_bytes
) values(
 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 '11111111-1111-4111-8111-111111111111',
 'ownership','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
 '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/evidence.pdf',
 'evidence.pdf','application/pdf',1024
),(
 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
 '11111111-1111-4111-8111-111111111111',
 'title_deed','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
 '11111111-1111-4111-8111-111111111111/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa/title.pdf',
 'title.pdf','application/pdf',2048
);
reset role;

select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.review_seller_listing_document('bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb','approved',null);
do $test$
begin
 if not exists(select 1 from public.listings where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   and status='pending' and compliance_status='pending') then
   raise exception 'Listing published before all current documents were reviewed';
 end if;
 if (select count(*) from public.seller_listing_documents where listing_id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' and is_current)<>2 then
   raise exception 'Multi-file submission batch was not preserved';
 end if;
end $test$;
select public.review_seller_listing_document('dddddddd-dddd-4ddd-8ddd-dddddddddddd','approved',null);
do $test$
begin
 if not exists(select 1 from public.listings where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
   and status='approved' and compliance_status='approved' and publish_expires_at is not null) then
   raise exception 'Approved evidence did not release free listing';
 end if;
end $test$;

select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
insert into public.listings(id,seller_id,category,title,status,publication_plan)
values('cccccccc-cccc-4ccc-8ccc-cccccccccccc','11111111-1111-4111-8111-111111111111','Farm Produce','Test produce','pending','free');
do $test$
begin
 if not exists(select 1 from public.listings where id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
   and status='approved' and compliance_status='not_required' and publish_expires_at>now()) then
   raise exception 'Non-required category lost normal free publication behaviour';
 end if;
end $test$;

-- A verified Featured payment must remain unconsumed while evidence is pending,
-- then activate for its full duration after staff approves the complete evidence batch.
insert into public.listings(id,seller_id,category,title,status,publication_plan)
values('eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee','11111111-1111-4111-8111-111111111111','Houses','Paid test house','pending','free');
insert into public.payments(id,listing_id,seller_id,user_id,status,currency,service,amount,reference)
values('ffffffff-ffff-4fff-8fff-ffffffffffff','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
 '11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',
 'success','NGN','featured_7',115000,'SMOKE-FEATURED-REF');
select set_config('request.jwt.claim.sub','11111111-1111-4111-8111-111111111111',false);
select public.activate_paid_featured_payment('SMOKE-FEATURED-REF');
do $test$
begin
 if not exists(select 1 from public.payments where id='ffffffff-ffff-4fff-8fff-ffffffffffff' and activated_at is null) then
  raise exception 'Successful Featured payment was consumed before compliance approval';
 end if;
 if not exists(select 1 from public.listings where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee' and status='pending') then
  raise exception 'Paid listing became public before compliance approval';
 end if;
end $test$;
insert into public.seller_listing_documents(
 id,listing_id,seller_id,document_type,submission_batch_id,storage_path,original_file_name,mime_type,file_size_bytes
) values(
 'abababab-abab-4bab-8bab-abababababab','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
 '11111111-1111-4111-8111-111111111111','vehicle_ownership','eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef',
 '11111111-1111-4111-8111-111111111111/eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee/paid-evidence.pdf',
 'paid-evidence.pdf','application/pdf',1024
);
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.review_seller_listing_document('abababab-abab-4bab-8bab-abababababab','approved',null);
do $test$
begin
 if not exists(select 1 from public.listings where id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
   and status='approved' and publication_plan='featured_7' and compliance_status='approved') then
  raise exception 'Featured listing did not activate after evidence approval';
 end if;
 if not exists(select 1 from public.payments where id='ffffffff-ffff-4fff-8fff-ffffffffffff' and activated_at is not null) then
  raise exception 'Successful Featured payment was not activated after evidence approval';
 end if;
 if not exists(select 1 from public.featured_listings where listing_id='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
   and ends_at>now()+interval '6 days') then
  raise exception 'Featured promotion did not receive its full seven-day term';
 end if;
end $test$;

-- Moderator approval accepts both current and historical successful price points.
insert into public.listings(id,seller_id,category,title,status,publication_plan)
values('12121212-1212-4121-8121-121212121212','11111111-1111-4111-8111-111111111111',
 'Farm Produce','Current-price paid test','pending','featured_14'),
('13131313-1313-4131-8131-131313131313','11111111-1111-4111-8111-111111111111',
 'Farm Produce','Historical-price paid test','pending','featured_30');
insert into public.payments(id,listing_id,seller_id,user_id,status,currency,service,amount,reference)
values('14141414-1414-4141-8141-141414141414','12121212-1212-4121-8121-121212121212',
 '11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',
 'success','NGN','featured_14',215000,'SMOKE-APPROVE-CURRENT'),
('15151515-1515-4151-8151-151515151515','13131313-1313-4131-8131-131313131313',
 '11111111-1111-4111-8111-111111111111','11111111-1111-4111-8111-111111111111',
 'success','NGN','featured_30',800000,'SMOKE-APPROVE-LEGACY');
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.approve_paid_listing('12121212-1212-4121-8121-121212121212');
select public.approve_paid_listing('13131313-1313-4131-8131-131313131313');
do $test$
begin
 if not exists(select 1 from public.listings where id='12121212-1212-4121-8121-121212121212' and status='approved') then
  raise exception 'Moderator approval rejected current Featured amount';
 end if;
 if not exists(select 1 from public.listings where id='13131313-1313-4131-8131-131313131313' and status='approved') then
  raise exception 'Moderator approval rejected historical Featured amount';
 end if;
end $test$;

select public.submit_listing_fraud_report(
 'cccccccc-cccc-4ccc-8ccc-cccccccccccc','fake_or_misleading','Smoke test report'
);
select set_config('request.jwt.claim.sub','22222222-2222-4222-8222-222222222222',false);
select public.review_listing_fraud_report(
 (select id from public.listing_fraud_reports where listing_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'),
 'investigating','Smoke test staff note'
);
do $test$
begin
 if not exists(select 1 from public.listing_fraud_reports where listing_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc'
   and reason='fake_or_misleading' and status='investigating') then
   raise exception 'Fraud report submission failed';
 end if;
 if not exists(select 1 from public.listing_fraud_report_audit a join public.listing_fraud_reports r on r.id=a.report_id where r.listing_id='cccccccc-cccc-4ccc-8ccc-cccccccccccc' and a.new_status='investigating') then
   raise exception 'Fraud report audit trail failed';
 end if;
 if not exists(select 1 from storage.buckets where id='seller-documents' and public=false
   and file_size_limit=10485760) then
   raise exception 'Private document bucket configuration failed';
 end if;
 if not exists(select 1 from pg_policies where schemaname='public' and tablename='listings'
   and policyname='listings_public_approved' and qual ilike '%compliance_status%') then
   raise exception 'Public listings policy does not contain compliance gate';
 end if;
end $test$;
