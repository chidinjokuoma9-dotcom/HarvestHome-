-- Admin controls for customer request visibility and safe deletion.
-- "Delete request" moves a row to Trash; customer/payment audit data is retained.
alter table public.storefront_link_orders
  add column if not exists is_hidden boolean not null default false,
  add column if not exists deleted_at timestamptz;

create index if not exists storefront_link_orders_admin_visibility_idx
  on public.storefront_link_orders (deleted_at, is_hidden, created_at desc);
