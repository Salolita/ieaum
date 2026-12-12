begin;
set local lock_timeout = '3s';

create table public.portal_brand_hub_content (
  key text primary key check (key = 'published'),
  revision uuid not null default gen_random_uuid(),
  catalog jsonb not null default '{}' check (jsonb_typeof(catalog) = 'object'),
  retired text[] not null default array[]::text[],
  content jsonb check (content is null or jsonb_typeof(content) = 'object')
);

insert into public.portal_brand_hub_content (key) values ('published');

create table public.portal_brand_hub_assets (
  id uuid primary key default gen_random_uuid(),
  filename text not null,
  type text not null,
  bytes text not null check (length(bytes) between 4 and 2796204)
);

alter table public.portal_brand_hub_content enable row level security;
alter table public.portal_brand_hub_assets enable row level security;
revoke all on public.portal_brand_hub_content, public.portal_brand_hub_assets from public, anon, authenticated, service_role;
grant select, update on public.portal_brand_hub_content to service_role;
grant select, insert on public.portal_brand_hub_assets to service_role;

commit;
