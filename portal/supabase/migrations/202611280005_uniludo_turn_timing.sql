begin;

-- Polls with the same revision read the account and revision without serializing the board.
create or replace function public.portal_uniludo_sync(p_profile uuid,p_chat text,p_room uuid,p_known int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  room public.portal_uniludo_rooms;
  stamp timestamptz := clock_timestamp();
  stamp_ms bigint := floor(extract(epoch from stamp) * 1000);
  participant boolean;
begin
  if not exists (select 1 from public.portal_profiles
      where id = p_profile and telegram_id = p_chat and active and role = 'student') then
    return jsonb_build_object('denied',true);
  end if;
  select * into room from public.portal_uniludo_rooms where id = p_room;
  if room.status = 'playing' and room.touched_at > stamp - interval '5 minutes' then
    participant := room.owner_id = p_profile or exists (
      select 1 from public.portal_uniludo_room_players where room_id = p_room and profile_id = p_profile);
    if participant and room.state->>'deadlineAt' is null then
      -- Existing matches get a timer at their current phase; the board and score stay in place.
      update public.portal_uniludo_rooms set state = jsonb_set(state,'{deadlineAt}',to_jsonb(stamp_ms + 10000)),
        revision = revision + 1
      where id = p_room and status = 'playing' and state->>'deadlineAt' is null returning * into room;
      if not found then select * into room from public.portal_uniludo_rooms where id = p_room; end if;
    end if;
    if room.status = 'playing' and room.revision = p_known
      and (not participant or (room.state->>'deadlineAt')::bigint > stamp_ms) then
      if participant and room.touched_at <= stamp - interval '20 seconds' then
        update public.portal_uniludo_rooms set touched_at = stamp
          where id = p_room and status = 'playing' and touched_at <= stamp - interval '20 seconds';
      end if;
      return jsonb_build_object('unchanged',true);
    end if;
  end if;
  return public.portal_uniludo_room(p_profile,p_room,'view','{}'::jsonb);
end;
$$;

-- Commit the proposed legal transition only if its revision and deadline still match.
create or replace function public.portal_uniludo_timed_play(p_profile uuid,p_room uuid,p_revision int,
  p_state jsonb,p_automatic boolean,p_animation_ms int)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  room public.portal_uniludo_rooms;
  actor uuid := p_profile;
  stamp_ms bigint;
  deadline bigint;
  active_team text;
begin
  select * into room from public.portal_uniludo_rooms where id = p_room for update;
  stamp_ms := floor(extract(epoch from clock_timestamp()) * 1000);
  if room.status is distinct from 'playing' or room.revision is distinct from p_revision
     or room.touched_at <= clock_timestamp() - interval '5 minutes' then
    return jsonb_build_object('stale',true);
  end if;
  if not exists (select 1 from public.portal_profiles where id = p_profile and active and role = 'student') then
    return jsonb_build_object('denied',true);
  end if;
  deadline := (room.state->>'deadlineAt')::bigint;
  if p_automatic then
    if deadline is null or deadline > stamp_ms then return jsonb_build_object('stale',true); end if;
    if room.owner_id <> p_profile and not exists (
        select 1 from public.portal_uniludo_room_players where room_id = p_room and profile_id = p_profile) then
      return jsonb_build_object('denied',true);
    end if;
    active_team := (room.state->'players')->((room.state->>'activePlayerIndex')::int)->>'teamId';
    select profile_id into actor from public.portal_uniludo_room_players where room_id = p_room and team = active_team;
    if actor is null then return jsonb_build_object('stale',true); end if;
  elsif deadline <= stamp_ms then
    return jsonb_build_object('stale',true);
  end if;
  p_state := p_state - 'deadlineAt';
  if p_state->>'phase' <> 'finished' then
    p_state := jsonb_set(p_state,'{deadlineAt}',to_jsonb(stamp_ms + 10000 + least(greatest(p_animation_ms,0),800)));
  end if;
  if actor = p_profile then
    return public.portal_uniludo_room(actor,p_room,'play',jsonb_build_object('revision',p_revision,'state',p_state));
  end if;
  -- A spectator does not inherit the acting player's role in the returned view.
  perform public.portal_uniludo_room(actor,p_room,'play',jsonb_build_object('revision',p_revision,'state',p_state));
  return public.portal_uniludo_room(p_profile,p_room,'view','{}'::jsonb);
end;
$$;

revoke all on function public.portal_uniludo_sync(uuid,text,uuid,int),
  public.portal_uniludo_timed_play(uuid,uuid,int,jsonb,boolean,int) from public, anon, authenticated;
grant execute on function public.portal_uniludo_sync(uuid,text,uuid,int),
  public.portal_uniludo_timed_play(uuid,uuid,int,jsonb,boolean,int) to service_role;

commit;
