begin;
set local lock_timeout = '3s';

alter table public.portal_quizzes
  add column results_confirmed_at timestamptz,
  add column invitation_delivery jsonb,
  add column result_delivery jsonb;

alter table public.portal_submissions add column archived_choice_points jsonb;

create or replace function public.portal_refresh_quiz_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.published is distinct from old.published or new.content is distinct from old.content
    or new.audience is distinct from old.audience or new.duration_minutes is distinct from old.duration_minutes then
    new.quiz_version := gen_random_uuid();
  end if;
  if new.published is distinct from old.published or new.content is distinct from old.content then
    new.results_confirmed_at := null;
    new.invitation_delivery := null;
    new.result_delivery := null;
  end if;
  return new;
end;
$$;

create function public.portal_save_quiz_grades(p_quiz uuid, p_version uuid, p_student uuid, p_submitted timestamptz,
  p_previous jsonb, p_grades jsonb, p_score int) returns boolean
language plpgsql set search_path = '' as $$
begin
  perform 1 from public.portal_quizzes where id = p_quiz and quiz_version = p_version and published
    and results_confirmed_at is null for share;
  if not found then return false; end if;
  update public.portal_submissions set score = p_score, written_scores = p_grades
  where quiz_id = p_quiz and student_id = p_student and submitted_at = p_submitted
    and written_scores is not distinct from p_previous;
  return found;
end;
$$;

create function public.portal_confirm_quiz_results(p_quiz uuid, p_version uuid) returns text
language plpgsql set search_path = '' as $$
declare q public.portal_quizzes%rowtype;
begin
  select * into q from public.portal_quizzes where id = p_quiz and quiz_version = p_version for update;
  if not found or not q.published or q.deadline_at is null or q.deadline_at > now() then return 'open'; end if;
  if q.results_confirmed_at is not null then return 'confirmed'; end if;
  if q.content @> '[{"type":"written"}]'::jsonb and exists(
    select 1 from public.portal_submissions where quiz_id = p_quiz and written_scores is null
  ) then return 'pending'; end if;
  update public.portal_quizzes set results_confirmed_at = now() where id = p_quiz;
  return 'new';
end;
$$;

create index portal_quiz_answer_expiry on public.portal_quizzes(deadline_at) where published and deadline_at is not null;

create function public.portal_purge_expired_quiz_answers() returns int
language sql set search_path = '' as $$
  with batch as (
    select s.quiz_id, s.student_id, s.answers, q.content
    from public.portal_quizzes q join public.portal_submissions s on s.quiz_id = q.id
    where q.published and q.deadline_at <= now() - interval '72 hours'
      and s.archived_choice_points is null
    order by q.deadline_at, q.id, s.student_id limit 500 for update of s skip locked
  ), updated as (
    update public.portal_submissions s set answers = '[]', archived_choice_points = (
      select jsonb_agg(case when question->>'type' = 'written' then null
        when question->'correct' = batch.answers->(ordinality::int - 1)
          then round(coalesce((question->>'points')::numeric, 1)*100)::int else 0 end order by ordinality)
      from jsonb_array_elements(batch.content) with ordinality as x(question, ordinality)
    ) from batch where s.quiz_id = batch.quiz_id and s.student_id = batch.student_id returning 1
  ) select count(*)::int from updated;
$$;

create sequence public.portal_selected_announcement_source as integer start -1 increment -1 maxvalue -1;

create function public.portal_queue_selected_announcement(p_id uuid, p_admin text, p_body text, p_usernames text[])
returns int language plpgsql set search_path = '' as $$
declare queued int;
begin
  if coalesce(cardinality(p_usernames), 0) not between 1 and 100 then return null; end if;
  insert into public.portal_announcements(id,admin_telegram_id,source_message_id,body,state,confirm_message_id)
  values(p_id,p_admin,nextval('public.portal_selected_announcement_source'),p_body,'sending',0)
  on conflict (id) do nothing;
  if not found then return null; end if;
  insert into public.portal_announcement_deliveries(announcement_id,chat_id)
  select distinct p_id, p.telegram_id from public.portal_profiles p where p.username = any(p_usernames)
    and p.role = 'student' and p.active and p.telegram_id ~ '^[1-9][0-9]{0,15}$';
  get diagnostics queued = row_count;
  return queued;
end;
$$;

revoke all on sequence public.portal_selected_announcement_source from public, anon, authenticated;
grant usage on sequence public.portal_selected_announcement_source to service_role;
revoke execute on function public.portal_save_quiz_grades(uuid,uuid,uuid,timestamptz,jsonb,jsonb,int),
  public.portal_confirm_quiz_results(uuid,uuid), public.portal_purge_expired_quiz_answers(),
  public.portal_queue_selected_announcement(uuid,text,text,text[]) from public, anon, authenticated;
grant execute on function public.portal_save_quiz_grades(uuid,uuid,uuid,timestamptz,jsonb,jsonb,int),
  public.portal_confirm_quiz_results(uuid,uuid), public.portal_purge_expired_quiz_answers(),
  public.portal_queue_selected_announcement(uuid,text,text,text[]) to service_role;

do $$ begin
  if to_regnamespace('cron') is not null then
    perform cron.schedule('ieaum-purge-quiz-answers', '* * * * *', 'select public.portal_purge_expired_quiz_answers()');
  end if;
end $$;

commit;
