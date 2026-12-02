begin;

-- Keep room membership, timer transitions and score writes scoped to the current room.
create or replace function public.portal_uniludo_lobbies(p_profile uuid)
returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(to_jsonb(v) - 'touched_at' order by v.owner desc, v.joined desc, v.touched_at desc),'[]'::jsonb)
  from (
    select r.id,r.title,r.capacity,r.mode,r.status,r.touched_at,
      r.owner_id = p_profile as owner,
      count(m.profile_id)::int as count,
      coalesce(bool_or(m.profile_id = p_profile),false) as joined
    from public.portal_uniludo_rooms r
    left join public.portal_uniludo_room_players m on m.room_id = r.id
      and (r.status = 'playing' or m.seen_at > now() - interval '75 seconds')
    where r.status in ('waiting','playing') and r.touched_at > now() - interval '5 minutes'
    group by r.id
    order by owner desc, joined desc, r.touched_at desc limit 60
  ) v;
$$;

create or replace function public.portal_uniludo_room(p_profile uuid, p_room uuid, p_action text, p_data jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r public.portal_uniludo_rooms;
  my_team text;
  players jsonb;
  game jsonb;
  member_count int;
  occupied_count int;
  stamp timestamptz := clock_timestamp();
begin
  if not exists(select 1 from public.portal_profiles p where p.id = p_profile and p.active and p.role = 'student') then
    return jsonb_build_object('error','دانشجوی دارای حساب فعال می‌تواند در این بخش بازی کند.');
  end if;
  if p_action = 'create' then
    perform pg_advisory_xact_lock(hashtextextended(p_profile::text, 831));
    update public.portal_uniludo_rooms set status = 'closed'
      where owner_id = p_profile and status in ('waiting','playing') and touched_at <= stamp - interval '5 minutes';
    select * into r from public.portal_uniludo_rooms where owner_id = p_profile and status in ('waiting','playing');
    if r.id is not null then return jsonb_build_object('error','شما یک جلسهٔ باز دارید.','id',r.id); end if;
    insert into public.portal_uniludo_rooms(owner_id,title,capacity,mode)
      values(p_profile,p_data->>'title',(p_data->>'capacity')::int,p_data->>'mode') returning * into r;
  else
    select * into r from public.portal_uniludo_rooms where id = p_room for update;
    stamp := clock_timestamp();
    if r.id is null then return jsonb_build_object('error','جلسه پیدا نشد.','closed',true); end if;
    if r.status in ('waiting','playing') and r.touched_at <= stamp - interval '5 minutes' then
      update public.portal_uniludo_rooms set status = 'closed' where id = r.id returning * into r;
    end if;
  end if;
  if r.status = 'closed' then return jsonb_build_object('error','این جلسه بسته شده است.','closed',true); end if;

  if r.status = 'waiting' then
    update public.portal_uniludo_room_players m set seen_at = stamp
      where m.room_id = r.id and m.profile_id = p_profile and m.seen_at > stamp - interval '75 seconds'
        and m.seen_at <= stamp - interval '5 seconds';
    delete from public.portal_uniludo_room_players m where m.room_id = r.id and
      (m.seen_at <= stamp - interval '75 seconds' or not exists (
        select 1 from public.portal_profiles p where p.id = m.profile_id and p.active and p.role = 'student'));
    if found then
      update public.portal_uniludo_rooms set revision = revision + 1 where id = r.id returning * into r;
    end if;
  end if;
  select m.team into my_team from public.portal_uniludo_room_players m where m.room_id = r.id and m.profile_id = p_profile;
  if p_action in ('rename','delete','start','reset') and r.owner_id <> p_profile then
    return jsonb_build_object('error','این گزینه در اختیار مدیر جلسه است.');
  end if;
  if p_action = 'join' then
    if r.status <> 'waiting' then return jsonb_build_object('error','این بازی شروع شده است.'); end if;
    select count(*) into occupied_count from public.portal_uniludo_room_players m where m.room_id = r.id and m.profile_id <> p_profile;
    if occupied_count >= r.capacity then return jsonb_build_object('error','ظرفیت جلسه تکمیل شده است.'); end if;
    if exists (select 1 from public.portal_uniludo_room_players m where m.room_id = r.id
      and m.team = p_data->>'team' and m.profile_id <> p_profile) then
      return jsonb_build_object('error','این نقش انتخاب شده است. نقش دیگری بردارید.');
    end if;
    insert into public.portal_uniludo_room_players(room_id,profile_id,team,seen_at)
      values(r.id,p_profile,p_data->>'team',stamp)
      on conflict(room_id,profile_id) do update set team = excluded.team, seen_at = excluded.seen_at
      returning team into my_team;
    update public.portal_uniludo_rooms set revision = revision + 1 where id = r.id returning * into r;
  elsif p_action = 'leave' then
    if r.status = 'waiting' then
      delete from public.portal_uniludo_room_players where room_id = r.id and profile_id = p_profile;
      if found then update public.portal_uniludo_rooms set revision = revision + 1 where id = r.id; end if;
    end if;
    return jsonb_build_object('ok',true);
  elsif p_action = 'delete' then
    if r.status = 'finished' then return jsonb_build_object('error','این بازی به پایان رسیده است.'); end if;
    update public.portal_uniludo_rooms set status = 'closed' where id = r.id;
    return jsonb_build_object('ok',true);
  elsif p_action = 'rename' then
    if r.status = 'finished' then return jsonb_build_object('error','این بازی به پایان رسیده است.'); end if;
    update public.portal_uniludo_rooms set title = p_data->>'title', revision = revision + 1 where id = r.id returning * into r;
  end if;

  if my_team is not null and r.status = 'playing' then
    update public.portal_uniludo_room_players set seen_at = stamp
      where room_id = r.id and profile_id = p_profile and seen_at <= stamp - interval '5 seconds';
  end if;
  select count(*), coalesce(jsonb_agg(jsonb_build_object(
      'team',m.team,'name',trim(concat_ws(' ',p.first_name,p.last_name)),
      'present',m.seen_at > stamp - interval '20 seconds') order by m.team),'[]'::jsonb)
    into member_count, players
    from public.portal_uniludo_room_players m join public.portal_profiles p on p.id = m.profile_id
    where m.room_id = r.id;
  if p_action in ('start','reset','play') then
    if (p_data->>'revision')::int is distinct from r.revision then
      return jsonb_build_object('error','وضعیت بازی تغییر کرده است. دوباره تلاش کنید.');
    end if;
    game := p_data->'state';
    if p_action in ('start','reset') then
      game := jsonb_set(game, '{deadlineAt}', to_jsonb(floor(extract(epoch from clock_timestamp()) * 1000)::bigint + 10000));
      if (p_action = 'start' and (r.status <> 'waiting' or member_count <> r.capacity))
        or (p_action = 'reset' and r.status <> 'playing')
        or (select array_agg(m.team order by m.team) from public.portal_uniludo_room_players m where m.room_id = r.id)
            is distinct from (select array_agg(j->>'teamId' order by j->>'teamId') from jsonb_array_elements(game->'players') j) then
        return jsonb_build_object('error','بازیکنان یا وضعیت جلسه تغییر کرده‌اند.');
      end if;
    elsif r.status <> 'playing' or my_team is null or my_team is distinct from
        ((r.state->'players')->((r.state->>'activePlayerIndex')::int)->>'teamId') then
      return jsonb_build_object('error','نوبت شما نیست.');
    end if;
    update public.portal_uniludo_rooms set state = game, revision = revision + 1,
      status = case when game->>'phase' = 'finished' then 'finished' else 'playing' end where id = r.id returning * into r;
    if r.status = 'finished' and r.mode = 'ranked' then
      with results as (
        insert into public.portal_uniludo_room_results(room_id,profile_id,username,student_number,place,points)
        select r.id,m.profile_id,p.username,p.student_number,(j->>'finishRank')::int,
          case when j->>'eliminated' = 'true' then 0 else greatest(0, (r.capacity - (j->>'finishRank')::int) * 5) end
        from jsonb_array_elements(game->'players') j
        join public.portal_uniludo_room_players m on m.room_id = r.id and m.team = j->>'teamId'
        join public.portal_profiles p on p.id = m.profile_id
        returning profile_id,place,points
      )
      insert into public.portal_uniludo_scores as s (profile_id,points,games,wins)
        select profile_id,points,1,(place = 1)::int from results order by profile_id
        on conflict(profile_id) do update set points = s.points + excluded.points,
          games = s.games + 1, wins = s.wins + excluded.wins;
    end if;
  end if;
  if my_team is not null or r.owner_id = p_profile then
    update public.portal_uniludo_rooms set touched_at = stamp where id = r.id
      and (p_action <> 'view' or touched_at <= stamp - interval '5 seconds');
    if my_team is not null then
      update public.portal_uniludo_room_players set seen_at = stamp where room_id = r.id and profile_id = p_profile
        and r.status = 'waiting' and (p_action <> 'view' or seen_at <= stamp - interval '5 seconds');
    end if;
  end if;
  return jsonb_build_object('id',r.id,'title',r.title,'capacity',r.capacity,'mode',r.mode,
    'status',r.status,'owner',r.owner_id = p_profile,'joined',my_team is not null,'count',member_count,
    'team',my_team,'members',players,'revision',r.revision,
    'clockMs',floor(extract(epoch from clock_timestamp()) * 1000)::bigint,
    'state',case when my_team is not null or r.owner_id = p_profile then r.state else null end);
end;
$$;

commit;
