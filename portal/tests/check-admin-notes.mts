import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { PGlite } from '@electric-sql/pglite';
import { adminBotMessage } from '../server/admin-bot.ts';
import { listAdminGrants } from '../server/admin-grants.ts';
import { ownerTelegram } from '../server/presence.ts';

const database = new PGlite();
try {
  await database.exec(`create table public.portal_bot_preferences (id int primary key, notes_group_url text);
    insert into public.portal_bot_preferences values (1,'https://t.me/Previous');`);
  const migration = await readFile(new URL('../supabase/migrations/202612130001_notes_menu.sql',import.meta.url),'utf8');
  await database.exec(migration);
  await database.exec(migration);
  await database.exec("update public.portal_bot_preferences set notes_link_title='ورود به ربات', notes_message='پیام' where id=1");
  await assert.rejects(database.exec("update public.portal_bot_preferences set notes_link_title=repeat('a',65)"));
  assert.deepEqual((await database.query('select * from public.portal_bot_preferences')).rows,
    [{id:1,notes_group_url:'https://t.me/Previous',notes_message:'پیام',notes_link_title:'ورود به ربات'}]);
} finally { await database.close(); }

Object.assign(process.env,{SUPABASE_URL:'https://db.example.test',SUPABASE_SECRET_KEY:'fixture',TELEGRAM_BOT_TOKEN:'test'});
const sent = [];
globalThis.fetch = async (target,init) => {
  const name = new URL(String(target)).pathname.split('/').pop();
  const body = JSON.parse(String(init?.body??'null'));
  if (name==='portal_rate_limit') return Response.json(true);
  if (name==='portal_admin_grants') return Response.json(['111','222','333'].map(subject=>({channel:'bot',subject,permissions:['notes']})));
  if (name==='portal_profiles') return Response.json([{telegram_id:'111',first_name:'نام',last_name:'ثبت‌شده'}]);
  if (name==='getChat' && body.chat_id==='222') return Response.json({ok:true,result:{id:222,type:'private',first_name:'نام',last_name:'تلگرام'}});
  if (name==='getChat') return Response.json({ok:false},{status:403});
  if (name==='sendMessage') {sent.push(body);return Response.json({ok:true,result:{}});}
  throw Error('Unexpected request');
};
const result = await listAdminGrants('bot');
assert.deepEqual(result.rows.map(row=>row.name),['نام ثبت‌شده','نام تلگرام',undefined]);
assert.equal(await adminBotMessage('888','/admins'),false);
assert.equal(await adminBotMessage(ownerTelegram,'/admins'),true);
const buttons=sent[0].reply_markup.inline_keyboard.slice(0,3).map(row=>row[0].text);
assert.deepEqual(buttons,['نام ثبت‌شده · 111','نام تلگرام · 222','333']);
console.log('Verified local notes settings upgrade, admin names and Telegram fallback.');
