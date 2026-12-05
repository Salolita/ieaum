begin;

-- Lock the pending profile so approval and cancellation cannot both succeed.
-- Deleting its auth user cascades to the profile, sessions, and dependent records.
create or replace function public.portal_reject_account_request(p_id uuid, p_excluded_chat text)
returns table (recipient text)
language plpgsql
security definer
set search_path = ''
as $$
declare
  applicant_chat text;
begin
  select p.telegram_id into applicant_chat
  from public.portal_profiles p
  where p.id = p_id and p.review_status = 'pending' and not p.active
    and (p_excluded_chat is null or p.telegram_id is distinct from p_excluded_chat)
  for update;
  if not found then return; end if;

  delete from auth.users where id = p_id;
  if not found then raise exception 'registration auth record missing'; end if;

  return query select applicant_chat;
end;
$$;

revoke all on function public.portal_reject_account_request(uuid, text) from public, anon, authenticated;
grant execute on function public.portal_reject_account_request(uuid, text) to service_role;

commit;
