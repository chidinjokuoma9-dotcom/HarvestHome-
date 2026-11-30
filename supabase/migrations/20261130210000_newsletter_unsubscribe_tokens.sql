-- Keep per-edition unsubscribe tokens hashed at rest.
create table if not exists public.newsletter_unsubscribe_tokens (
  id uuid primary key default gen_random_uuid(),
  subscriber_id uuid not null references public.newsletter_subscribers(id) on delete cascade,
  token_hash text not null unique,
  created_at timestamptz not null default now(),
  used_at timestamptz
);

create index if not exists newsletter_unsubscribe_tokens_subscriber_idx
  on public.newsletter_unsubscribe_tokens(subscriber_id);

alter table public.newsletter_unsubscribe_tokens enable row level security;
revoke all on public.newsletter_unsubscribe_tokens from anon, authenticated;
grant all on public.newsletter_unsubscribe_tokens to service_role;
