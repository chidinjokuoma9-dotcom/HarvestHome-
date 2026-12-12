-- Paystack Storefront link-display orders and public directory.
-- The ₦5,150 fee covers 12 months from staff publication, not storefront creation.

create table if not exists public.storefront_link_orders (
  id uuid primary key default gen_random_uuid(),
  customer_name text not null check (char_length(trim(customer_name)) between 2 and 80),
  business_name text not null check (char_length(trim(business_name)) between 2 and 120),
  phone text not null check (char_length(trim(phone)) between 7 and 30),
  email text not null check (char_length(trim(email)) between 5 and 200),
  business_type text not null check (char_length(trim(business_type)) between 2 and 100),
  storefront_url text not null check (storefront_url ~ '^https://'),
  details text not null check (char_length(trim(details)) between 5 and 1200),
  amount integer not null default 515000 check (amount = 515000),
  currency text not null default 'NGN' check (currency = 'NGN'),
  payment_reference text unique,
  payment_status text not null default 'pending' check (payment_status in ('pending','success','failed')),
  paid_at timestamptz,
  order_status text not null default 'awaiting_payment' check (order_status in ('awaiting_payment','paid_pending_review','published','rejected')),
  published_at timestamptz,
  expires_at timestamptz,
  reviewed_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists storefront_link_orders_created_idx
  on public.storefront_link_orders(created_at desc);
create index if not exists storefront_link_orders_payment_idx
  on public.storefront_link_orders(payment_reference,payment_status);

create table if not exists public.paystack_storefront_links (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.storefront_link_orders(id) on delete restrict,
  business_name text not null,
  business_type text not null,
  storefront_url text not null check (storefront_url ~ '^https://'),
  starts_at timestamptz not null default now(),
  expires_at timestamptz not null,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists paystack_storefront_links_public_idx
  on public.paystack_storefront_links(is_active,expires_at desc);

alter table public.storefront_link_orders enable row level security;
alter table public.paystack_storefront_links enable row level security;

drop policy if exists storefront_link_orders_staff_read on public.storefront_link_orders;
create policy storefront_link_orders_staff_read on public.storefront_link_orders
  for select to authenticated using (public.is_staff());

drop policy if exists storefront_link_orders_staff_update on public.storefront_link_orders;
create policy storefront_link_orders_admin_update on public.storefront_link_orders
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin'));

drop policy if exists paystack_storefront_links_public_read on public.paystack_storefront_links;
create policy paystack_storefront_links_public_read on public.paystack_storefront_links
  for select to anon, authenticated
  using ((is_active and expires_at > now()) or public.is_staff());

drop policy if exists paystack_storefront_links_admin_insert on public.paystack_storefront_links;
create policy paystack_storefront_links_admin_insert on public.paystack_storefront_links
  for insert to authenticated
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin'));

drop policy if exists paystack_storefront_links_admin_update on public.paystack_storefront_links;
create policy paystack_storefront_links_admin_update on public.paystack_storefront_links
  for update to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin'))
  with check (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin'));

drop policy if exists paystack_storefront_links_admin_delete on public.paystack_storefront_links;
create policy paystack_storefront_links_admin_delete on public.paystack_storefront_links
  for delete to authenticated
  using (exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'Admin'));

grant select, update on public.storefront_link_orders to authenticated;
grant select on public.paystack_storefront_links to anon, authenticated;
grant insert, update, delete on public.paystack_storefront_links to authenticated;

grant all on public.storefront_link_orders to service_role;
grant all on public.paystack_storefront_links to service_role;
