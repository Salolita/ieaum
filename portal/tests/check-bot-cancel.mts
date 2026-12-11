import assert from 'node:assert/strict';
import { telegramWebhook } from '../server/portal-bot.ts';
import { telegram } from '../server/telegram-delivery.ts';

Object.assign(process.env, {
  SUPABASE_URL:'https://test.example', SUPABASE_SECRET_KEY:'fixture', TELEGRAM_BOT_TOKEN:'fixture',
  TELEGRAM_ADMIN_IDS:'100', TELEGRAM_WEBHOOK_SECRET:'fixture',
});
const chat = 100;
const messages = [];
const cancelled = new Map<string, number>();
let id = 100;
globalThis.fetch = async (target, options) => {
  const url = new URL(target);
  const body = JSON.parse(options.body ?? 'null');
  if (url.hostname === 'api.telegram.org') {
    messages.push({ method:url.pathname.split('/').pop(), ...body });
    return Response.json({ok:true,result:{message_id:++id}});
  }
  if (url.pathname.endsWith('/portal_rate_limit')) return Response.json(true);
  if (url.pathname.endsWith('/portal_record_bot_contact')) return Response.json(null);
  if (url.pathname.endsWith('/portal_bot_cancelled_prompts')) {
    const user = body?.chat_id ?? url.searchParams.get('chat_id').slice(3);
    if (options.method === 'POST' && !cancelled.has(user) || options.method === 'PATCH' && cancelled.get(user) < body.through_message) {
      cancelled.set(user,body.through_message);
    }
    if (options.method !== 'GET') return Response.json([]);
    return Response.json(cancelled.get(user) >= Number(url.searchParams.get('through_message').slice(4)) ? [{}] : []);
  }
  if (/\/(portal_required_channels|portal_admin_grants|portal_profiles)$/.test(url.pathname)) return Response.json([]);
  throw new Error(url.href);
};
const call = body => telegramWebhook(new Request('https://test.example/api/portal?telegram=1',{
  method:'POST',headers:{'Content-Type':'application/json','x-telegram-bot-api-secret-token':'fixture'},body:JSON.stringify(body),
}));
const callback = (data, message_id, from = chat) => call({callback_query:{
  id:'fixture',data,from:{id:from},message:{message_id,chat:{id:chat,type:'private'}},
}});
const message = (text, replyId) => call({message:{
  message_id:++id,text,from:{id:chat},chat:{id:chat,type:'private'},
  reply_to_message:{message_id:replyId,from:{is_bot:true},text:'پرسش مرحله‌ای'},
}});
await telegram('sendMessage',{chat_id:String(chat),text:'پرسش مرحله‌ای',reply_markup:{force_reply:true}});
assert.equal(messages[0].reply_markup.force_reply,true);
assert.equal(messages[1].reply_markup.inline_keyboard[0][0].callback_data,'bot:cancel:101');
await callback('bot:cancel:101',102,101);
assert.equal(cancelled.size,0);
await callback('bot:cancel:101',102);
assert.equal(cancelled.get(String(chat)),101);
assert.ok(messages.at(-1).reply_markup.keyboard);
await message('پاسخ به مرحلهٔ قبلی',101);
assert.match(messages.at(-1).text,/لغو شده/);
await telegram('sendMessage',{chat_id:String(chat),text:'عملیات آزمون',reply_markup:{inline_keyboard:[[{text:'ویرایش',callback_data:'erae:title:fixture'}]]}});
assert.equal(messages.at(-1).reply_markup.inline_keyboard[1][0].callback_data,'bot:cancel');
const workflowId = id;
await callback('bot:cancel',workflowId);
assert.equal(cancelled.get(String(chat)),workflowId);
await callback('erae:title:fixture',workflowId);
assert.match(messages.at(-1).text,/لغو شده/);
console.log('Verified inline and force-reply cancellation, identity isolation, stale actions and return to the Telegram main menu.');
