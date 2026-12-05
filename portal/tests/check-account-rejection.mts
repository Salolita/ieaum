import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { decideReview } from '../server/account-review.ts';

const db = new PGlite();
const sql = async (text: string, params: unknown[] = []) => (await db.query(text, params)).rows as Record<string, unknown>[];
const ids = Array.from({ length: 4 }, (_, n) => '00000000-0000-4000-8000-00000000000' + (n + 1));
const msgs: Record<string, unknown>[] = [];
Object.assign(process.env, { SUPABASE_URL:'https://reject-fixture.test', SUPABASE_SECRET_KEY:'test',
  TELEGRAM_ADMIN_IDS:'100', TELEGRAM_BOT_TOKEN:'test' });
globalThis.fetch = async (input, options) => {
  const url = new URL(String(input));
  const payload = JSON.parse(String(options?.body));
  if (url.hostname === 'api.telegram.org') {
    msgs.push({ method:url.pathname.split('/').at(-1), ...payload });
    return Response.json({ ok:true });
  }
  assert.equal(url.hostname, 'reject-fixture.test');
  if (url.pathname.endsWith('/portal_reject_account_request')) {
    return Response.json(await sql('select * from public.portal_reject_account_request($1,$2)', [payload.p_id, payload.p_excluded_chat]));
  }
  assert.equal(options?.method, 'PATCH');
  const id = url.searchParams.get('id')!.slice(3);
  return Response.json(await sql(`update public.portal_profiles set active=true,review_status='approved'
    where id=$1 and review_status='pending' and not active
    returning id,role,first_name,last_name,student_number,course_name,telegram_id`, [id]));
};
const decide = (action: string, profileId: string, chat = 100) => decideReview({
  id:'fixture', data:action + ':' + profileId, from:{id:chat}, message:{message_id:1, chat:{type:'private', id:chat}},
});

try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key, email text, created_at timestamptz not null default now(), raw_app_meta_data jsonb default '{}');`);
  for (const migration of ['202611130001_portal', '202611140001_student_review', '202611140002_repair_student_review',
    '202611140003_teacher_review', '202611180001_bot_services', '202611180004_account_management',
    '202611280004_andaz_courses', '202612050001_purge_rejected_account_requests']) {
    await db.exec(await readFile(new URL('../supabase/migrations/' + migration + '.sql', import.meta.url), 'utf8'));
  }
  for (const [index, profileId] of ids.entries()) {
    const role = index === 1 ? 'teacher' : 'student';
    const applicant = { username:'person' + index, first_name:'نام', last_name:'آزمایشی', phone:'09123456789',
      student_number:'40400000' + index, birth_date:'2000-01-01', course_name:'پژوهش عملیاتی',
      telegram_id: index === 3 ? '8592192595' : '55' + index };
    await sql('insert into auth.users(id,raw_app_meta_data) values ($1,$2::jsonb)',
      [profileId, JSON.stringify({ ['portal_' + role + '_request']:applicant })]);
  }
  await sql("insert into public.portal_andaz_passed_courses(profile_id,slot,course_id,credits) values ($1,'3','3',3)", [ids[0]]);
  await sql("insert into public.portal_tickets(token_hash,telegram_id,profile_id) values ('fixture','550',$1)", [ids[0]]);
  await db.exec("insert into public.portal_week_subscriptions(chat_id) values ('550'),('552')");
  for (const role of ['anon', 'authenticated']) {
    assert.deepEqual(await sql("select has_function_privilege($1, 'public.portal_reject_account_request(uuid,text)', 'execute') as allowed", [role]), [{allowed:false}]);
  }
  await db.exec('set role service_role');
  assert.deepEqual(await sql('select * from public.portal_reject_account_request($1,$2)', [ids[3], '8592192595']), []);
  await db.exec('reset role');
  await decide('reject', ids[0], 102);
  assert.equal((await sql('select id from auth.users')).length, 4);
  await decide('approve', ids[2]);
  await decide('reject', ids[2]);
  await decide('reject', ids[3], 8592192595);
  await Promise.all([decide('reject', ids[0], 8592192595), decide('reject', ids[0])]);
  await decide('reject', ids[1]);
  assert.deepEqual(await sql('select id from auth.users order by id'), [{id:ids[2]}, {id:ids[3]}]);
  assert.deepEqual(await sql('select id from public.portal_profiles order by id'), [{id:ids[2]}, {id:ids[3]}]);
  assert.deepEqual(await sql('select * from public.portal_andaz_passed_courses'), []);
  assert.deepEqual(await sql('select * from public.portal_tickets'), []);
  assert.deepEqual(await sql('select chat_id from public.portal_week_subscriptions'), [{chat_id:'552'}]);
  assert.equal(msgs.filter(msg => msg.method === 'sendMessage' && msg.chat_id === '550').length, 1);
  assert.equal(msgs.filter(msg => msg.method === 'sendMessage' && msg.chat_id === '551').length, 1);
  assert.ok(msgs.some(msg => msg.method === 'editMessageText' && String(msg.text).includes('اطلاعات ثبت‌نام حذف شد')));
} finally {
  await db.close();
}
console.log('Verified real PostgreSQL deletion of both pending account roles, cascades, authorization, retries and unaffected accounts.');
