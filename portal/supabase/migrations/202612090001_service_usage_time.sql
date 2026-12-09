begin;

set local lock_timeout = '3s';

create table public.portal_service_time (
  day date not null,
  profile_id uuid not null references public.portal_profiles(id) on delete cascade,
  service text not null check (service in ('solver','presentation','quizzes','andaz','talent','livecode','notes','menchak')),
  source text not null check (source in ('web','bot','miniapp')),
  last_seen timestamptz not null,
  seconds integer not null default 0 check (seconds between 0 and 86400),
  primary key (day, profile_id, service, source)
);
create index portal_service_time_by_profile on public.portal_service_time(profile_id);
alter table public.portal_service_time enable row level security;
revoke all on public.portal_service_time from public, anon, authenticated, service_role;
grant select, insert, update on public.portal_service_time to service_role;

create function public.portal_service_time_pulse(p_profile uuid, p_service text, p_source text, p_baseline boolean)
returns void language sql set search_path = '' as $$
  insert into public.portal_service_time as t (day, profile_id, service, source, last_seen)
  select (statement_timestamp() at time zone 'Asia/Tehran')::date, p.id, p_service, p_source, statement_timestamp()
  from public.portal_profiles p where p.id = p_profile and p.active
  on conflict (day, profile_id, service, source) do update
  set seconds = least(86400, t.seconds + case
    when p_baseline then 0
    when p_source = 'bot' and excluded.last_seen <= t.last_seen + interval '90 seconds'
      then extract(epoch from excluded.last_seen - t.last_seen)::integer
    when p_source <> 'bot' and excluded.last_seen <= t.last_seen + interval '50 seconds'
      then least(30, extract(epoch from excluded.last_seen - t.last_seen)::integer)
    else 0 end),
    last_seen = excluded.last_seen
  where excluded.last_seen > t.last_seen
    and (p_source = 'bot' or p_baseline or excluded.last_seen >= t.last_seen + interval '20 seconds');
$$;

create function public.portal_service_time_summary(p_days integer)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with local_day as (
    select (now() at time zone 'Asia/Tehran')::date as today
  ), bounds as (
    select case when p_days is not null then today - (least(greatest(p_days,1),90) - 1) end as first_day,
      today as last_day from local_day
  ), timed as materialized (
    select t.profile_id, t.service, t.day, t.source, t.seconds
    from public.portal_service_time t cross join bounds b
    where t.day <= b.last_day and (b.first_day is null or t.day >= b.first_day)
  ), attendance as (
    select a.room_id, a.student_key, sum(a.seconds) as seconds
    from public.erae_attendance a cross join bounds b
    where a.seen_at < ((b.last_day + 1)::timestamp at time zone 'Asia/Tehran')
      and (b.first_day is null or a.seen_at >= (b.first_day::timestamp at time zone 'Asia/Tehran'))
    group by a.room_id, a.student_key
  ), history as (
    select e.service, e.profile_id, 60::bigint as seconds from public.portal_service_usage e cross join bounds b
    where e.day <= b.last_day and (b.first_day is null or e.day >= b.first_day)
      and not exists (
        select 1 from timed t where t.day = e.day and t.profile_id = e.profile_id
          and t.service = e.service and t.seconds > 0
      )
    union all
    select 'presentation', r.owner_id, 300 from public.erae_rooms r cross join bounds b
    where r.created_at < ((b.last_day + 1)::timestamp at time zone 'Asia/Tehran')
      and (b.first_day is null or r.created_at >= (b.first_day::timestamp at time zone 'Asia/Tehran'))
    union all
    select 'presentation', null, 60 from attendance where seconds = 0
    union all
    select 'livecode', null, 60 from public.portal_presence_events e cross join bounds b
    where e.service = 'livecode' and e.day <= b.last_day and (b.first_day is null or e.day >= b.first_day)
    union all
    select 'quizzes', s.student_id, 60 from public.portal_submissions s cross join bounds b
    where s.submitted_at < ((b.last_day + 1)::timestamp at time zone 'Asia/Tehran')
      and (b.first_day is null or s.submitted_at >= (b.first_day::timestamp at time zone 'Asia/Tehran'))
    union all
    select 'andaz', c.profile_id, 60 from public.portal_andaz_passed_courses c cross join bounds b
    where b.first_day is null group by c.profile_id
    union all
    select 'talent', s.owner_id, 60 from public.portal_talent_skills s cross join bounds b
    where s.updated_at < ((b.last_day + 1)::timestamp at time zone 'Asia/Tehran')
      and (b.first_day is null or s.updated_at >= (b.first_day::timestamp at time zone 'Asia/Tehran'))
    union all
    select 'talent', r.owner_id, 60 from public.portal_talent_requests r cross join bounds b
    where r.created_at < ((b.last_day + 1)::timestamp at time zone 'Asia/Tehran')
      and (b.first_day is null or r.created_at >= (b.first_day::timestamp at time zone 'Asia/Tehran'))
    union all
    select 'menchak', g.profile_id, 60 from public.portal_uniludo_room_results g cross join bounds b
    where g.completed_at < ((b.last_day + 1)::timestamp at time zone 'Asia/Tehran')
      and (b.first_day is null or g.completed_at >= (b.first_day::timestamp at time zone 'Asia/Tehran'))
  ), totals as (
    select service, count(distinct profile_id) as users,
      sum(web) as web, sum(bot) as bot, sum(estimated) as estimated, sum(attendees) as attendees
    from (
      select service, profile_id, case when source <> 'bot' then seconds else 0 end as web,
        case when source = 'bot' then seconds else 0 end as bot, 0 as estimated, 0 as attendees
      from timed
      union all
      select service, profile_id, 0, 0, seconds, 0 from history
      union all
      select 'presentation', null, seconds, 0, 0, 1 from attendance
    ) events group by service
  )
  select coalesce(jsonb_object_agg(service,jsonb_build_object(
    'users',users,'webSeconds',web,'botSeconds',bot,'estimatedSeconds',estimated,'attendances',attendees
  )), '{}'::jsonb) from totals;
$$;

revoke all on function public.portal_service_time_pulse(uuid,text,text,boolean),
  public.portal_service_time_summary(integer) from public, anon, authenticated, service_role;
grant execute on function public.portal_service_time_pulse(uuid,text,text,boolean),
  public.portal_service_time_summary(integer) to service_role;

commit;
