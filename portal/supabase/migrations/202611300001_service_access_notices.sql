begin;

set local lock_timeout = '3s';

alter table public.portal_andaz_passed_courses
  drop constraint portal_andaz_passed_courses_slot_check,
  drop constraint portal_andaz_passed_courses_course_id_check,
  add constraint portal_andaz_passed_courses_slot_check check (slot = '24-4' or slot ~ '^[0-9]{1,2}(-[1-3])?$'),
  add constraint portal_andaz_passed_courses_course_id_check check (course_id = '24-4' or course_id ~ '^[0-9]{1,2}(-[1-3]|[a-d])?$');

create table public.portal_service_access_preferences (
  chat_id text primary key check (chat_id ~ '^[1-9][0-9]{0,15}$'),
  enabled boolean not null
);

alter table public.portal_service_access_preferences enable row level security;
revoke all on public.portal_service_access_preferences from public, anon, authenticated;
grant select, insert, update on public.portal_service_access_preferences to service_role;

commit;
