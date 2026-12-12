begin;
set local lock_timeout = '3s';

create table public.portal_brand_hub_handoffs (
  code_hash text primary key check (code_hash ~ '^[0-9a-f]{64}$'),
  challenge text not null check (challenge ~ '^[0-9a-f]{64}$'),
  portal_session_hash text not null references public.portal_sessions(token_hash) on delete cascade,
  session_hash text unique check (session_hash ~ '^[0-9a-f]{64}$'),
  expires_at timestamptz not null
);
create index portal_brand_hub_handoffs_expiration on public.portal_brand_hub_handoffs(expires_at);
create index portal_brand_hub_handoffs_portal_session on public.portal_brand_hub_handoffs(portal_session_hash);
alter table public.portal_brand_hub_handoffs enable row level security;
revoke all on public.portal_brand_hub_handoffs from public, anon, authenticated;
grant select,insert,update,delete on public.portal_brand_hub_handoffs to service_role;

commit;
