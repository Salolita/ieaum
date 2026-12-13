import { botPermissions } from '../admin-permissions.js';
import { botAdminNames, getGrant, listAdminGrants, saveAdminGrant } from './admin-grants.js';
import type { ReviewCallback } from './account-review.js';
import { ownerTelegram } from './presence.js';
import { limit, PortalError, studentNumber } from './portal-store.js';
import { telegram } from './telegram-delivery.js';

export const adminsLabel = 'مدیریت ادمین‌های ربات';
const buttons = Object.entries(botPermissions);
const revisionTag = (revision?:string) => revision?.slice(-10)??'-';
const prompt = 'آیدی عددی تلگرام ادمین را در پاسخ به این پیام وارد کنید.';
const send = (chat:string,text:string,reply_markup?:object) => telegram('sendMessage',{chat_id:chat,text,reply_markup,protect_content:true});
const button = (text:string,callback_data:string) => ({text,callback_data});

async function list(chat:string, page=0) {
  const {rows,more}=await listAdminGrants('bot',page);
  await send(chat,rows.length?'ادمین ربات را انتخاب کنید.':'ادمینی از این بخش تعریف نشده است.',{inline_keyboard:[
    ...rows.map(row=>[button(row.name ? row.name+' · '+row.subject : row.subject,'rights:open:'+row.subject)]),
    [...(page?[button('قبلی','rights:page:'+(page-1))]:[]),...(more?[button('بعدی','rights:page:'+(page+1))]:[])].filter(Boolean),
    [button('تعریف یا یافتن ادمین','rights:new')],
  ].filter(row=>row.length)});
}

async function render(chat:string, target:string, messageId?:number) {
  if (!/^[1-9][0-9]{0,15}$/.test(target)) throw new PortalError(422,'آیدی عددی تلگرام معتبر نیست.');
  const current=await getGrant('bot',target);
  const name=(await botAdminNames([target])).get(target);
  const fields={
    chat_id:chat,text:'دسترسی ادمین ربات '+(name ? name+' · ' : '')+target+'\nبا انتخاب هر گزینه، همان دسترسی ثبت یا لغو می‌شود.',
    reply_markup:{inline_keyboard:[
      ...buttons.map(([key,label],index)=>[button((current?.permissions.includes(key)?'✓ ':'○ ')+label,'rights:set:'+target+':'+index+':'+(current?.permissions.includes(key)?'0':'1')+':'+revisionTag(current?.revision))]),
      ...(current?[[button('لغو همهٔ دسترسی‌ها','rights:revoke:'+target+':'+revisionTag(current.revision))]]:[]),
      [button('بازگشت به فهرست','rights:page:0')],
    ]},
  };
  if (messageId) await telegram('editMessageText',{...fields,message_id:messageId}).catch(()=>{});
  else await telegram('sendMessage',{...fields,protect_content:true});
}

export async function adminBotMessage(chat:string, text:string, replied?:string) {
  if (chat!==ownerTelegram || (text!==adminsLabel && !/^\/admins(?:\s|$)/.test(text) && replied!==prompt)) return false;
  try {
    await limit('delegation:bot:'+chat,80);
    const target=studentNumber(replied===prompt?text:text.replace(/^\/admins\s*/,''));
    if (text===adminsLabel || !target) await list(chat);
    else await render(chat,target);
  } catch (error) {
    await send(chat,error instanceof PortalError && error.status<500 ? error.message : 'مدیریت ادمین در دسترس نیست.');
  }
  return true;
}

export async function adminBotCallback(callback:ReviewCallback) {
  const chat=callback.message?.chat;
  if (chat?.type!=='private'||chat.id!==callback.from?.id||String(chat.id)!==ownerTelegram||typeof callback.id!=='string') return;
  const recipient=String(chat.id);
  const answer=(text='')=>telegram('answerCallbackQuery',{callback_query_id:callback.id,text}).catch(()=>{});
  const [,action,target,entry,enabled,tag] = (callback.data??'').split(':');
  try {
    await limit('delegation:bot:'+recipient,80);
    if (action==='new') {await answer();await send(recipient,prompt,{force_reply:true});return;}
    if (action==='page' && /^\d{1,3}$/.test(target)) {await answer();await list(recipient,Number(target));return;}
    if (!/^[1-9][0-9]{0,15}$/.test(target??'')) return answer('شناسهٔ معتبر وارد کنید.');
    if (action==='open') {await answer();await render(recipient,target);return;}
    if (action==='revoke') {
      await answer();
      await send(recipient,'تمام دسترسی‌های این ادمین لغو شوند؟',{inline_keyboard:[[button('لغو همهٔ دسترسی‌ها','rights:confirm:'+target+':'+entry),button('انصراف','rights:open:'+target)]]});
      return;
    }
    const current=await getGrant('bot',target);
    if ((action==='set'?tag:entry)!==revisionTag(current?.revision)) {
      await answer('مجوزها تغییر کرده‌اند. صفحهٔ ادمین را دوباره باز کنید.');
      return;
    }
    const rights=new Set(current?.permissions??[]);
    const key=/^\d{1,2}$/.test(entry??'')?buttons[Number(entry)]?.[0]:undefined;
    if (action==='confirm') rights.clear();
    else if (action==='set'&&key&&['0','1'].includes(enabled)) {
      if (enabled==='1') rights.add(key); else rights.delete(key);
    } else return answer('درخواست معتبر نیست.');
    await saveAdminGrant('bot',target,[...rights],current?.revision??null);
    await answer('مجوزها ثبت شد.');
    if (action==='confirm') await list(recipient);
    else await render(recipient,target,callback.message?.message_id);
  } catch (error) {
    await answer(error instanceof PortalError && error.status<500 ? error.message : 'مدیریت ادمین در دسترس نیست.');
  }
}
