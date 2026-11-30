import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import portal from '../api/portal.ts';
import site from '../api/erae-session.ts';
import { homeServices, readHomeServices } from '../home-fields.ts';
import { uniLudoLabel } from '../uniludo/service.ts';

const siteOrigin = 'https://ieaum.ir';
const apiOrigin = 'https://numeralab.ieaum.ir';
const chat = '123456789';
const profile = {id:'00000000-0000-4000-8000-000000000001',role:'student',active:true,telegram_id:chat};
const cookie = '__Host-ieaum=' + 'a'.repeat(32);
const preferences = new Map();
const messages = [];
const buckets = new Set();
let notesLink = 'https://t.me/NotesSample';
let brokenDelivery = false;
Object.assign(process.env,{PORTAL_ENABLED:'true',PORTAL_ORIGIN:apiOrigin,SUPABASE_URL:'https://db.example.test',
  SUPABASE_SECRET_KEY:'fixture-only',TELEGRAM_BOT_TOKEN:'fixture-only',TELEGRAM_ADMIN_IDS:'100',TELEGRAM_WEBHOOK_SECRET:'verify-fixture'});

globalThis.fetch = async (resource, options) => {
  const url = new URL(resource);
  const name = url.pathname.split('/').at(-1);
  const body = options?.body ? JSON.parse(options.body) : undefined;
  if (url.hostname === 'api.telegram.org') {
    messages.push({method:name,...body});
    return Response.json({ok:!brokenDelivery,result:true});
  }
  if (name === 'portal_sessions') return Response.json([{profile_id:profile.id}]);
  if (name === 'portal_profiles') return Response.json([profile]);
  if (name === 'portal_required_channels' || name === 'portal_bot_contacts') return Response.json([]);
  if (name === 'portal_bot_preferences') return Response.json([{notes_group_url:notesLink}]);
  if (name === 'portal_service_access_preferences') {
    if (options.method === 'POST') preferences.set(body.chat_id,body.enabled);
    const key = url.searchParams.get('chat_id')?.slice(3);
    return Response.json(preferences.has(key) ? [{enabled:preferences.get(key)}] : []);
  }
  if (name === 'portal_rate_limit') {
    if (body.p_limit !== 1) return Response.json(true);
    const used = buckets.has(body.p_bucket);
    buckets.add(body.p_bucket);
    return Response.json(!used);
  }
  throw new Error('Unexpected route '+name);
};

function post(url, origin, body, headers = {}) {
  return new Request(url,{method:'POST',headers:{origin,'content-type':'application/json',...headers},body:JSON.stringify(body)});
}
const open = (target, authenticated=true) => site.fetch(post(siteOrigin+'/api/account',siteOrigin,{action:'service:opened',target},
  {cookie: authenticated ? cookie : ''}));
const hook = update => portal.fetch(post(apiOrigin+'/api/portal?telegram=1',apiOrigin,update,{'x-telegram-bot-api-secret-token':'verify-fixture'}));
const control = (enabled, from=Number(chat)) => hook({callback_query:{
  id:'setting',data:enabled ? 'service-notice:on' : 'service-notice:off',from:{id:from},message:{chat:{type:'private',id:Number(chat)},message_id:42},
}});
const count = () => messages.filter(item=>item.method==='sendMessage' && item.text.startsWith('وارد سرویس')).length;

assert.equal((await open('fake')).status,400);
assert.equal((await open('andaz',false)).status,401);
assert.equal(count(),0);
assert.equal((await hook({message:{chat:{type:'private',id:Number(chat)},from:{id:Number(chat)},text:'اعلان‌ها'}})).status,200);
assert.ok(messages.at(-1).reply_markup.keyboard.flat().some(item=>item.text==='اعلان ورود به سرویس‌ها'));
await control(false,4455);
assert.equal(preferences.size,0);
await control(false);
assert.equal(preferences.get(chat),false);
assert.equal((await open('andaz')).status,200);
assert.equal(count(),0);
await control(true);
assert.equal(preferences.get(chat),true);
for (const target of ['andaz','talent','notes','livecode','solver','panel','presentation','quizzes']) {
  assert.equal((await open(target)).status,200);
}
assert.equal(count(),8);
assert.equal((await open('andaz')).status,200);
assert.equal(count(),8);
brokenDelivery = true;
assert.equal((await open('menchak')).status,200);

const notes = (session) => site.fetch(new Request(siteOrigin+'/api/account?notes=1',{headers:{cookie:session}}));
assert.equal((await notes('')).status,401);
assert.deepEqual(await (await notes(cookie)).json(),{url:notesLink});
notesLink = 'https://example.org/not-telegram';
assert.deepEqual(await (await notes(cookie)).json(),{url:null});
const cards = homeServices({});
assert.deepEqual(cards.filter(card=>card.detail==='دمو').map(card=>card.href),['/andaz/','/talent/']);
assert.equal(cards.find(card=>card.title==='جزوه‌خونه')?.href,'/notes/');
const game = cards.find(card=>card.title===uniLudoLabel);
assert.equal(game?.href,'');
assert.deepEqual(readHomeServices([{...game}]),[game]);
assert.equal(readHomeServices([{...game,action:'لینک ناقص'}]),null);
assert.equal(homeServices({services:[{...game,action:'ورود',href:'/uni-ludo/'}]}).find(card=>card.title===uniLudoLabel)?.href,'');

const db = new PGlite();
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create table public.portal_profiles (id uuid primary key);
    insert into public.portal_profiles values ('${profile.id}');`);
  const migration = name => readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
  await db.exec(await migration('202611280004_andaz_courses.sql'));
  await db.exec(`insert into public.portal_andaz_passed_courses values ('${profile.id}','24-2','24-2',2);`);
  await db.exec(await migration('202611300001_service_access_notices.sql'));
  await db.exec(`insert into public.portal_andaz_passed_courses values ('${profile.id}','24-4','24-4',2);`);
  const {rows} = await db.query("select course_id from public.portal_andaz_passed_courses order by course_id");
  assert.deepEqual(rows.map(row=>row.course_id),['24-2','24-4']);
  await db.exec('set role anon');
  await assert.rejects(db.query('select * from public.portal_service_access_preferences'), /permission denied/);
} finally { await db.close(); }
console.log('Verified service alerts, owner-only notice settings, Notes access, homepage cards and the migration in local PostgreSQL.');
