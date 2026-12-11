import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { createInitialMatch, getActivePlayer, getLegalMoves, timeoutRoll } from '../uniludo/rules.ts';
import { placementPoints } from '../uniludo/service.ts';

const db = new PGlite();
const migrations = [
  '202611130001_portal', '202611140004_quiz_timing', '202611180001_bot_services', '202611180002_erae_tori',
  '202611190001_presentations_and_week', '202611250003_site_comments_and_review_delivery', '202611250004_presence_and_moderation',
  '202611280001_uniludo_ranked', '202611280002_uniludo_online', '202611280005_uniludo_turn_timing',
  '202611280004_andaz_courses', '202611290001_talent', '202612070001_service_usage_and_jetons',
  '202612020001_quiz_management', '202612020002_presentation_lifecycle', '202612020004_uniludo_room_reliability',
  '202612090001_service_usage_time', '202612090003_quiz_written_and_bot_cancel',
];
const ids = Array.from({length: 9}, (_, index) => '00000000-0000-4000-8000-' + String(index + 1).padStart(12, '0'));
const scalar = async (sql: string, params: unknown[] = []) => (await db.query<{ value: any }>(sql, params)).rows[0]?.value;
const room = (id: string, roomId: string | null, action: string, data = {}) =>
  scalar('select public.portal_uniludo_room($1,$2,$3,$4) as value', [id,roomId,action,JSON.stringify(data)]);

try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key,raw_app_meta_data jsonb default '{}'::jsonb);
    create table public.portal_bot_contacts(chat_id text primary key,active boolean not null,observed_at timestamptz not null);`);
  for (const migration of migrations) await db.exec(await readFile(new URL('../supabase/migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  await db.exec(`create schema cron; create schema net; create schema vault;
    create table cron.job(name text, cron_expression text, command text);
    create function cron.schedule(text,text,text) returns void language sql
      as 'insert into cron.job values ($1,$2,$3)';
    create table net.requests(url text, headers jsonb, body jsonb);
    create function net.http_post(url text, headers jsonb, body jsonb) returns void language sql
      as 'insert into net.requests values ($1,$2,$3)';
    create table vault.decrypted_secrets(name text,decrypted_secret text);
    insert into vault.decrypted_secrets values ('ieaum_week_worker','fixture');`);
  await db.exec(await readFile(new URL('../supabase/migrations/202612020003_presentation_notice_schedule.sql', import.meta.url), 'utf8'));
  const noticeJob = await scalar("select command as value from cron.job where name='ieaum-deliver-presentation-expiry'");
  await db.exec(noticeJob);
  assert.equal(await scalar('select count(*)::int as value from net.requests'),0);
  for (const [index, id] of ids.entries()) {
    await db.query('insert into auth.users(id) values ($1)', [id]);
    await db.query(`insert into public.portal_profiles (id,role,username,first_name,last_name,student_number,birth_date,telegram_id)
      values ($1,'student',$2,'دانشجو','آزمایشی',$3,'2006-01-01',$4)`, [id,'student'+index,'40000000'+index,String(1000+index)]);
  }

  const quiz = await scalar(`insert into public.portal_quizzes(owner_id,title,content,audience,published,duration_minutes)
    values ($1,'Test','[]',array['student1'],true,15) returning id as value`,[ids[0]]);
  const firstVersion = await scalar('select quiz_version as value from public.portal_quizzes where id=$1',[quiz]);
  assert.ok(await scalar('select public.portal_start_quiz($1,$2) as value',[quiz,ids[1]]));
  assert.equal(await scalar("select public.portal_submit_quiz($1,$2,'[]',0) as value",[quiz,ids[1]]),0);
  const updatedQuiz = JSON.stringify({title:'Edited', audience:['student2'], content:[], notify_telegram:false});
  assert.equal(await scalar('select public.portal_edit_quiz_as_manager($1,$2) as value',[quiz,updatedQuiz]),false);
  assert.equal(await scalar('select public.portal_reset_quiz($1) as value',[quiz]),true);
  assert.equal(await scalar('select published as value from public.portal_quizzes where id=$1',[quiz]),false);
  assert.equal(await scalar('select count(*)::int as value from public.portal_quiz_starts'),0);
  assert.equal(await scalar('select count(*)::int as value from public.portal_submissions'),0);
  assert.equal(await scalar('select public.portal_start_quiz($1,$2) as value',[quiz,ids[1]]),null);
  assert.equal(await scalar('select public.portal_edit_quiz_as_manager($1,$2) as value',[quiz,updatedQuiz]),true);
  assert.equal(await scalar('select notify_telegram as value from public.portal_quizzes where id=$1',[quiz]),false);
  assert.equal(await scalar("select has_table_privilege('anon','public.portal_bot_cancelled_prompts','select') as value"),false);
  assert.equal(await scalar("select has_table_privilege('authenticated','public.portal_bot_cancelled_prompts','update') as value"),false);
  assert.equal(await scalar("select has_table_privilege('service_role','public.portal_bot_cancelled_prompts','insert') as value"),true);
  assert.equal(await scalar("select has_function_privilege('anon','public.portal_edit_quiz_as_manager(uuid,jsonb)','execute') as value"),false);
  await db.query('update public.portal_quizzes set published=true where id=$1',[quiz]);
  assert.equal(await scalar("select public.portal_submit_quiz_checked($1,$2,'[]',0,$3) as value",[quiz,ids[2],firstVersion]),null);

  const presentation = await scalar(`insert into public.erae_rooms
    (owner_id,join_code,admin_digest,title,caption,page_count,published,body,expires_at)
    values ($1,'join','digest','Seminar','',1,true,$2,now()+interval '3 hours') returning id as value`,
    [ids[0], JSON.stringify({position:0,furthest:0,questions:[],players:{guest:{name:'Student',studentKey:'student-key'}}})]);
  const pulse = (access: string) => scalar("select public.erae_attendance_pulse($1,'initial',null,$2,'400000001') as value",[presentation,access]);
  await db.exec(noticeJob);
  assert.match(await scalar('select url as value from net.requests'),/erae-tori\?action=expiry-worker$/);
  await pulse('wrong-key');
  assert.equal(await scalar('select count(*)::int as value from public.erae_attendance'),0);
  await pulse('guest');
  await db.exec("update public.erae_attendance set active_since = now()-interval '10 seconds'");
  await pulse('guest');
  assert.equal(await scalar('select seconds::int as value from public.erae_attendance'),10);
  await db.query("insert into public.portal_andaz_passed_courses values ($1,'1','1',3)",[ids[2]]);
  await db.query(`insert into public.portal_service_time(day,profile_id,service,source,last_seen)
    select (now() at time zone 'Asia/Tehran')::date,$1,'andaz',source,now()-interval '30 seconds'
    from unnest(array['web','bot']) source`, [ids[2]]);
  await db.exec('grant select (profile_id, completed_at) on public.portal_uniludo_room_results to service_role');
  await db.exec('set role service_role');
  const recordTime = (source:string) => scalar("select public.portal_service_time_pulse($1,'andaz',$2,false) as value",[ids[2],source]);
  await recordTime('web');
  await recordTime('web'); // Concurrent tabs cannot bank another interval.
  await recordTime('bot');
  const usage = await scalar('select public.portal_service_time_summary(null) as value');
  assert.deepEqual(usage.presentation,{users:1,webSeconds:10,botSeconds:0,estimatedSeconds:300,attendances:1});
  assert.deepEqual(usage.andaz,{users:1,webSeconds:30,botSeconds:30,estimatedSeconds:60,attendances:0});
  assert.equal((await scalar('select public.portal_service_time_summary(1) as value')).andaz.estimatedSeconds,0);
  await db.exec('reset role');
  for (const role of ['anon','authenticated']) {
    await db.exec('set role '+role);
    await assert.rejects(db.query('select public.portal_service_time_summary(null)'),{code:'42501'});
    await assert.rejects(db.query('select * from public.portal_service_time'),{code:'42501'});
    await db.exec('reset role');
  }
  const warning = await scalar("select to_jsonb(n) as value from public.erae_claim_expiry_notices() n");
  assert.equal(warning.kind,'warning');
  assert.equal(await scalar("select count(*)::int as value from public.erae_claim_expiry_notices()"),0);
  const expected = await scalar('select expires_at::text as value from public.erae_rooms where id=$1',[presentation]);
  assert.equal(await scalar('select public.erae_extend_retention($1,$2,$3) as value',[presentation,ids[1],expected]),null);
  assert.equal(await scalar('select extract(epoch from (public.erae_extend_retention($1,$2,$3)-$3::timestamptz))::int as value',[presentation,ids[0],expected]),259200);
  assert.equal(await scalar('select public.erae_extend_retention($1,$2,$3) as value',[presentation,ids[0],expected]),null);
  await db.query("update public.erae_rooms set expires_at=now()-interval '1 minute' where id=$1",[presentation]);
  await db.query('delete from public.erae_rooms where id=$1',[presentation]);
  assert.equal(await scalar('select count(*)::int as value from public.erae_attendance'),0);
  assert.equal((await scalar("select to_jsonb(n) as value from public.erae_claim_expiry_notices() n")).kind,'deleted');

  const groups = await Promise.all([2,3,4].map((capacity, index) => room(ids[index], null, 'create', {capacity,mode:'ranked',title:'room'+index})));
  const teams = ['optimization','projects','analytics','production'] as const;
  for (const [index, group] of groups.entries()) {
    const players = [ids[index], ...ids.slice(3,3+group.capacity-1)];
    await Promise.all(players.map((profile, seat) => room(profile, group.id, 'join', {team:teams[seat]})));
    const viewed = await room(ids[8],group.id,'view');
    assert.equal(viewed.members.length,group.capacity);
    assert.ok(viewed.members.every(member => member.present));
    const state = createInitialMatch({playerCount:group.capacity,ruleMode:'student',humanTeam:'optimization',vsBots:false});
    state.players.forEach((player,i) => { player.teamId = viewed.members[i].team; });
    const started = await room(ids[index],group.id,'start',{revision:viewed.revision,state:{...state,deadlineAt:1}});
    assert.equal(started.status,'playing');
    assert.ok(started.state.deadlineAt - started.clockMs >= 9900);
    const early = await scalar('select public.portal_uniludo_timed_play($1,$2,$3,$4,true,0) as value',
      [ids[index],group.id,started.revision,JSON.stringify(state)]);
    assert.deepEqual(early,{stale:true});
    const result = {...started.state,phase:'finished',players:started.state.players.map((player,i) => ({...player,finishRank:i+1}))};
    const actor = players[teams.indexOf(getActivePlayer(started.state).teamId)];
    const played = await scalar('select public.portal_uniludo_timed_play($1,$2,$3,$4,false,0) as value',
      [actor,group.id,started.revision,JSON.stringify(result)]);
    assert.equal(played.status,'finished');
    const points = (await db.query<{points:number}>('select points from public.portal_uniludo_room_results where room_id=$1 order by place',[group.id])).rows.map(row=>row.points);
    assert.deepEqual(points,players.map((_,i)=>placementPoints(group.capacity,i+1)));
  }
  const base = createInitialMatch({playerCount:3,ruleMode:'student',humanTeam:'optimization',vsBots:false});
  const seeded = { ...base, pawns:base.pawns.map(pawn => pawn.playerId === 0 ? {...pawn,progress:5} : pawn) };
  const fourth = Array.from({length:4}).reduce<typeof base>(state => timeoutRoll(state),seeded);
  assert.equal(fourth.players[0].eliminated,false);
  const fifth = timeoutRoll(fourth);
  assert.equal(fifth.players[0].eliminated,true);
  assert.ok(fifth.pawns.filter(pawn=>pawn.playerId===0).every(pawn=>pawn.progress===-1));
  assert.notEqual(getActivePlayer(fifth).id,0);
  assert.deepEqual(getLegalMoves(fifth,0,6),[]);
  console.log('Verified quiz reset, presentation attendance retention, expiry notices, concurrent rooms, timers, placements, and timeout elimination.');
} catch (error) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
} finally {
  await db.close();
}
