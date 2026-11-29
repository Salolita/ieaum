begin;

create table public.portal_talent_skills (
  owner_id uuid references public.portal_profiles(id) on delete cascade,
  topic_id text check (topic_id ~ '^(course|skill):[a-z0-9-]{1,64}$'),
  title text not null check (char_length(title) between 1 and 120),
  details jsonb not null check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 6000),
  updated_at timestamptz not null default now(),
  primary key(owner_id, topic_id)
);
create index portal_talent_skills_topic on public.portal_talent_skills(topic_id, owner_id);

create table public.portal_talent_requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.portal_profiles(id) on delete cascade,
  topic_id text check (topic_id ~ '^(course|skill):[a-z0-9-]{1,64}$'),
  topic_key text not null check (char_length(topic_key) between 1 and 180),
  title text not null check (char_length(title) between 1 and 120),
  kind text not null check (kind in ('course','skill')),
  details jsonb not null check (jsonb_typeof(details) = 'object' and pg_column_size(details) <= 6000),
  state text not null default 'open' check (state in ('open','matched','cancelled')),
  matched_to uuid references public.portal_profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  check (owner_id is distinct from matched_to)
);
create unique index portal_talent_active_request on public.portal_talent_requests(owner_id, topic_key) where state in ('open','matched');
create index portal_talent_open_topics on public.portal_talent_requests(topic_id) where state='open' and topic_id is not null;
create index portal_talent_request_owner on public.portal_talent_requests(owner_id, created_at desc);
create index portal_talent_request_mentor on public.portal_talent_requests(matched_to, created_at desc) where state='matched';

create table public.portal_talent_deliveries (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.portal_talent_requests(id) on delete cascade,
  recipient uuid not null references public.portal_profiles(id) on delete cascade,
  kind text not null check (kind in ('offer','matched','relay')),
  state text not null default 'pending' check (state in ('pending','sending','sent','unavailable','uncertain','failed')),
  decision boolean,
  leased_chat text,
  peer_chat text,
  lease uuid,
  attempts integer not null default 0,
  created_at timestamptz not null default now(),
  available_at timestamptz not null default now(),
  body text check (char_length(body) between 1 and 1500),
  check ((kind='relay' and state in ('pending','sending','unavailable')) = (body is not null)),
  check (decision is null or kind='offer')
);
create unique index portal_talent_unique_notice on public.portal_talent_deliveries(request_id, recipient, kind) where kind <> 'relay';
create index portal_talent_due_deliveries on public.portal_talent_deliveries(available_at) where state in ('pending','sending','unavailable');

create table public.portal_talent_prompts (
  chat_id text,
  message_id bigint,
  request_id uuid not null references public.portal_talent_requests(id) on delete cascade,
  sender_id uuid not null references public.portal_profiles(id) on delete cascade,
  delivery_id uuid references public.portal_talent_deliveries(id) on delete cascade,
  expires_at timestamptz not null default (now() + interval '20 minutes'),
  primary key(chat_id, message_id)
);

create view public.portal_talent_contacts as
select p.id, p.telegram_id as chat, c.observed_at
from public.portal_profiles p join public.portal_bot_contacts c on c.chat_id=p.telegram_id
where p.active and p.role='student' and c.active;

create view public.portal_talent_candidates as
select r.id as request_id, s.owner_id as recipient, r.created_at
from public.portal_talent_requests r
join public.portal_talent_contacts requester on requester.id=r.owner_id
join public.portal_talent_skills s on s.topic_id=r.topic_id and s.owner_id<>r.owner_id
join public.portal_talent_contacts mentor on mentor.id=s.owner_id
where r.state='open' and not exists (
  select 1 from public.portal_talent_deliveries d
  where d.request_id=r.id and d.recipient=s.owner_id and d.kind='offer'
);

create view public.portal_talent_ready as
select d.id, d.request_id, d.kind, d.body, d.state, d.available_at, d.attempts, recipient.chat,
  peer.chat as other_chat, r.title, r.details->>'level' as level, r.details->>'focus' as focus
from public.portal_talent_deliveries d
join public.portal_talent_requests r on r.id=d.request_id
join public.portal_talent_contacts recipient on recipient.id=d.recipient
join public.portal_talent_contacts peer on peer.id=case when d.recipient=r.owner_id then r.matched_to else r.owner_id end
where ((d.kind='offer' and r.state='open' and d.decision is null and exists (
        select 1 from public.portal_talent_skills s where s.owner_id=d.recipient and s.topic_id=r.topic_id
      )) or (d.kind in ('matched','relay') and r.state='matched' and d.recipient in (r.owner_id,r.matched_to)))
  and (d.kind<>'relay' or d.peer_chat=peer.chat)
  and (d.kind<>'relay' or d.created_at>now()-interval '1 day')
  and ((d.state='pending' and d.available_at<=now())
    or (d.state='unavailable' and (recipient.chat is distinct from d.leased_chat or recipient.observed_at>d.available_at)));

create function public.portal_talent_dashboard(p_owner uuid)
returns jsonb language sql stable set search_path = '' as $$
  select jsonb_build_object(
    'telegramConnected',p.telegram_id is not null,
    'talents',coalesce((select jsonb_agg(jsonb_build_object('topic_id',s.topic_id,'title',s.title,'details',s.details) order by s.updated_at desc)
      from public.portal_talent_skills s where s.owner_id=p.id),'[]'::jsonb),
    'interests',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title,'kind',r.kind,'details',r.details,'status',
      case when r.state<>'open' then r.state
        when r.topic_id is null then 'unlisted'
        when not exists(select 1 from public.portal_talent_contacts c where c.id=p.id)
          or (exists(select 1 from public.portal_talent_skills s join public.portal_profiles m on m.id=s.owner_id and m.active and m.role='student'
                where s.topic_id=r.topic_id and s.owner_id<>p.id)
              and not exists(select 1 from public.portal_talent_skills s join public.portal_talent_contacts m on m.id=s.owner_id
                where s.topic_id=r.topic_id and s.owner_id<>p.id
                and not exists (select 1 from public.portal_talent_deliveries d where d.request_id=r.id and d.recipient=m.id
                  and d.kind='offer' and d.state='unavailable' and d.leased_chat=m.chat and d.available_at>=m.observed_at)))
          then 'telegram'
        when exists(select 1 from public.portal_talent_deliveries d join public.portal_talent_contacts c on c.id=d.recipient and c.chat=d.leased_chat
          join public.portal_talent_skills s on s.owner_id=d.recipient and s.topic_id=r.topic_id
          where d.request_id=r.id and d.state='sent' and d.kind='offer' and d.decision is null) then 'notified'
        else 'waiting' end) order by r.created_at desc)
      from (select * from public.portal_talent_requests where owner_id=p.id order by (state='cancelled'),created_at desc limit 100) r),'[]'::jsonb),
    'connections',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'title',r.title) order by r.created_at desc)
      from (select * from public.portal_talent_requests where matched_to=p.id and state='matched' order by created_at desc limit 100) r),'[]'::jsonb)
  ) from public.portal_profiles p where p.id=p_owner and p.active and p.role='student';
$$;

create function public.portal_talent_change(p_owner uuid, p_action text, p_items jsonb)
returns text language plpgsql set search_path = '' as $$
declare
  added integer;
begin
  perform 1 from public.portal_profiles where id=p_owner and active and role='student' for update;
  if not found then return 'denied'; end if;
  if p_action='save' then
    select count(*) into added from jsonb_array_elements(p_items) i
    where not exists (select 1 from public.portal_talent_skills s where s.owner_id=p_owner and s.topic_id=i->>'topic');
    if added + (select count(*) from public.portal_talent_skills where owner_id=p_owner) > 100 then return 'limit'; end if;
    insert into public.portal_talent_skills(owner_id,topic_id,title,details)
    select p_owner,i->>'topic',i->>'title',i->'details' from jsonb_array_elements(p_items) i
    on conflict(owner_id,topic_id) do update set title=excluded.title, details=excluded.details, updated_at=now();
  elsif p_action='interest' then
    select count(*) into added from jsonb_array_elements(p_items) i
    where not exists (select 1 from public.portal_talent_requests r
      where r.owner_id=p_owner and r.topic_key=i->>'key' and r.state in ('open','matched'));
    if added + (select count(*) from public.portal_talent_requests where owner_id=p_owner and state='open') > 40 then return 'limit'; end if;
    insert into public.portal_talent_requests(owner_id,topic_id,topic_key,title,kind,details)
    select p_owner,i->>'topic',i->>'key',i->>'title',i->>'kind',i->'details' from jsonb_array_elements(p_items) i
    on conflict(owner_id,topic_key) where state in ('open','matched') do nothing;
    if not found then return 'existing'; end if;
  elsif p_action='remove' then
    delete from public.portal_talent_skills where owner_id=p_owner and topic_id=p_items->>'id';
    if not found then return 'missing'; end if;
  elsif p_action='cancel' then
    update public.portal_talent_requests set state='cancelled'
    where owner_id=p_owner and id=(p_items->>'id')::uuid and state='open';
    if not found then return 'missing'; end if;
  else return 'invalid';
  end if;
  return 'ok';
end;
$$;

create function public.portal_talent_has_work()
returns boolean language sql stable set search_path = '' as $$
  select exists(select 1 from public.portal_talent_candidates)
    or exists(select 1 from public.portal_talent_ready)
    or exists(select 1 from public.portal_talent_deliveries where state='sending' and available_at<=now())
    or exists(select 1 from public.portal_talent_deliveries where body is not null and created_at<=now()-interval '1 day');
$$;

create function public.portal_talent_claim()
returns table(id uuid, request_id uuid, kind text, body text, chat text, other_chat text, title text, level text, focus text, lease uuid, attempts integer)
language plpgsql set search_path = '' as $$
begin
  -- An expired lease may have reached Telegram. Retrying an ambiguous send could duplicate it.
  update public.portal_talent_deliveries set state='uncertain',lease=null,body=null
  where state='sending' and available_at<=now();
  update public.portal_talent_deliveries d set state='failed',body=null
  where d.body is not null and d.state in ('pending','unavailable') and d.created_at<=now()-interval '1 day';
  delete from public.portal_talent_prompts where expires_at<=now();

  insert into public.portal_talent_deliveries(request_id,recipient,kind)
  select c.request_id,c.recipient,'offer' from public.portal_talent_candidates c
  order by c.created_at,c.request_id,c.recipient limit 36 on conflict do nothing;

  return query with batch as materialized (
    select v.* from public.portal_talent_ready v join public.portal_talent_deliveries d on d.id=v.id
    order by case v.kind when 'relay' then 0 when 'matched' then 1 else 2 end, v.available_at,v.id
    limit 8 for update of d skip locked
  ), leases as (
    update public.portal_talent_deliveries d set state='sending',leased_chat=b.chat,lease=gen_random_uuid(),
      available_at=now()+interval '2 minutes',attempts=case when d.state='unavailable' then 1 else d.attempts+1 end
    from batch b where d.id=b.id returning d.id,d.lease,d.attempts
  )
  select b.id,b.request_id,b.kind,b.body,b.chat,b.other_chat,b.title,b.level,b.focus,l.lease,l.attempts from batch b join leases l on l.id=b.id;
end;
$$;

create function public.portal_talent_finish(p_id uuid,p_lease uuid,p_result text,p_delay integer)
returns void language sql set search_path = '' as $$
  update public.portal_talent_deliveries set state=p_result,lease=null,
    body=case when p_result in ('pending','unavailable') then body else null end,
    available_at=case when p_result='pending' then now()+make_interval(secs=>greatest(15,least(3600,p_delay))) else now() end
  where id=p_id and lease=p_lease and state='sending'
    and p_result in ('pending','sent','unavailable','uncertain','failed');
$$;

create function public.portal_talent_decide(p_offer uuid,p_chat text,p_accept boolean)
returns text language plpgsql set search_path = '' as $$
declare
  offer public.portal_talent_deliveries;
  wanted public.portal_talent_requests;
begin
  select * into offer from public.portal_talent_deliveries
    where id=p_offer and kind='offer' and leased_chat=p_chat and state in ('sending','sent','uncertain');
  if not found then return 'closed'; end if;
  -- Use the same profile-before-request lock order as web cancellation and talent changes.
  perform p.id from public.portal_profiles p
  where p.id in (offer.recipient,(select r.owner_id from public.portal_talent_requests r where r.id=offer.request_id))
  order by p.id for share;
  select * into wanted from public.portal_talent_requests where id=offer.request_id for update;
  if not found then return 'closed'; end if;
  if not exists(select 1 from public.portal_talent_contacts where id=offer.recipient and chat=p_chat) then return 'closed'; end if;
  if wanted.state='matched' and wanted.matched_to=offer.recipient and p_accept then return 'accepted'; end if;
  if wanted.state<>'open' then return 'closed'; end if;
  select * into offer from public.portal_talent_deliveries where id=p_offer and leased_chat=p_chat;
  if not found then return 'closed'; end if;
  if offer.decision is false then return case when p_accept then 'closed' else 'rejected' end; end if;
  if not p_accept then
    update public.portal_talent_deliveries set decision=false,state='sent',lease=null where id=p_offer;
    return 'rejected';
  end if;
  if not exists(select 1 from public.portal_talent_contacts where id=wanted.owner_id)
    or not exists(select 1 from public.portal_talent_skills where owner_id=offer.recipient and topic_id=wanted.topic_id)
    then return 'closed';
  end if;
  update public.portal_talent_requests set state='matched', matched_to=offer.recipient where id=wanted.id;
  update public.portal_talent_deliveries set decision=true,state='sent',lease=null where id=p_offer;
  insert into public.portal_talent_deliveries(request_id,recipient,kind)
    values(wanted.id,wanted.owner_id,'matched'),(wanted.id,offer.recipient,'matched');
  return 'accepted';
end;
$$;

create function public.portal_talent_peer(p_request uuid,p_chat text)
returns table(sender uuid, recipient uuid, other_chat text, title text) language sql stable set search_path = '' as $$
  select self.id,other.id,other.chat,r.title
  from public.portal_talent_requests r
  join public.portal_talent_contacts self on self.id in (r.owner_id,r.matched_to) and self.chat=p_chat
  join public.portal_talent_contacts other on other.id=case when self.id=r.owner_id then r.matched_to else r.owner_id end
  where r.id=p_request and r.state='matched';
$$;

create function public.portal_talent_relay(p_chat text,p_message bigint,p_body text)
returns text language plpgsql set search_path = '' as $$
declare
  prompt public.portal_talent_prompts;
  peer record;
  delivery uuid;
begin
  select * into prompt from public.portal_talent_prompts where chat_id=p_chat and message_id=p_message and expires_at>now() for update;
  if not found then return 'closed'; end if;
  select * into peer from public.portal_talent_peer(prompt.request_id,p_chat) where sender=prompt.sender_id;
  if not found then return 'closed'; end if;
  if prompt.delivery_id is not null then return 'existing'; end if;
  insert into public.portal_talent_deliveries(request_id,recipient,kind,body,peer_chat)
    values(prompt.request_id,peer.recipient,'relay',p_body,p_chat) returning id into delivery;
  update public.portal_talent_prompts set delivery_id=delivery where chat_id=p_chat and message_id=p_message;
  return 'ok';
end;
$$;

alter table public.portal_talent_skills enable row level security;
alter table public.portal_talent_requests enable row level security;
alter table public.portal_talent_deliveries enable row level security;
alter table public.portal_talent_prompts enable row level security;
revoke all on public.portal_talent_skills, public.portal_talent_requests, public.portal_talent_deliveries, public.portal_talent_prompts,
  public.portal_talent_contacts, public.portal_talent_candidates, public.portal_talent_ready from public,anon,authenticated;
grant select,insert,update,delete on public.portal_talent_skills, public.portal_talent_requests,
  public.portal_talent_deliveries, public.portal_talent_prompts to service_role;
grant select on public.portal_talent_contacts, public.portal_talent_candidates, public.portal_talent_ready to service_role;
revoke execute on function public.portal_talent_dashboard(uuid),public.portal_talent_change(uuid,text,jsonb),public.portal_talent_has_work(),
  public.portal_talent_claim(),public.portal_talent_finish(uuid,uuid,text,integer),public.portal_talent_decide(uuid,text,boolean),
  public.portal_talent_peer(uuid,text),public.portal_talent_relay(text,bigint,text) from public,anon,authenticated;
grant execute on function public.portal_talent_dashboard(uuid),public.portal_talent_change(uuid,text,jsonb),public.portal_talent_has_work(),
  public.portal_talent_claim(),public.portal_talent_finish(uuid,uuid,text,integer),public.portal_talent_decide(uuid,text,boolean),
  public.portal_talent_peer(uuid,text),public.portal_talent_relay(text,bigint,text) to service_role;

-- Separate schedule. Each environment must name its own endpoint before it can send.
do $schedule$
begin
  if exists(select 1 from pg_extension where extname='pg_cron') and exists(select 1 from pg_extension where extname='pg_net')
    and to_regclass('vault.decrypted_secrets') is not null then
    perform cron.schedule('ieaum-deliver-talent', '* * * * *', $job$
      select net.http_get(url := target.decrypted_secret,
        headers := jsonb_build_object('Authorization','Bearer ' || credential.decrypted_secret),timeout_milliseconds := 45000)
      from vault.decrypted_secrets target cross join vault.decrypted_secrets credential
      where target.name='ieaum_talent_worker_url' and credential.name='ieaum_week_worker'
        and target.decrypted_secret ~ '^https://[a-z0-9.-]+/api/week[?]talent=1$'
        and public.portal_talent_has_work();
    $job$);
  end if;
end;
$schedule$;

commit;
