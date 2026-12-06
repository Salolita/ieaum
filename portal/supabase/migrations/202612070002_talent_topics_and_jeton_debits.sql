begin;

set local lock_timeout = '3s';

create table public.portal_talent_custom_topics (
  id text primary key check (id ~ '^(course|skill):custom-[a-f0-9]{48}$'),
  title text not null check (char_length(title) between 1 and 120),
  kind text not null check (kind in ('course','skill') and split_part(id, ':', 1) = kind),
  category text not null check (char_length(category) between 1 and 32),
  created_at timestamptz not null default now()
);

create function public.portal_add_talent_topic(p_id text, p_title text, p_kind text, p_category text, p_key text)
returns boolean language plpgsql set search_path = '' as $$
begin
  insert into public.portal_talent_custom_topics(id,title,kind,category)
  values (p_id,p_title,p_kind,p_category)
  on conflict do nothing;
  if not found then return false; end if;

  update public.portal_talent_requests set topic_id = p_id
  where topic_key = p_key and topic_id is null and state = 'open';
  return true;
end;
$$;

create table public.portal_uniludo_jeton_debits (
  source text not null check (source in ('site','telegram')),
  request_id text not null check (length(request_id) between 1 and 64),
  profile_id uuid not null references public.portal_profiles(id) on delete cascade,
  actor_chat text not null check (actor_chat ~ '^[1-9][0-9]{0,15}$'),
  amount integer not null check (amount between 5 and 1000000 and amount % 5 = 0),
  created_at timestamptz not null default now(),
  primary key (source,request_id)
);
create index portal_uniludo_jeton_debits_by_profile on public.portal_uniludo_jeton_debits(profile_id);

create function public.portal_uniludo_debit_jetons(p_profile uuid, p_actor_chat text, p_source text, p_request_id text, p_amount integer)
returns text language plpgsql set search_path = '' as $$
declare previous public.portal_uniludo_jeton_debits;
declare balance bigint;
begin
  perform 1 from public.portal_profiles where id = p_profile and active and review_status = 'approved' for no key update;
  if not found then return 'inactive'; end if;

  select * into previous from public.portal_uniludo_jeton_debits where source = p_source and request_id = p_request_id;
  if found then
    if previous.profile_id = p_profile and previous.actor_chat = p_actor_chat and previous.amount = p_amount then
      return 'already-removed';
    end if;
    return 'conflict';
  end if;

  select coalesce((select s.points from public.portal_uniludo_scores s where s.profile_id = p_profile),0)
       + coalesce((select sum(g.amount) from public.portal_uniludo_jeton_grants g where g.profile_id = p_profile),0)
       - coalesce((select sum(d.amount) from public.portal_uniludo_jeton_debits d where d.profile_id = p_profile),0)
  into balance;

  if p_amount > balance then return 'insufficient'; end if;
  insert into public.portal_uniludo_jeton_debits(source,request_id,profile_id,actor_chat,amount)
  values (p_source,p_request_id,p_profile,p_actor_chat,p_amount)
  on conflict do nothing;
  if found then return 'removed'; end if;
  return 'conflict';
end;
$$;

create function public.portal_uniludo_leaderboard_with_adjustments(p_profile uuid, p_sort text)
returns table(rank bigint, name text, points int, games int, wins int, mine bool,
  "manualPoints" bigint, "manualAdded" bigint, "manualRemoved" bigint)
language sql stable set search_path = '' as $$
  with grants as (
    select g.profile_id,sum(g.amount) as credits from public.portal_uniludo_jeton_grants g group by g.profile_id
  ), debits as (
    select d.profile_id,sum(d.amount) as credits from public.portal_uniludo_jeton_debits d group by d.profile_id
  ), candidates as (
    select p.id, trim(concat_ws(' ',p.first_name,p.last_name)) as name, coalesce(s.points,0) as points,
      coalesce(s.games,0) as games, coalesce(s.wins,0) as wins,
      coalesce(g.credits,0) as added, coalesce(d.credits,0) as removed
    from public.portal_profiles p
    left join public.portal_uniludo_scores s on s.profile_id = p.id
    left join grants g on g.profile_id = p.id
    left join debits d on d.profile_id = p.id
    where p.active and (s.profile_id is not null or g.profile_id is not null or d.profile_id is not null)
  ), ordered as (
    select *, case p_sort when 'wins' then wins when 'games' then games else points + added - removed end as value
    from candidates
  ), ranked as (
    select *, rank() over(order by value desc) as place,
      row_number() over(order by value desc,points + added - removed desc,wins desc,games desc,id) as row
    from ordered
  )
  select r.place,r.name,r.points,r.games,r.wins,r.id = p_profile,r.added-r.removed,r.added,r.removed
  from ranked r where r.row <= 50 or r.id = p_profile order by r.row;
$$;

alter table public.portal_talent_custom_topics enable row level security;
alter table public.portal_uniludo_jeton_debits enable row level security;
revoke all on public.portal_talent_custom_topics, public.portal_uniludo_jeton_debits from public, anon, authenticated, service_role;
grant select,insert on public.portal_talent_custom_topics, public.portal_uniludo_jeton_debits to service_role;

revoke all on function public.portal_add_talent_topic(text,text,text,text,text),
  public.portal_uniludo_debit_jetons(uuid,text,text,text,integer),
  public.portal_uniludo_leaderboard_with_adjustments(uuid,text) from public, anon, authenticated;
grant execute on function public.portal_add_talent_topic(text,text,text,text,text),
  public.portal_uniludo_debit_jetons(uuid,text,text,text,integer),
  public.portal_uniludo_leaderboard_with_adjustments(uuid,text) to service_role;

notify pgrst, 'reload schema';

commit;
