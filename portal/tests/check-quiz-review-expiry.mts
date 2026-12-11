import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const teacher = '00000000-0000-4000-8000-000000000001';
const student = '00000000-0000-4000-8000-000000000002';
const other = '00000000-0000-4000-8000-000000000003';
const announcement = '00000000-0000-4000-8000-000000000004';
const contents = JSON.stringify([{prompt:'تستی',correct:0,points:0.25},{prompt:'تشریحی',type:'written',points:1.75}]);
const scalar = async (sql:string,params:unknown[] = []) => (await db.query<{value:unknown}>(sql,params)).rows[0]?.value;
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, raw_app_meta_data jsonb default '{}');
    create schema cron; create table cron.job(name text, cron_expression text, command text);
    create function cron.schedule(text,text,text) returns void language sql as 'insert into cron.job values ($1,$2,$3)';`);
  const paths = ['202611130001_portal','202611140004_quiz_timing','202611160002_admin_announcements','202611180001_bot_services','202611180002_erae_tori','202611190001_presentations_and_week'];
  const migrate = async (name:string) => db.exec(await readFile(new URL('../supabase/migrations/' + name + '.sql',import.meta.url),'utf8'));
  for (const migration of paths) await migrate(migration);
  await db.exec('alter table public.portal_profiles add column if not exists former_telegram_id text');
  for (const migration of ['202611200001_bot_broadcasts','202611200003_bot_messages','202611270001_bot_notes_and_announcement_status','202612020001_quiz_management','202612090003_quiz_written_and_bot_cancel','202612110001_quiz_review_and_selected_announcements']) await migrate(migration);
  await db.query('insert into auth.users(id) values ($1),($2),($3)',[teacher,student,other]);
  await db.query(`insert into public.portal_profiles(id,role,username,first_name,last_name,student_number,birth_date,telegram_id)
    values ($1,'teacher','teacher','آزمون','محلی',null,null,'9100'),($2,'student','sample','دانشجو','یک','40000001','2006-01-01','9101'),
    ($3,'student','others','دانشجو','دو','40000002','2006-01-01','9102')`,[teacher,student,other]);
  const quiz = await scalar(`insert into public.portal_quizzes(owner_id,title,content,audience,published,deadline_at)
    values($1,'محلی',$2,array['sample','others'],true,now()-interval '72 hours') returning id as value`,[teacher,contents]);
  const version = await scalar('select quiz_version as value from public.portal_quizzes where id=$1',[quiz]);
  const submitted = await scalar(`insert into public.portal_submissions(quiz_id,student_id,answers,score)
    values($1,$2,'[0,"پاسخ خصوصی"]',25) returning submitted_at::text as value`,[quiz,student]);
  const current = await scalar(`insert into public.portal_quizzes(owner_id,title,content,audience,published,deadline_at)
    values($1,'باز',$2,array['sample'],true,now()+interval '1 hour') returning id as value`,[teacher,contents]);
  await db.query(`insert into public.portal_submissions(quiz_id,student_id,answers,score) values($1,$2,'[0,"حفظ شود"]',25)`,[current,student]);
  assert.equal(await scalar('select public.portal_confirm_quiz_results($1,$2) as value',[quiz,version]),'pending');
  assert.equal(await scalar('select public.portal_save_quiz_grades($1,$2,$3,$4,null,$5,175) as value',[quiz,version,student,submitted,'[150]']),true);
  assert.equal(await scalar('select public.portal_confirm_quiz_results($1,$2) as value',[quiz,version]),'new');
  assert.equal(await scalar('select public.portal_confirm_quiz_results($1,$2) as value',[quiz,version]),'confirmed');
  assert.equal(await scalar('select public.portal_save_quiz_grades($1,$2,$3,$4,$5,$6,125) as value',[quiz,version,student,submitted,'[150]','[100]']),false);
  const job = await scalar("select command as value from cron.job where name='ieaum-purge-quiz-answers'");
  assert.equal(job,'select public.portal_purge_expired_quiz_answers()');
  await db.exec(String(job));
  assert.deepEqual(await scalar('select answers as value from public.portal_submissions where quiz_id=$1',[quiz]),[]);
  assert.deepEqual(await scalar('select archived_choice_points as value from public.portal_submissions where quiz_id=$1',[quiz]),[25,null]);
  assert.deepEqual(await scalar('select answers as value from public.portal_submissions where quiz_id=$1',[current]),[0,'حفظ شود']);
  assert.equal(await scalar('select score as value from public.portal_submissions where quiz_id=$1',[quiz]),175);
  assert.equal(await scalar('select public.portal_purge_expired_quiz_answers() as value'),0);
  assert.equal(await scalar("select public.portal_queue_selected_announcement($1,'9100','پیام آزمایشی',array['sample']) as value",[announcement]),1);
  assert.equal(await scalar("select public.portal_queue_selected_announcement($1,'9100','پیام تکراری',array['others']) as value",[announcement]),null);
  assert.equal(await scalar('select chat_id as value from public.portal_announcement_deliveries where announcement_id=$1',[announcement]),'9101');
  await db.query('update public.portal_announcement_deliveries set available_at=now() where announcement_id=$1',[announcement]);
  assert.equal(await scalar('select count(*)::int as value from public.portal_claim_announcement_deliveries(12) where announcement_id=$1',[announcement]),1);
  await db.query("update public.portal_announcement_deliveries set state='sent' where announcement_id=$1",[announcement]);
  assert.equal(await scalar('select delivered as value from public.portal_finish_announcements() where announcement_id=$1',[announcement]),1);
  assert.equal(await scalar("select delivered as value from public.portal_announcement_status('9100',$1)",[announcement]),1);
  assert.equal(await scalar("select delivered as value from public.portal_announcement_status('9101',$1)",[announcement]),undefined);
  assert.equal(await scalar("select has_function_privilege('anon','public.portal_purge_expired_quiz_answers()','execute') as value"),false);
  assert.equal(await scalar("select has_function_privilege('authenticated','public.portal_queue_selected_announcement(uuid,text,text,text[])','execute') as value"),false);
} finally { await db.close(); }
console.log('Verified scheduled answer expiry, durable per-question marks, grade locking, narrow grants and idempotent selected delivery.');
