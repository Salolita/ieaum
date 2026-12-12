import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile,readdir } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';

const db = new PGlite();
const folder = new URL('../supabase/migrations/',import.meta.url);
const fixtureId = (id:number) => '00000000-0000-4000-8000-' + String(id).padStart(12,'0');
const [owner,student,other,inactive,announcement,quiz,room,game] = [1,2,3,4,5,6,7,8].map(fixtureId);
const migrations = new Set([
  '202611130001','202611140001','202611140002','202611140003','202611140004','202611160002','202611180001','202611180002','202611180004','202611190001',
  '202611200001','202611200003','202611250003','202611250004','202611270001','202611280001','202611280002',
  '202611280003','202611280004','202611290001','202612020001','202612020002','202612070001','202612070002',
  '202612090001','202612090002','202612090003','202612110001','202612120001','202612120002',
]);
const scalar = async (sql:string,params:unknown[] = []) => (await db.query<{value:unknown}>(sql,params)).rows[0]?.value;
const digest = (value:string) => createHash('sha256').update(value).digest('hex');
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key,email text,created_at timestamptz default now(),raw_app_meta_data jsonb default '{}');
    create schema cron; create function cron.schedule(text,text,text) returns void language sql as 'select';`);
  for (const filename of (await readdir(folder)).sort()) {
    if (!migrations.has(filename.split('_',1)[0])) continue;
    try { await db.exec(await readFile(new URL(filename,folder),'utf8')); }
    catch(error) { throw Error(filename+': '+(error as Error).message); }
  }
  await db.query('insert into auth.users(id) values ($1),($2),($3),($4)',[owner,student,other,inactive]);
  await db.query(`insert into public.portal_profiles(id,role,username,first_name,last_name,student_number,birth_date,telegram_id,active,review_status)
    values ($1,'student','testowner','آزمون','محلی','40000001','2006-01-01','9100',true,'approved'),
    ($2,'student','sample','دانشجو','یک','40000002','2006-01-01','9101',true,'approved'),
    ($3,'student','others','دانشجو','دو','40000003','2006-01-01','9102',true,'approved'),
    ($4,'student','inactive','دانشجو','سه','40000004','2006-01-01','9103',false,'approved')`,[owner,student,other,inactive]);
  await db.query(`insert into public.portal_announcements(id,admin_telegram_id,source_message_id,body,selected_profile_ids,selection_key)
    values($1,'9100',777,'فقط گیرندهٔ مجاز',array[$2,$3]::uuid[],'1234abcd')`,[announcement,student,inactive]);
  const enqueue = (chat:string,key:string) => scalar('select public.portal_enqueue_bot_selection($1,$2,42,$3) as value',[announcement,chat,key]);
  assert.equal(await enqueue('9100','12340000'),null);
  assert.equal(await enqueue('9102','1234abcd'),null);
  assert.equal(await enqueue('9100','1234abcd'),1);
  assert.equal(await enqueue('9100','1234abcd'),null);
  assert.deepEqual(await scalar('select array_agg(chat_id) as value from public.portal_announcement_deliveries where announcement_id=$1',[announcement]),['9101']);
  assert.equal(await scalar('select selected_profile_ids as value from public.portal_announcements where id=$1',[announcement]),null);
  assert.equal(await scalar("select has_function_privilege('authenticated','public.portal_enqueue_bot_selection(uuid,text,bigint,text)','execute') as value"),false);

  await db.query("insert into public.portal_quiz_student_groups(owner_id,name,student_ids) values($1,'گروه مشترک',array[$2,$3]::uuid[]),($1,'گروه تک‌نفره',array[$2]::uuid[])",[owner,student,other]);
  await db.query(`insert into public.portal_quizzes(id,owner_id,title,content,audience,published,invitation_delivery)
    values($1,$2,'کلاس','[{"prompt":"نمونه","correct":0}]',array['sample','others'],true,
    '{"failures":[{"username":"sample","reason":"آزمایشی"},{"username":"others","reason":"آزمایشی"}]}'::jsonb)`,[quiz,owner]);
  await db.query("insert into public.portal_submissions(quiz_id,student_id,answers,score) values ($1,$2,'[0]',1),($1,$3,'[0]',1)",[quiz,student,other]);
  const studentKey = digest(room+':40000002');
  const body = JSON.stringify({players:{one:{name:'دانشجو یک',studentKey},two:{name:'دانشجو دو',studentKey:digest(room+':40000003')}},removedPlayers:[studentKey]});
  await db.query("insert into public.erae_rooms(id,owner_id,join_code,admin_digest,title,caption,body,page_count) values($1,$2,'local-test','placeholder','محلی','',$3,1)",[room,owner,body]);
  await db.query("insert into public.erae_attendance(room_id,run_id,student_key,student_number,name,seen_at) values($1,'initial',$2,'40000002','دانشجو یک',now())",[room,studentKey]);
  const eventTime = '2026-12-12T10:00:00Z';
  const eventId = digest(JSON.stringify(['quiz',quiz,student,Date.parse(eventTime)/60_000]));
  await db.query("insert into public.portal_presence_events(id,day,service,session_title,attendee_name,mode,created_at) values($1,'2026-12-12','quiz','کلاس','دانشجو یک','report',$2)",[eventId,eventTime]);
  await db.query("insert into public.portal_uniludo_rooms(id,owner_id,title,capacity,mode,status,state) values($1,$2,'محلی',2,'casual','playing',$3)",
    [game,other,JSON.stringify({players:[{name:'دانشجو یک',teamId:'optimization'},{name:'دانشجو دو',teamId:'analytics'}]})]);
  await db.query("insert into public.portal_uniludo_room_players(room_id,profile_id,team) values($1,$2,'optimization'),($1,$3,'analytics')",[game,student,other]);
  await db.query("insert into public.portal_andaz_passed_courses(profile_id,slot,course_id,credits) values($1,'1','1',3),($2,'1','1',3)",[student,other]);
  const purge = (actor:string,name:string) => scalar("select public.portal_purge_student_account($1,$2,$3,array['9100'],'testowner') as value",[student,actor,name]);
  assert.equal(await purge(other,'sample'),'protected');
  assert.equal(await purge(owner,'others'),'protected');
  assert.equal(await purge(owner,'sample'),'playing');
  assert.equal(await scalar('select username as value from public.portal_profiles where id=$1',[student]),'sample');
  await db.query("update public.portal_uniludo_rooms set status='finished' where id=$1",[game]);
  assert.equal(await purge(owner,'sample'),'purged');
  assert.equal(await scalar("select has_function_privilege('anon','public.portal_purge_student_account(uuid,uuid,text,text[],text)','execute') as value"),false);
  assert.equal(await scalar('select count(*)::int as value from auth.users where id=$1',[student]),0);
  assert.equal(await scalar('select count(*)::int as value from public.portal_andaz_passed_courses where profile_id=$1',[other]),1);
  assert.equal(await scalar('select count(*)::int as value from public.portal_announcement_deliveries where announcement_id=$1',[announcement]),0);
  assert.deepEqual(await scalar('select audience as value from public.portal_quizzes where id=$1',[quiz]),['others']);
  assert.equal(await scalar('select count(*)::int as value from public.portal_submissions where quiz_id=$1',[quiz]),1);
  assert.equal(await scalar('select count(*)::int as value from public.portal_presence_events where id=$1',[eventId]),0);
  assert.equal(await scalar("select body->'players'->'one' as value from public.erae_rooms where id=$1",[room]),null);
  assert.equal(await scalar("select body->'players'->'two'->>'name' as value from public.erae_rooms where id=$1",[room]),'دانشجو دو');
  assert.deepEqual(await scalar("select student_ids as value from public.portal_quiz_student_groups where name='گروه تک‌نفره'"),[]);
  assert.equal(await scalar("select state->'players'->0->>'name' as value from public.portal_uniludo_rooms where id=$1",[game]),'بازیکن حذف‌شده');
} catch(error) {
  console.error((error as Error).message);
  process.exitCode = 1;
} finally { await db.close(); }
if (!process.exitCode) console.log('Verified selected Telegram queue scope, replay safety, race guard, isolated account erasure and retention of other members.');
