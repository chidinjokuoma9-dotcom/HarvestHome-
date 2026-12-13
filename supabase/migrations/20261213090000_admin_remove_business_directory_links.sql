-- Allow an Admin to permanently remove a published directory entry
-- while retaining the original request and payment audit record.
alter table public.storefront_link_orders
  drop constraint if exists storefront_link_orders_order_status_check;

alter table public.storefront_link_orders
  add constraint storefront_link_orders_order_status_check
  check (order_status in ('awaiting_payment','paid_pending_review','published','rejected','removed'));
