-- HarvestHome Domains: private order, ownership and audit foundation.
-- This migration is intentionally additive. It does not call GO54, Paystack,
-- alter existing payment flows, or expose registrar credentials.

create table if not exists public.domain_orders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  domain_name text not null check (
    char_length(domain_name) between 3 and 253
    and domain_name = lower(domain_name)
    and domain_name !~ '[[:space:]]'
  ),
  action text not null check (action in ('register','transfer','renew')),
  registration_years smallint not null default 1 check (registration_years between 1 and 10),
  currency text not null default 'NGN' check (currency = 'NGN'),
  wholesale_amount_kobo bigint check (wholesale_amount_kobo is null or wholesale_amount_kobo >= 0),
  retail_amount_kobo bigint check (retail_amount_kobo is null or retail_amount_kobo >= 0),
  quote_reference text,
  quote_expires_at timestamptz,
  payment_reference text unique,
  payment_status text not null default 'not_started'
    check (payment_status in ('not_started','initialized','success','failed','refunded')),
  registrar_status text not null default 'not_submitted'
    check (registrar_status in ('not_submitted','queued','processing','active','failed','cancelled')),
  registrar_domain_id text,
  failure_code text,
  failure_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  paid_at timestamptz,
  completed_at timestamptz
);

create index if not exists domain_orders_user_created_idx
  on public.domain_orders(user_id, created_at desc);
create index if not exists domain_orders_status_created_idx
  on public.domain_orders(payment_status, registrar_status, created_at desc);
create index if not exists domain_orders_domain_idx
  on public.domain_orders(domain_name);

create table if not exists public.customer_domains (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete restrict,
  domain_name text not null check (
    char_length(domain_name) between 3 and 253
    and domain_name = lower(domain_name)
    and domain_name !~ '[[:space:]]'
  ),
  registrar_domain_id text,
  status text not null default 'pending'
    check (status in ('pending','active','expired','transferred_out','cancelled','unknown')),
  registered_at timestamptz,
  expires_at timestamptz,
  auto_renew boolean not null default false,
  nameservers jsonb not null default '[]'::jsonb
    check (jsonb_typeof(nameservers) = 'array' and jsonb_array_length(nameservers) <= 8),
  last_synced_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(user_id, domain_name)
);

create index if not exists customer_domains_user_expiry_idx
  on public.customer_domains(user_id, expires_at);

create table if not exists public.domain_order_events (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.domain_orders(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  event_type text not null check (event_type in (
    'order_created','quote_received','payment_initialized','payment_verified',
    'registrar_submitted','registrar_completed','registrar_failed',
    'domain_synced','admin_note'
  )),
  message text not null check (char_length(message) between 1 and 500),
  details jsonb not null default '{}'::jsonb
    check (jsonb_typeof(details) = 'object'),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create index if not exists domain_order_events_order_idx
  on public.domain_order_events(order_id, created_at desc);

alter table public.domain_orders enable row level security;
alter table public.customer_domains enable row level security;
alter table public.domain_order_events enable row level security;

-- Browser clients may view only their own records. Staff may view all records.
-- All writes are reserved for trusted server-side functions using service_role.
drop policy if exists domain_orders_read_owner_staff on public.domain_orders;
create policy domain_orders_read_owner_staff on public.domain_orders
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());

drop policy if exists customer_domains_read_owner_staff on public.customer_domains;
create policy customer_domains_read_owner_staff on public.customer_domains
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());

drop policy if exists domain_order_events_read_owner_staff on public.domain_order_events;
create policy domain_order_events_read_owner_staff on public.domain_order_events
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_staff());

revoke all on public.domain_orders from anon, authenticated;
revoke all on public.customer_domains from anon, authenticated;
revoke all on public.domain_order_events from anon, authenticated;
grant select on public.domain_orders to authenticated;
grant select on public.customer_domains to authenticated;
grant select on public.domain_order_events to authenticated;
grant all on public.domain_orders to service_role;
grant all on public.customer_domains to service_role;
grant all on public.domain_order_events to service_role;
