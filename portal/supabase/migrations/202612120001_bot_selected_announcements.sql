begin;
set local lock_timeout = '3s';

alter table public.portal_announcements
  add column selected_profile_ids uuid[] check (cardinality(selected_profile_ids) between 1 and 100),
  add column selection_key text check (selection_key ~ '^[a-f0-9]{8}$');

alter table public.portal_announcement_composers
  add column announcement_id uuid references public.portal_announcements(id) on delete cascade;

create function public.portal_enqueue_bot_selection(p_id uuid,p_admin text,p_message bigint,p_key text)
returns int language plpgsql set search_path = '' as $$
declare selected uuid[]; queued int;
begin
  if p_message is null or p_message <= 0 then return null; end if;
  select selected_profile_ids into selected from public.portal_announcements
  where id=p_id and admin_telegram_id=p_admin and state='draft' and expires_at>now() and selection_key=p_key
  for update;
  if not found or coalesce(cardinality(selected),0)=0 then return null; end if;

  insert into public.portal_announcement_deliveries(announcement_id,chat_id)
  select distinct p_id,p.telegram_id from public.portal_profiles p
  where p.id=any(selected) and p.active and p.telegram_id ~ '^[1-9][0-9]{0,15}$';
  get diagnostics queued = row_count;
  if queued=0 then return 0; end if;

  update public.portal_announcements set state='sending',confirm_message_id=p_message,
    selected_profile_ids=null,selection_key=null where id=p_id;
  return queued;
end;
$$;

revoke all on function public.portal_enqueue_bot_selection(uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function public.portal_enqueue_bot_selection(uuid,text,bigint,text) to service_role;
commit;
