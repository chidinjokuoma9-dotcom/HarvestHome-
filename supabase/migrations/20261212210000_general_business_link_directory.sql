-- Generalise the paid link-display service to accept any public business link.
-- Existing Paystack Storefront orders and directory entries remain intact.
alter table public.storefront_link_orders
  add column if not exists link_platform text not null default 'Paystack Storefront'
  check (char_length(trim(link_platform)) between 2 and 80);
alter table public.paystack_storefront_links
  add column if not exists link_platform text not null default 'Paystack Storefront'
  check (char_length(trim(link_platform)) between 2 and 80);
comment on column public.storefront_link_orders.link_platform is
  'Platform hosting the submitted public business link.';
comment on column public.paystack_storefront_links.link_platform is
  'Platform hosting the approved public business link.';
