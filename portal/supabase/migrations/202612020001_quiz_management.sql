begin;

alter table public.portal_quizzes add column quiz_version uuid not null default gen_random_uuid();

create function public.portal_refresh_quiz_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.published is distinct from old.published or new.content is distinct from old.content
    or new.audience is distinct from old.audience or new.duration_minutes is distinct from old.duration_minutes then
    new.quiz_version := gen_random_uuid();
  end if;
  return new;
end;
$$;
create trigger portal_refresh_quiz_version before update on public.portal_quizzes
  for each row execute function public.portal_refresh_quiz_version();

create function public.portal_reset_quiz(p_quiz uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update public.portal_quizzes set published = false where id = p_quiz;
  if not found then return false; end if;
  delete from public.portal_quiz_starts where quiz_id = p_quiz;
  delete from public.portal_submissions where quiz_id = p_quiz;
  return true;
end;
$$;

revoke all on function public.portal_reset_quiz(uuid) from public, anon, authenticated;
grant execute on function public.portal_reset_quiz(uuid) to service_role;

create function public.portal_edit_quiz_as_manager(p_quiz uuid, p_values jsonb) returns boolean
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
      published = false
    where id = p_quiz;
  return true;
end;
$$;
revoke all on function public.portal_edit_quiz_as_manager(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.portal_edit_quiz_as_manager(uuid,jsonb) to service_role;

-- Serialize starts and submissions against changes in the quiz lifecycle.
create or replace function public.portal_start_quiz(p_quiz uuid, p_student uuid)
returns timestamptz language plpgsql set search_path = '' as $$
declare saved_expiry timestamptz;
begin
  perform 1 from public.portal_quizzes where id = p_quiz and published for share;
  if not found then return null; end if;
  insert into public.portal_quiz_starts as attempt (quiz_id, student_id, expires_at)
  select q.id, p.id, least(q.deadline_at, statement_timestamp() + make_interval(mins => q.duration_minutes))
  from public.portal_quizzes q
  join public.portal_profiles p on p.id = p_student
  where q.id = p_quiz and q.published and q.duration_minutes is not null
    and (q.deadline_at is null or q.deadline_at > statement_timestamp())
    and p.active and p.role = 'student' and p.username = any(q.audience)
    and not exists (select 1 from public.portal_submissions s where s.quiz_id = q.id and s.student_id = p.id)
  on conflict (quiz_id, student_id) do update set expires_at = attempt.expires_at
  returning attempt.expires_at into saved_expiry;
  return saved_expiry;
end;
$$;

create or replace function public.portal_submit_quiz(p_quiz uuid, p_student uuid, p_answers jsonb, p_score integer)
returns integer language plpgsql set search_path = '' as $$
declare saved_score integer;
begin
  perform 1 from public.portal_quizzes where id = p_quiz and published for share;
  if not found then return null; end if;
  insert into public.portal_submissions(quiz_id, student_id, answers, score)
  select q.id, p.id, p_answers, p_score
  from public.portal_quizzes q
  join public.portal_profiles p on p.id = p_student
  left join public.portal_quiz_starts a on a.quiz_id = q.id and a.student_id = p.id
  where q.id = p_quiz and q.published and p.active and p.role = 'student' and p.username = any(q.audience)
    and (q.deadline_at is null or q.deadline_at > statement_timestamp())
    and (q.duration_minutes is null or a.expires_at > statement_timestamp())
  on conflict (quiz_id, student_id) do nothing;
  select score into saved_score from public.portal_submissions where quiz_id = p_quiz and student_id = p_student;
  return saved_score;
end;
$$;

create function public.portal_submit_quiz_checked(p_quiz uuid, p_student uuid, p_answers jsonb,
  p_score int, p_version uuid) returns integer
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.portal_quizzes where id = p_quiz and quiz_version = p_version for share;
  if not found then return null; end if;
  return public.portal_submit_quiz(p_quiz, p_student, p_answers, p_score);
end;
$$;

revoke all on function public.portal_submit_quiz_checked(uuid,uuid,jsonb,int,uuid) from public, anon, authenticated;
grant execute on function public.portal_submit_quiz_checked(uuid,uuid,jsonb,int,uuid) to service_role;
commit;
