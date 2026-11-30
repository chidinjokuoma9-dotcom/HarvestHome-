-- HarvestHome Daily Brief: isolated opt-in newsletter subscribers and send audit.
create table if not exists public.newsletter_subscribers (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  first_name text,
  status text not null default 'pending' check (status in ('pending','subscribed','unsubscribed')),
  consented_at timestamptz not null default now(),
  confirmed_at timestamptz,
  unsubscribed_at timestamptz,
  confirm_token_hash text,
  confirm_token_expires_at timestamptz,
  unsubscribe_token_hash text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists newsletter_subscribers_email_lower_uidx on public.newsletter_subscribers (lower(email));
create unique index if not exists newsletter_subscribers_confirm_token_uidx on public.newsletter_subscribers (confirm_token_hash) where confirm_token_hash is not null;
create unique index if not exists newsletter_subscribers_unsubscribe_token_uidx on public.newsletter_subscribers (unsubscribe_token_hash);
create index if not exists newsletter_subscribers_status_created_idx on public.newsletter_subscribers(status, created_at desc);
alter table public.newsletter_subscribers enable row level security;
revoke all on public.newsletter_subscribers from anon, authenticated;
comment on table public.newsletter_subscribers is 'Separate, explicit opt-in HarvestHome email newsletter list. Access only through the newsletter Edge Function.';
create table if not exists public.newsletter_send_log (
  id uuid primary key default gen_random_uuid(),
  subject text not null,
  body_text text not null,
  recipient_count integer not null default 0,
  sent_count integer not null default 0,
  failed_count integer not null default 0,
  sent_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.newsletter_send_log enable row level security;
revoke all on public.newsletter_send_log from anon, authenticated;
comment on table public.newsletter_send_log is 'Admin-only audit record for manually approved newsletter sends.';
