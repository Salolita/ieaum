begin;

create table public.erae_attendance (
  room_id uuid not null references public.erae_rooms(id) on delete cascade,
  run_id text not null,
  student_key text not null,
  student_number text check (student_number ~ '^[0-9]{6,20}$'),
  name text not null,
  seen_at timestamptz not null,
  active_since timestamptz,
  seconds bigint not null default 0,
  primary key (room_id, run_id, student_key)
);
alter table public.erae_attendance enable row level security;
revoke all on public.erae_attendance from public, anon, authenticated;
grant select on public.erae_attendance to service_role;

create function public.erae_attendance_pulse(p_room uuid, p_run text, p_run_key text, p_player text, p_number text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  person jsonb;
  active boolean;
  stamp timestamptz := clock_timestamp();
begin
  select r.body->'players'->p_player,
    (r.body->>'position')::int >= 0 and
    (r.body->>'position')::int < r.page_count + jsonb_array_length(r.body->'questions')
    into person, active from public.erae_rooms r
    where r.id = p_room and r.published and not r.moderation_disabled
      and (r.expires_at is null or r.expires_at > stamp)
      and (r.body->>'runKey') is not distinct from p_run_key
    for key share;
  if person is null then return; end if;
  insert into public.erae_attendance as a
    (room_id, run_id, student_key, student_number, name, seen_at, active_since)
  values (p_room, p_run, coalesce(person->>'studentKey', p_player), p_number,
    person->>'name', stamp, case when active then stamp end)
  on conflict (room_id, run_id, student_key) do update set
    student_number = coalesce(excluded.student_number, a.student_number),
    seconds = a.seconds + case when active and a.active_since > stamp - interval '20 seconds'
      then greatest(0, floor(extract(epoch from stamp - a.active_since)))::bigint else 0 end,
    seen_at = greatest(a.seen_at, stamp),
    active_since = case when active then greatest(a.active_since, stamp) end
  where a.seen_at <= stamp;
end;
$$;

create function public.erae_extend_retention(p_room uuid, p_owner uuid, p_expected timestamptz)
returns timestamptz language sql security definer set search_path = '' as $$
  update public.erae_rooms set expires_at = expires_at + interval '72 hours'
    where id = p_room and owner_id = p_owner and expires_at = p_expected
      and expires_at > clock_timestamp() and not moderation_disabled
    returning expires_at;
$$;

create table public.erae_expiry_notices (
  room_id uuid not null,
  expires_at timestamptz not null,
  kind text not null check (kind in ('warning', 'deleted')),
  owner_id uuid not null references public.portal_profiles(id) on delete cascade,
  title text not null,
  lease_until timestamptz,
  sent boolean not null default false,
  primary key (room_id, expires_at, kind)
);
alter table public.erae_expiry_notices enable row level security;
revoke all on public.erae_expiry_notices from public, anon, authenticated;
grant update on public.erae_expiry_notices to service_role;
grant select on public.erae_expiry_notices to service_role;

create function public.erae_expiry_notice_after_delete() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.erae_expiry_notices where room_id = old.id;
  if old.expires_at <= now() then
    insert into public.erae_expiry_notices(room_id, expires_at, kind, owner_id, title)
    select old.id, old.expires_at, 'deleted', p.id, old.title
    from public.portal_profiles p where p.id = old.owner_id and p.active and p.telegram_id is not null
    on conflict do nothing;
  end if;
  return old;
end;
$$;
create trigger erae_expiry_notice_after_delete after delete on public.erae_rooms
  for each row execute function public.erae_expiry_notice_after_delete();

create function public.erae_claim_expiry_notices()
returns setof public.erae_expiry_notices language plpgsql security definer set search_path = '' as $$
begin
  delete from public.erae_expiry_notices n where
    (n.kind = 'warning' and not exists (select 1 from public.erae_rooms r where r.id = n.room_id and r.expires_at = n.expires_at))
    or (n.kind = 'deleted' and (n.sent or n.expires_at <= now() - interval '1 day'));
  insert into public.erae_expiry_notices(room_id, expires_at, kind, owner_id, title)
  select r.id, r.expires_at, 'warning', p.id, r.title from public.erae_rooms r
    join public.portal_profiles p on p.id = r.owner_id and p.active and p.telegram_id is not null
    where r.expires_at > now() and r.expires_at <= now() + interval '3 hours'
    on conflict do nothing;
  return query
    with due as (
      select n.room_id, n.expires_at, n.kind from public.erae_expiry_notices n
      where not n.sent and coalesce(n.lease_until, '-infinity') <= now()
        and (n.kind = 'deleted' or n.expires_at > now())
      order by n.expires_at limit 12 for update skip locked
    )
    update public.erae_expiry_notices n set lease_until = now() + interval '3 minutes' from due
      where (n.room_id, n.expires_at, n.kind) = (due.room_id, due.expires_at, due.kind)
      returning n.*;
end;
$$;

revoke all on function public.erae_attendance_pulse(uuid,text,text,text,text),
  public.erae_extend_retention(uuid,uuid,timestamptz), public.erae_expiry_notice_after_delete(),
  public.erae_claim_expiry_notices() from public, anon, authenticated;
grant execute on function public.erae_attendance_pulse(uuid,text,text,text,text),
  public.erae_extend_retention(uuid,uuid,timestamptz), public.erae_claim_expiry_notices() to service_role;

commit;
