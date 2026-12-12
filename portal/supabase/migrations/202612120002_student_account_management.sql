begin;
set local lock_timeout = '3s';

-- A saved group remains available when its final member is deleted.
alter table public.portal_quiz_student_groups
  drop constraint portal_quiz_student_groups_student_ids_check,
  add constraint portal_quiz_student_groups_student_ids_check check (cardinality(student_ids) <= 100);

alter table public.portal_uniludo_jeton_grants drop constraint portal_uniludo_jeton_grants_actor_chat_check,
  add constraint portal_uniludo_jeton_grants_actor_chat_check check (
    actor_chat = 'removed' or actor_chat ~ '^[1-9][0-9]{0,15}$'
    or (source = 'site' and actor_chat ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'));
alter table public.portal_uniludo_jeton_debits drop constraint portal_uniludo_jeton_debits_actor_chat_check,
  add constraint portal_uniludo_jeton_debits_actor_chat_check check (
    actor_chat = 'removed' or actor_chat ~ '^[1-9][0-9]{0,15}$'
    or (source = 'site' and actor_chat ~ '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'));

-- The authenticated control-center endpoint checks the owner. This service-only routine
-- also verifies the protected account and confirmation before crossing into auth.users.
create function public.portal_purge_student_account(p_id uuid,p_actor uuid,p_confirm text,p_protected text[],p_owner_username text)
returns text language plpgsql security definer set search_path = '' set lock_timeout = '3s' as $$
declare student public.portal_profiles;
  chats text[];
begin
  if p_id=p_actor or not exists (
    select 1 from public.portal_profiles p where p.id=p_actor and p.active and p.username=p_owner_username
      and p.telegram_id=any(p_protected)
  ) then return 'protected'; end if;

  select * into student from public.portal_profiles p where p.id=p_id and p.role='student'
    and p.username=p_confirm and p.review_status='approved' for update;
  if not found or student.username=p_owner_username
    or coalesce(student.telegram_id=any(p_protected),false)
    or coalesce(student.former_telegram_id=any(p_protected),false) then return 'protected'; end if;

  perform 1 from public.portal_uniludo_rooms r where r.owner_id=p_id or exists(
    select 1 from public.portal_uniludo_room_players m where m.room_id=r.id and m.profile_id=p_id
  ) order by r.id for update;
  if exists (
    select 1 from public.portal_uniludo_rooms r where r.status='playing' and r.touched_at>now()-interval '5 minutes'
      and (r.owner_id=p_id or exists(select 1 from public.portal_uniludo_room_players m where m.room_id=r.id and m.profile_id=p_id))
  ) then return 'playing'; end if;

  select coalesce(array_agg(distinct chat),'{}') into chats from unnest(array[student.telegram_id,student.former_telegram_id]) chat
  where chat is not null and not exists(select 1 from public.portal_profiles p where p.id<>p_id and p.telegram_id=chat);

  update public.portal_quiz_student_groups set student_ids=array_remove(student_ids,p_id) where p_id=any(student_ids);
  update public.portal_announcements set selected_profile_ids=nullif(array_remove(selected_profile_ids,p_id),'{}'),selection_key=null
    where p_id=any(selected_profile_ids);
  update public.portal_quizzes q set invitation_delivery=jsonb_set(invitation_delivery,'{failures}',
    coalesce((select jsonb_agg(f.entry order by f.n) from jsonb_array_elements(invitation_delivery->'failures') with ordinality f(entry,n)
      where f.entry->>'username' is distinct from student.username),'[]'::jsonb))
    where q.invitation_delivery->'failures' @> jsonb_build_array(jsonb_build_object('username',student.username));
  update public.portal_quizzes q set result_delivery=jsonb_set(result_delivery,'{failures}',
    coalesce((select jsonb_agg(f.entry order by f.n) from jsonb_array_elements(result_delivery->'failures') with ordinality f(entry,n)
      where f.entry->>'username' is distinct from student.username),'[]'::jsonb))
    where q.result_delivery->'failures' @> jsonb_build_array(jsonb_build_object('username',student.username));

  -- Historic departure IDs can be recovered only for attributable sessions and identities.
  delete from public.portal_presence_events e where e.service='quiz' and exists(
    select 1 from public.portal_quizzes q cross join generate_series(-1,1) boundary(n)
    where (student.username=any(q.audience) or q.owner_id=p_id)
      and e.id=encode(sha256(convert_to(format('["quiz","%s","%s",%s]',
        q.id,p_id,floor(extract(epoch from e.created_at)/60)+boundary.n),'UTF8')),'hex')
  );
  if student.student_number is not null then
    delete from public.portal_presence_events e where e.service='presentation' and exists(
      select 1 from public.erae_attendance a cross join generate_series(-1,1) boundary(n)
      where a.student_number=student.student_number
      and e.id=encode(sha256(convert_to(format('["presentation","%s:%s","%s",%s]',
        a.room_id,a.run_id,a.student_key,floor(extract(epoch from e.created_at)/60)+boundary.n),'UTF8')),'hex')
    );
    update public.erae_rooms r set body=jsonb_set(
      jsonb_set(r.body,'{players}',coalesce((
        select jsonb_object_agg(player.key,player.value)
        from jsonb_each(case when jsonb_typeof(r.body->'players')='object' then r.body->'players' else '{}'::jsonb end) player
        where player.value->>'studentKey' is distinct from encode(sha256(convert_to(r.id::text||':'||student.student_number,'UTF8')),'hex')
      ),'{}'::jsonb)),'{removedPlayers}',coalesce(r.body->'removedPlayers','[]'::jsonb)
        - encode(sha256(convert_to(r.id::text||':'||student.student_number,'UTF8')),'hex')),
      revision=r.revision+1
    where r.owner_id<>p_id and (exists(
      select 1
      from jsonb_each(case when jsonb_typeof(r.body->'players')='object' then r.body->'players' else '{}'::jsonb end) player
      where player.value->>'studentKey'=encode(sha256(convert_to(r.id::text||':'||student.student_number,'UTF8')),'hex')
    ) or r.body->'removedPlayers' ? encode(sha256(convert_to(r.id::text||':'||student.student_number,'UTF8')),'hex'));
    delete from public.erae_attendance where student_number=student.student_number;
  end if;

  -- Room results and scores cascade. Replace identifying labels in retained shared games.
  update public.portal_uniludo_rooms r set state=jsonb_set(r.state,'{players}',(
    select jsonb_agg(case when player.value->>'teamId'=member.team
      then jsonb_set(player.value,'{name}','"بازیکن حذف‌شده"'::jsonb) else player.value end order by player.n)
    from jsonb_array_elements(r.state->'players') with ordinality player(value,n)
  )),revision=r.revision+1
  from public.portal_uniludo_room_players member
  where member.room_id=r.id and member.profile_id=p_id and r.owner_id<>p_id and jsonb_typeof(r.state->'players')='array'
    and jsonb_array_length(r.state->'players')>0;

  update public.portal_talent_requests set matched_to=null,state='cancelled' where matched_to=p_id and state='matched';
  delete from public.portal_talent_deliveries where leased_chat=any(chats) or peer_chat=any(chats);
  delete from public.portal_talent_prompts where chat_id=any(chats);
  delete from public.portal_announcement_deliveries where chat_id=any(chats);
  delete from public.portal_announcements where admin_telegram_id=any(chats) or admin_telegram_id='site:'||p_id::text;
  delete from public.portal_announcement_composers where admin_telegram_id=any(chats);
  delete from public.portal_bot_cancelled_prompts where chat_id=any(chats);
  delete from public.portal_bot_contacts where chat_id=any(chats);
  delete from public.portal_week_subscriptions where chat_id=any(chats);
  delete from public.portal_admin_user_lists where chat_id=any(chats);
  delete from public.portal_admin_grants where channel='bot' and subject=any(chats);
  delete from public.portal_account_actions where actor_chat=any(chats);
  delete from public.portal_tickets where telegram_id=any(chats);
  delete from public.portal_invites where telegram_id=any(chats);
  update public.portal_uniludo_jeton_grants set actor_chat='removed' where actor_chat=any(chats) or actor_chat=p_id::text;
  update public.portal_uniludo_jeton_debits set actor_chat='removed' where actor_chat=any(chats) or actor_chat=p_id::text;

  delete from auth.users where id=p_id;
  if not found then raise exception 'account missing in auth.users'; end if;
  return 'purged';
end;
$$;

revoke all on function public.portal_purge_student_account(uuid,uuid,text,text[],text) from public,anon,authenticated;
grant execute on function public.portal_purge_student_account(uuid,uuid,text,text[],text) to service_role;
commit;
