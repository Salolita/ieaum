begin;
set local lock_timeout = '3s';
create table public.portal_admin_grants (
  channel text not null,
  subject text not null,
  profile_id uuid references public.portal_profiles(id) on delete cascade,
  permissions text[] not null check (cardinality(permissions) between 1 and 64),
  revision uuid not null default gen_random_uuid(),
  primary key (channel, subject),
  check ((channel = 'site' and profile_id is not null and subject = profile_id::text)
      or (channel = 'bot' and profile_id is null and subject ~ '^[1-9][0-9]{0,15}$'))
);
create index portal_admin_grants_profile on public.portal_admin_grants(profile_id);
alter table public.portal_admin_grants enable row level security;
revoke all on public.portal_admin_grants from public, anon, authenticated, service_role;
grant select,insert,update,delete on public.portal_admin_grants to service_role;

alter table public.portal_uniludo_jeton_grants drop constraint portal_uniludo_jeton_grants_actor_chat_check,
  add constraint portal_uniludo_jeton_grants_actor_chat_check check (
    actor_chat ~ '^[1-9][0-9]{0,15}$' or (source = 'site' and actor_chat ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'));
alter table public.portal_uniludo_jeton_debits drop constraint portal_uniludo_jeton_debits_actor_chat_check,
  add constraint portal_uniludo_jeton_debits_actor_chat_check check (
    actor_chat ~ '^[1-9][0-9]{0,15}$' or (source = 'site' and actor_chat ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'));
commit;
