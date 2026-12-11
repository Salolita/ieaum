begin;
set local lock_timeout = '3s';

alter table public.portal_submissions add column written_scores jsonb
  check (written_scores is null or jsonb_typeof(written_scores) = 'array');
alter table public.portal_quizzes add column notify_telegram boolean not null default true;

create or replace function public.portal_edit_quiz_as_manager(p_quiz uuid, p_values jsonb) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from public.portal_quizzes where id = p_quiz for update;
  if not found or exists (select 1 from public.portal_quiz_starts where quiz_id = p_quiz)
    or exists (select 1 from public.portal_submissions where quiz_id = p_quiz) then return false; end if;
  update public.portal_quizzes
    set title = p_values->>'title',
      audience = array(select jsonb_array_elements_text(p_values->'audience')),
      content = p_values->'content',
      course_name = p_values->>'course_name',
      deadline_at = (p_values->>'deadline_at')::timestamptz,
      duration_minutes = (p_values->>'duration_minutes')::int,
      notify_telegram = coalesce((p_values->>'notify_telegram')::boolean, notify_telegram),
      published = false
    where id = p_quiz;
  return true;
end;
$$;
revoke all on function public.portal_edit_quiz_as_manager(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.portal_edit_quiz_as_manager(uuid,jsonb) to service_role;

create table public.portal_bot_cancelled_prompts (
  chat_id text primary key check (chat_id ~ '^[1-9][0-9]{0,15}$'),
  through_message integer not null check (through_message > 0)
);
alter table public.portal_bot_cancelled_prompts enable row level security;
revoke all on public.portal_bot_cancelled_prompts from public, anon, authenticated, service_role;
grant select,insert,update on public.portal_bot_cancelled_prompts to service_role;

commit;
