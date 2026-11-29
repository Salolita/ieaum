-- Run once in the main IEAUM project after applying the Talent migration.
do $$
declare
  endpoint constant text := 'https://numeralab.ieaum.ir/api/week?talent=1';
  saved_endpoint text;
begin
  if to_regprocedure('public.portal_talent_has_work()') is null then
    raise exception 'Apply 202611290001_talent.sql before enabling Talent notices';
  end if;
  if not exists (select 1 from cron.job where jobname='ieaum-deliver-talent' and active) then
    raise exception 'The Talent schedule is missing or disabled';
  end if;
  if not exists (select 1 from vault.secrets where name='ieaum_week_worker') then
    raise exception 'The existing IEAUM worker credential is missing';
  end if;
  select decrypted_secret into saved_endpoint from vault.decrypted_secrets where name='ieaum_talent_worker_url';
  if not found then
    perform vault.create_secret(endpoint,'ieaum_talent_worker_url','Production endpoint for Talent notices');
  elsif saved_endpoint is distinct from endpoint then
    raise exception 'An alternate Talent worker endpoint is configured. Review that setting before enabling production delivery';
  end if;
end;
$$;

select true as talent_worker_configured;
