create role anon;
create role authenticated;
create schema auth;
create table auth.users(id uuid primary key);
create or replace function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid
$$;
create schema storage;
create table storage.buckets(
 id text primary key,name text not null,public boolean not null default false,
 file_size_limit bigint,allowed_mime_types text[]
);
create table storage.objects(
 id uuid primary key default gen_random_uuid(),bucket_id text references storage.buckets(id),name text not null
);
create or replace function storage.foldername(p_name text) returns text[]
language sql immutable as $$
  select string_to_array(regexp_replace(p_name,'/[^/]*$',''),'/')
$$;

create table public.profiles(id uuid primary key references auth.users(id),role text);
create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path='public' as $$
  select exists(select 1 from public.profiles p where p.id=auth.uid() and p.role in ('Admin','Moderator'))
$$;

create table public.listings(
 id uuid primary key default gen_random_uuid(),
 seller_id uuid not null references auth.users(id),
 country text,location text,category text,title text,description text,price numeric,currency text,mode text,
 status text not null default 'pending',cover_url text,video_url text,views integer default 0,
 created_at timestamptz default now(),updated_at timestamptz default now(),
 publication_plan text default 'free',publish_expires_at timestamptz,
 lifetime_review_due_at timestamptz,compliance_status text default 'not_required'
);
alter table public.listings enable row level security;
create policy listings_public_approved on public.listings for select to anon,authenticated using(status='approved');
create policy listings_update_owner_staff on public.listings for update to authenticated using(seller_id=auth.uid() or public.is_staff());
create or replace function public.set_free_listing_publication() returns trigger
language plpgsql security definer set search_path='public' as $$ begin return new; end $$;
create trigger trg_set_free_listing_publication before insert or update on public.listings
for each row execute function public.set_free_listing_publication();
create or replace function public.prevent_listing_protected_change() returns trigger
language plpgsql security definer set search_path='public' as $$ begin return new; end $$;
create trigger trg_protect_listing_fields before update on public.listings
for each row execute function public.prevent_listing_protected_change();

create table public.partner_storefronts(
 id uuid primary key default gen_random_uuid(),seller_id uuid,slug text,is_published boolean,
 partner_submission_status text,removed_at timestamptz
);
create table public.partner_store_subscriptions(
 id uuid primary key default gen_random_uuid(),storefront_id uuid,seller_id uuid,status text,starts_at timestamptz,ends_at timestamptz
);
create table public.listing_media(
 id uuid primary key default gen_random_uuid(),listing_id uuid,media_type text,storage_path text,created_at timestamptz default now()
);
create table public.featured_listings(
 id uuid primary key default gen_random_uuid(),
 listing_id uuid unique not null references public.listings(id),
 starts_at timestamptz,ends_at timestamptz,created_by uuid,
 source_payment_id uuid,activation_pending boolean default false
);
create table public.notifications(
 id uuid primary key default gen_random_uuid(),user_id uuid not null,type text not null,title text not null,
 message text not null,listing_id uuid,is_read boolean not null default false,created_at timestamptz not null default now()
);
create table public.listing_views(id uuid primary key default gen_random_uuid(),listing_id uuid,viewer_id uuid);
create table public.payments(
 id uuid primary key default gen_random_uuid(),listing_id uuid,seller_id uuid,user_id uuid,status text,
 currency text,service text,amount numeric,reference text,activated_at timestamptz,created_at timestamptz default now()
);
alter table storage.objects enable row level security;
