begin;

set local lock_timeout = '3s';

create table public.portal_service_usage (
  day date not null,
  service text not null check (service in ('solver','presentation','quizzes','andaz','talent','livecode','notes','menchak')),
  profile_id uuid not null references public.portal_profiles(id) on delete cascade,
  primary key (day, service, profile_id)
);
create index portal_service_usage_by_profile on public.portal_service_usage(profile_id);

create table public.portal_uniludo_jeton_grants (
  source text not null check (source in ('site','telegram')),
  request_id text not null check (length(request_id) between 1 and 64),
  profile_id uuid not null references public.portal_profiles(id) on delete cascade,
  actor_chat text not null check (actor_chat ~ '^[1-9][0-9]{0,15}$'),
  amount integer not null check (amount between 5 and 1000000 and amount % 5 = 0),
  created_at timestamptz not null default now(),
  primary key (source, request_id)
);
create index portal_uniludo_jeton_grants_by_profile on public.portal_uniludo_jeton_grants(profile_id);

alter table public.portal_service_usage enable row level security;
alter table public.portal_uniludo_jeton_grants enable row level security;
revoke all on public.portal_service_usage, public.portal_uniludo_jeton_grants from public, anon, authenticated, service_role;
grant select, insert on public.portal_service_usage, public.portal_uniludo_jeton_grants to service_role;

create function public.portal_record_service_usage(p_profile uuid, p_service text)
returns void language sql set search_path = '' as $$
  insert into public.portal_service_usage(day,service,profile_id)
  select (now() at time zone 'Asia/Tehran')::date, p_service, p.id
  from public.portal_profiles p where p.id = p_profile and p.active and p.role = 'student'
  on conflict do nothing;
$$;

create function public.portal_student_service_usage(p_days integer)
returns jsonb language sql stable set search_path = '' as $$
  with students as materialized (
    select id from public.portal_profiles where active and role = 'student'
  ), usage as (
    select e.service, count(distinct e.profile_id) as users
    from public.portal_service_usage e join students s on s.id = e.profile_id
    where e.day between (now() at time zone 'Asia/Tehran')::date - (least(greatest(p_days,1),90) - 1)
      and (now() at time zone 'Asia/Tehran')::date
    group by e.service
  )
  select jsonb_build_object('eligible', (select count(*) from students),
    'counts', coalesce((select jsonb_object_agg(service,users) from usage), '{}'::jsonb));
$$;

create function public.portal_uniludo_grant_jetons(p_profile uuid, p_actor_chat text, p_source text, p_request_id text, p_amount integer)
returns text language plpgsql set search_path = '' as $$
declare previous public.portal_uniludo_jeton_grants;
begin
  -- Keep the recipient active until this credit commits.
  perform 1 from public.portal_profiles where id = p_profile and active and review_status = 'approved' for share;
  if not found then return 'inactive'; end if;

  insert into public.portal_uniludo_jeton_grants(source,request_id,profile_id,actor_chat,amount)
  values (p_source,p_request_id,p_profile,p_actor_chat,p_amount)
  on conflict do nothing;
  if found then return 'added'; end if;

  select * into previous from public.portal_uniludo_jeton_grants where source = p_source and request_id = p_request_id;
  if previous.profile_id = p_profile and previous.actor_chat = p_actor_chat and previous.amount = p_amount then
    return 'already-added';
  end if;
  return 'conflict';
end;
$$;

-- Preserve the existing RPC and earned scoreboard for established consumers.
create function public.portal_uniludo_leaderboard_with_grants(p_profile uuid, p_sort text)
returns table(rank bigint, name text, points int, games int, wins int, mine bool, "manualPoints" bigint)
language sql stable set search_path = '' as $$
  with grants as (
    select g.profile_id,sum(g.amount) as credits from public.portal_uniludo_jeton_grants g group by g.profile_id
  ), candidates as (
    select p.id, trim(concat_ws(' ',p.first_name,p.last_name)) as name, coalesce(s.points,0) as points,
      coalesce(s.games,0) as games, coalesce(s.wins,0) as wins, coalesce(g.credits,0) as credits
    from public.portal_profiles p
    left join public.portal_uniludo_scores s on s.profile_id = p.id
    left join grants g on g.profile_id = p.id
    where p.active and (s.profile_id is not null or g.profile_id is not null)
  ), ordered as (
    select *, case p_sort when 'wins' then wins when 'games' then games else points + credits end as value
    from candidates
  ), ranked as (
    select *, rank() over(order by value desc) as place,
      row_number() over(order by value desc,points + credits desc,wins desc,games desc,id) as row
    from ordered
  )
  select r.place,r.name,r.points,r.games,r.wins,r.id = p_profile,r.credits
  from ranked r where r.row <= 50 or r.id = p_profile order by r.row;
$$;

revoke all on function public.portal_record_service_usage(uuid,text), public.portal_student_service_usage(integer),
  public.portal_uniludo_grant_jetons(uuid,text,text,text,integer), public.portal_uniludo_leaderboard_with_grants(uuid,text)
  from public, anon, authenticated;
grant execute on function public.portal_record_service_usage(uuid,text), public.portal_student_service_usage(integer),
  public.portal_uniludo_grant_jetons(uuid,text,text,text,integer), public.portal_uniludo_leaderboard_with_grants(uuid,text)
  to service_role;

notify pgrst, 'reload schema';

commit;
