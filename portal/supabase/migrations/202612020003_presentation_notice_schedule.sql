-- Apply after the updated presentation API is deployed.
select cron.schedule('ieaum-deliver-presentation-expiry', '* * * * *', $job$
  select net.http_post(
    url := 'https://numeralab.ieaum.ir/api/erae-tori?action=expiry-worker',
    headers := jsonb_build_object('Authorization', 'Bearer ' || decrypted_secret, 'Content-Type', 'application/json'),
    body := '{}'::jsonb
  )
  from vault.decrypted_secrets
  where name = 'ieaum_week_worker' and (
    exists (select 1 from public.erae_expiry_notices where not sent and coalesce(lease_until, '-infinity') <= now())
    or exists (
      select 1 from public.erae_rooms r join public.portal_profiles p on p.id = r.owner_id
      where r.expires_at > now() and r.expires_at <= now() + interval '3 hours'
        and p.active and p.telegram_id is not null
        and not exists (select 1 from public.erae_expiry_notices n
          where n.room_id = r.id and n.expires_at = r.expires_at and n.kind = 'warning')
    )
    or exists (select 1 from public.erae_expiry_notices where kind = 'deleted' and sent)
  );
$job$);
