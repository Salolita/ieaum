begin;

-- Keep the existing service role and Mini App ACLs intact. The views execute
-- as a dedicated owner whose table access is restricted to their projections.
create role ieaum_menchak_report_reader nologin;
grant ieaum_menchak_report_reader to current_user;
grant usage, create on schema public to ieaum_menchak_report_reader;
grant select (id, title, mode, status, capacity, touched_at)
  on public.portal_uniludo_rooms to ieaum_menchak_report_reader;
grant select (room_id, team)
  on public.portal_uniludo_room_players to ieaum_menchak_report_reader;
grant select (room_id, place, points, completed_at)
  on public.portal_uniludo_room_results to ieaum_menchak_report_reader;

create policy control_center_menchak_rooms on public.portal_uniludo_rooms
  for select to ieaum_menchak_report_reader using (true);
create policy control_center_menchak_players on public.portal_uniludo_room_players
  for select to ieaum_menchak_report_reader using (true);
create policy control_center_menchak_results on public.portal_uniludo_room_results
  for select to ieaum_menchak_report_reader using (true);

create view public.portal_control_center_menchak_rooms with (security_barrier = true) as
  select r.id, r.title, r.mode, r.status, r.capacity, r.touched_at,
    (select count(p.team)::integer from public.portal_uniludo_room_players p where p.room_id = r.id) as player_count
  from public.portal_uniludo_rooms r;
create view public.portal_control_center_menchak_results with (security_barrier = true) as
  select p.room_id, r.title, p.points, p.completed_at
  from public.portal_uniludo_room_results p join public.portal_uniludo_rooms r on r.id = p.room_id
  where p.place = 1;

alter view public.portal_control_center_menchak_rooms owner to ieaum_menchak_report_reader;
alter view public.portal_control_center_menchak_results owner to ieaum_menchak_report_reader;
revoke create on schema public from ieaum_menchak_report_reader;
revoke all on public.portal_control_center_menchak_rooms, public.portal_control_center_menchak_results
  from public, anon, authenticated, service_role;
grant select on public.portal_control_center_menchak_rooms, public.portal_control_center_menchak_results to service_role;
revoke ieaum_menchak_report_reader from current_user;

commit;
