import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import api from '../api/erae-session.ts';
import erae from '../api/erae-tori.ts';
import { adminBotCallback } from '../server/admin-bot.ts';
import { botAllowed } from '../server/admin-grants.ts';
import { decideAnnouncement } from '../server/admin-announcements.ts';
import { managementOwner, ownerAccount, ownerTelegram } from '../server/presence.ts';
import { fixtureSessions, controlCenterFixture, fixtureIds } from './fixtures/control-center.mts';

const fixture = controlCenterFixture();
const origin = 'https://ieaum.ir';
const invoke = (session:string|null, body?:object, from=origin, upstream=false) => api.fetch(new Request(
  (upstream?'https://numeralab.ieaum.ir/api/erae-session':origin+'/api/account')+'?controlCenter=1&role=super_admin',
  { method:body?'POST':'GET',headers:{
    ...(session?{Cookie:'__Host-ieaum='+fixtureSessions[session]}:{}),
    ...(body?{Origin:from,'Content-Type':'application/json'}:{}),
  },body:body?JSON.stringify(body):undefined }));
const ok = async (body:object) => {
  const res = await invoke('owner',body);
  assert.equal(res.status,200,await res.clone().text());
  assert.equal(res.headers.get('Cache-Control'),'private, no-store');
  return res.json();
};

try {
  assert.equal((await invoke(null)).status,401);
  assert.equal((await invoke('expired')).status,401);
  for (const role of ['student','teacher','detached','inactive']) {
    assert.equal((await invoke(role)).status,403);
    for (const action of ['accounts','andaz:report','comment:delete','health','dashboard:entered','usage','jetons:recipients','jetons:grant',
      'jetons:debit','talent:topic-add','overview:activities','presentation:participants','presentation:attendance','usage:time','announcement:students','announcement:queue','announcement:status']) {
      assert.equal((await invoke(role,{action,format:'passed'},origin,true)).status,403);
    }
  }
  assert.equal((await invoke('owner',{action:'accounts'},'https://unrelated.example')).status,403);
  assert.deepEqual(await (await invoke('owner')).json(),{authorized:true});
  assert.ok(fixture.requests.every(item=>['portal_profiles','portal_sessions','portal_admin_grants'].includes(item.table)));
  assert.equal((await invoke(null,{action:'jetons:grant',amount:50})).status,401);
  assert.equal((await invoke('owner',{action:'jetons:grant',id:fixtureIds.room,requestId:fixtureIds.room,amount:6})).status,422);
  assert.equal((await invoke('owner',{action:'usage',range:'constructor'})).status,422);
  const roster = await ok({action:'presentation:participants',id:fixtureIds.room});
  assert.deepEqual(roster.participants.map((row:{accountStatus:string})=>row.accountStatus),['found','missing','unknown']);
  const lookup = fixture.requests.findLast(item=>item.table==='portal_profiles'&&item.filters.has('student_number'));
  assert.equal(lookup?.filters.get('student_number'),'in.(404000001,404000002)');
  assert.equal(lookup?.filters.get('role'),'eq.student');
  assert.equal(lookup?.filters.get('select'),'student_number');
  const ownerRoster = await erae.fetch(new Request(origin+'/erae-tori/api?action=participants&id='+fixtureIds.room,
    {headers:{Cookie:'__Host-ieaum='+fixtureSessions.owner}}));
  assert.equal(ownerRoster.status,200,await ownerRoster.clone().text());
  const ownerRows = (await ownerRoster.json()).participants;
  assert.equal(ownerRows.length,3);
  assert.ok(ownerRows.every((row:object)=>!('studentNumber' in row) && !('accountStatus' in row)));
  const summary = await ok({action:'usage:time',range:'all'});
  assert.equal(summary.services.find((row:{service:string})=>row.service==='presentation').webSeconds,150);
  assert.equal(summary.services.find((row:{service:string})=>row.service==='andaz').estimatedSeconds,0);
  assert.equal((await invoke('owner',{action:'usage:time',range:'constructor'})).status,422);
  const overview=await ok({action:'overview',range:'7d'});
  assert.equal(overview.metrics.length,6);
  assert.ok(overview.metrics.some(metric=>metric.key==='telegram-inactive'));
  assert.equal((await invoke('owner',{action:'overview:activities',range:'constructor'})).status,422);
  const activity=await ok({action:'overview:activities',range:'7d'});
  assert.equal(activity.partial,false);
  assert.equal(activity.events[0].section,'telegram');
  assert.ok(activity.events.some(event=>event.section==='comments'&&event.message==='ثبت دیدگاه خصوصی'));
  assert.equal(JSON.stringify(activity).includes('80000001'),false);
  assert.match(fixture.requests.find(item=>item.table==='portal_talent_requests'&&item.method==='HEAD')?.filters.get('and')??'',/T00:00:00\+03:30/);
  assert.equal((await ok({action:'home:read'})).content.heroTitle,'عنوان از پایگاه آزمایشی');
  assert.ok((await ok({action:'contacts:read'})).content.groups.length>0);
  for (const action of ['accounts','account-reviews','comments','presentations','departures','talent','menchak','menchak:results','telegram:announcements','telegram:channels']) {
    const page=await ok({action,page:1});
    assert.equal(page.rows.length,1,action);
    assert.equal(page.more,false,action);
  }
  assert.equal((await invoke('owner',{action:'accounts',page:0})).status,422);
  await ok({action:'accounts',search:'استاد آزمایشی',page:2});
  const search = fixture.requests.findLast(item=>item.table==='portal_profiles');
  assert.equal(search?.filters.get('offset'),'25');
  assert.match(search?.filters.get('or')??'',/and\(first_name\.ilike/);
  await ok({action:'comment:reply',id:fixtureIds.comment,message:'پاسخ آزمایشی'});
  assert.equal((await ok({action:'comments'})).rows[0].cells[3],'پاسخ آزمایشی');
  assert.deepEqual(await ok({action:'notes:read'}),{configured:true,privateInvite:true});
  assert.equal((await invoke('owner',{action:'notes:save',url:'https://example.com/'})).status,422);
  await ok({action:'notes:save',url:null});
  assert.equal((await ok({action:'notes:read'})).configured,false);
  assert.ok(Array.isArray((await ok({action:'quiz:list'})).quizzes));
  assert.equal((await ok({action:'menchak:ranking'})).ranking[0].points,5);
  assert.equal((await ok({action:'telegram'})).contacts,1);
  assert.equal((await ok({action:'talent',kind:'delivery'})).rows.length,1);
  assert.equal((await ok({action:'health',service:'live-code'})).engine,true);
  assert.equal((await invoke('owner',{action:'health',service:'https://arbitrary.example'})).status,422);
  const andaz=await ok({action:'andaz:report',format:'eligible-preview'});
  assert.equal(andaz.cohort,1);
  assert.ok(andaz.rows.some((row:string[])=>row[0]==='ریاضی عمومی ۲'));
  for (const body of [{action:'andaz:report',format:'passed'},{action:'andaz:report',format:'eligible'},{action:'presentation:attendance',id:fixtureIds.room}]) {
    const response=await invoke('owner',body);
    assert.equal(response.status,200,await response.clone().text());
    assert.match(response.headers.get('Content-Type')??'',/^text\/csv/);
    assert.equal(response.headers.get('Cache-Control'),'private, no-store');
    const csv=new TextDecoder('utf-8',{ignoreBOM:true}).decode(await response.arrayBuffer());
    assert.equal(csv.charCodeAt(0),0xFEFF);
    if (body.action==='presentation:attendance') assert.ok(csv.includes('"404000001","دانشجوی ثبت‌شده","120","غیرفعال","حساب دارد"'));
  }
  assert.equal((await ok({action:'review:reject',id:fixtureIds.pending})).delivery,'unlinked');
  assert.equal((await ok({action:'account-reviews'})).rows.length,0);
  assert.equal((await invoke('owner',{action:'review:reject',id:fixtureIds.pending})).status,409);
  assert.equal((await invoke('owner',{action:'telegram:send'})).status,404);
  assert.ok(fixture.requests.some(item=>item.table==='portal_reject_account_request'));
  const actor='00000000-0000-4000-8000-000000000002';
  const chat='9990000001';
  const update=(channel:string,subject:string,permissions:string[],revision:string|null=null)=>
    ({action:'admins:save',channel,subject,permissions,revision});
  const site=(await ok(update('site',actor,['presentations','quizzes.create','jetons.add']))).grant;
  assert.equal((await invoke('student')).status,200);
  assert.equal((await invoke('student',{action:'presentations',page:1})).status,200);
  assert.equal((await invoke('student',{action:'presentation:attendance',id:fixtureIds.room})).status,200);
  assert.equal((await invoke('student',{action:'presentation:delete',id:fixtureIds.room})).status,403);
  assert.equal((await invoke('student',{action:'accounts',page:1},origin,true)).status,403);
  assert.equal((await invoke('student',{action:'quiz:delete',id:fixtureIds.room})).status,403);
  assert.equal((await invoke('student',{action:'quiz:list'})).status,200);
  assert.equal((await invoke('student',{action:'jetons:debit',id:fixtureIds.room})).status,403);
  assert.equal((await invoke('student',update('site',actor,['accounts.edit'],site.revision))).status,403);
  assert.equal(await botAllowed(chat,'broadcast'),false);
  const bot=(await ok(update('bot',chat,['delivery']))).grant;
  assert.equal(await botAllowed(chat,'delivery'),true);
  assert.equal(await botAllowed(chat,'broadcast'),false);
  const before=fixture.requests.length;
  await decideAnnouncement({id:'cb',from:{id:Number(chat)},message:{chat:{type:'private',id:Number(chat)}},data:'announce-send-all:'+fixtureIds.room});
  assert.equal(fixture.requests.slice(before).some(item=>item.table.includes('announcement')),false);
  const revised=(await ok(update('site',actor,['comments'],site.revision))).grant;
  assert.equal((await invoke('owner',update('site',actor,[],site.revision))).status,409);
  assert.equal((await invoke('student',{action:'presentations',page:1})).status,403);
  assert.equal((await invoke('student',{action:'comments',page:1})).status,200);
  assert.equal((await invoke('student',{action:'announcement:groups'})).status,403);
  const publisher=(await ok(update('site',actor,['telegram.broadcast'],revised.revision))).grant;
  assert.equal((await invoke('student',{action:'announcement:groups'})).status,200);
  assert.equal((await invoke('student',{action:'announcement:queue',id:fixtureIds.room,text:''})).status,422);
  assert.equal((await invoke('student',{action:'comments',page:1})).status,403);
  assert.equal(await botAllowed(chat,'broadcast'),false);
  await ok(update('site',actor,[],publisher.revision));
  assert.equal((await invoke('student')).status,403);
  assert.equal(await botAllowed(chat,'delivery'),true);
  const pressRights = (sender:number,data:string)=>adminBotCallback({
    id:'test-callback',from:{id:sender},message:{chat:{type:'private',id:sender}},data,
  });
  const enable='rights:set:'+chat+':0:1:'+bot.revision.slice(-10);
  await pressRights(Number(chat),enable);
  assert.equal(await botAllowed(chat,'broadcast'),false);
  await pressRights(Number(ownerTelegram),enable);
  assert.equal(await botAllowed(chat,'broadcast'),true);
  await pressRights(Number(ownerTelegram),'rights:set:'+chat+':1:0:'+bot.revision.slice(-10));
  assert.equal(await botAllowed(chat,'delivery'),true);
  const updated=(await ok({action:'admins:get',channel:'bot',subject:chat})).grant;
  await ok(update('bot',chat,[],updated.revision));
  assert.equal(await botAllowed(chat,'delivery'),false);
  console.log('Delegation: channel isolation, owner-only grants, read/write checks, stale writes and immediate revocation passed.');
  console.log('Control Center: owner-only access, same-origin checks, filters, source reads, safe CSVs and isolated writes passed.');
} finally {fixture.restore();}

const priorEnvironment = { ...process.env };
const testOwner = { username:'cc_preview_manager',telegram_id:'9000000000000001' };
try {
  const database = 'https://dashboard-test.example';
  Object.assign(process.env, {
    CONTROL_CENTER_PREVIEW_OWNER:testOwner.telegram_id + ':' + testOwner.username,
    CONTROL_CENTER_PREVIEW_DATABASE:database, SUPABASE_URL:database, VERCEL_ENV:'production',
  });
  assert.equal(managementOwner().telegram,ownerTelegram);
  assert.equal(ownerAccount(testOwner),false);
  process.env.VERCEL_ENV='preview';
  assert.equal(ownerAccount(testOwner),true);
  process.env.SUPABASE_URL='https://different-project.example';
  assert.equal(ownerAccount(testOwner),false);
} finally {
  for (const key of ['CONTROL_CENTER_PREVIEW_OWNER','CONTROL_CENTER_PREVIEW_DATABASE','SUPABASE_URL','VERCEL_ENV']) {
    if (priorEnvironment[key] === undefined) delete process.env[key];
    else process.env[key] = priorEnvironment[key];
  }
}

const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create table public.portal_profiles(id uuid primary key, first_name text, last_name text,
      username text, student_number text, active boolean, role text, review_status text);`);
  for (const migration of ['202611280001_uniludo_ranked','202611280002_uniludo_online']) {
    await db.exec(await readFile(new URL('../supabase/migrations/' + migration + '.sql',import.meta.url),'utf8'));
  }
  await db.exec('grant all on public.portal_uniludo_rooms to service_role');
  await db.exec(await readFile(new URL('../supabase/migrations/202612060001_control_center_menchak_read.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612070001_service_usage_and_jetons.sql',import.meta.url),'utf8'));
  await db.exec('create table public.portal_talent_requests(topic_key text, topic_id text, state text)');
  await db.exec(await readFile(new URL('../supabase/migrations/202612070002_talent_topics_and_jeton_debits.sql',import.meta.url),'utf8'));
  await db.exec(await readFile(new URL('../supabase/migrations/202612090002_delegated_admins.sql',import.meta.url),'utf8'));
  const first='00000000-0000-4000-8000-000000000001';
  const second='00000000-0000-4000-8000-000000000002';
  const inactive='00000000-0000-4000-8000-000000000003';
  const teacher='00000000-0000-4000-8000-000000000004';
  await db.exec('grant select,update on public.portal_profiles to service_role');
  await db.query("insert into public.portal_profiles(id,first_name,active,role,review_status) values ($1,'A',true,'student','approved'), ($2,'B',true,'student','approved'), ($3,'C',false,'student','approved'), ($4,'D',true,'teacher','approved')",[first,second,inactive,teacher]);
  await db.query('insert into public.portal_uniludo_scores(profile_id,points,games,wins) values ($1,15,2,1)',[first]);
  await db.exec('set role service_role');
  for (const id of [first,first,inactive,teacher]) await db.query("select public.portal_record_service_usage($1,'andaz')",[id]);
  const usage=await db.query('select public.portal_student_service_usage(7) as report');
  assert.deepEqual(usage.rows,[{report:{eligible:2,counts:{andaz:1}}}]);
  const grant=(id:string,amount:number,key:string,source='site')=>
    db.query("select public.portal_uniludo_grant_jetons($1,'100',$2,$3,$4) as status",[id,source,key,amount]);
  assert.deepEqual((await grant(second,50,'request')).rows,[{status:'added'}]);
  assert.deepEqual((await grant(second,50,'request')).rows,[{status:'already-added'}]);
  assert.deepEqual((await grant(second,55,'request')).rows,[{status:'conflict'}]);
  assert.deepEqual((await grant(inactive,50,'another')).rows,[{status:'inactive'}]);
  await assert.rejects(grant(first,6,'invalid'),{code:'23514'});
  await grant(second,5,'bot-request','telegram');
  const leaderboard=await db.query("select name,points,\"manualPoints\",games,mine from public.portal_uniludo_leaderboard_with_grants($1,'points')",[second]);
  assert.deepEqual(leaderboard.rows,[{name:'B',points:0,manualPoints:55,games:0,mine:true},{name:'A',points:15,manualPoints:0,games:2,mine:false}]);
  assert.deepEqual((await db.query("select name,points from public.portal_uniludo_leaderboard($1,'points')",[second])).rows,[{name:'A',points:15}]);
  const debit=(id:string,amount:number,key:string)=>
    db.query("select public.portal_uniludo_debit_jetons($1,'100','site',$2,$3) as status",[id,key,amount]);
  assert.deepEqual((await debit(second,45,'debit')).rows,[{status:'removed'}]);
  assert.deepEqual((await debit(second,45,'debit')).rows,[{status:'already-removed'}]);
  assert.deepEqual((await debit(second,5,'debit')).rows,[{status:'conflict'}]);
  assert.deepEqual((await debit(second,15,'too-much')).rows,[{status:'insufficient'}]);
  await db.query("insert into public.portal_admin_grants(channel,subject,profile_id,permissions) values ('site',$1::text,$1::text::uuid,array['presentations'])",[first]);
  await assert.rejects(db.query("insert into public.portal_admin_grants(channel,subject,permissions) values ('site','123',array['presentations'])"),{code:'23514'});
  const adjusted=await db.query("select name,points,\"manualAdded\",\"manualRemoved\" from public.portal_uniludo_leaderboard_with_adjustments($1,'points')",[second]);
  assert.deepEqual(adjusted.rows,[{name:'A',points:15,manualAdded:0,manualRemoved:0},{name:'B',points:0,manualAdded:55,manualRemoved:45}]);
  assert.deepEqual((await db.query("select public.portal_uniludo_grant_jetons($1,$2,'site','delegate',5) as status",[second,first])).rows,[{status:'added'}]);
  await assert.rejects(db.query("select public.portal_uniludo_grant_jetons($1,$2,'telegram','invalid-telegram-actor',5)",[second,first]),{code:'23514'});
  await db.query('select id,title,mode,status,capacity,touched_at,player_count from public.portal_control_center_menchak_rooms');
  await db.query('select room_id,title,points,completed_at from public.portal_control_center_menchak_results');
  await db.query('select state from public.portal_uniludo_rooms');
  await assert.rejects(db.query("update public.portal_control_center_menchak_rooms set title='not allowed'"),{code:'42501'});
  await db.exec('reset role; set role ieaum_menchak_report_reader');
  await assert.rejects(db.query('select state from public.portal_uniludo_rooms'),{code:'42501'});
  await assert.rejects(db.query('select student_number from public.portal_uniludo_room_results'),{code:'42501'});
  await assert.rejects(db.query("update public.portal_uniludo_rooms set title='not allowed'"),{code:'42501'});
  for (const role of ['anon','authenticated']) {
    await db.exec(`reset role; set role ${role}`);
    await assert.rejects(db.query('select * from public.portal_admin_grants'),{code:'42501'});
    await assert.rejects(db.query('select title from public.portal_uniludo_rooms'),{code:'42501'});
    await assert.rejects(db.query('select title from public.portal_control_center_menchak_rooms'),{code:'42501'});
    await assert.rejects(db.query('select title from public.portal_control_center_menchak_results'),{code:'42501'});
    await assert.rejects(db.query('select public.portal_student_service_usage(7)'),{code:'42501'});
    await assert.rejects(db.query('select amount from public.portal_uniludo_jeton_grants'),{code:'42501'});
    await assert.rejects(db.query("select public.portal_uniludo_grant_jetons($1,'100','site','forbidden',5)",[second]),{code:'42501'});
    await assert.rejects(db.query("select public.portal_uniludo_debit_jetons($1,'100','site','forbidden',5)",[second]),{code:'42501'});
  }
  console.log('Control Center: local PostgreSQL verified narrow read-only Menchak grants and legacy RPC migrations.');
} finally { await db.close(); }
