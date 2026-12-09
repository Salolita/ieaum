import { botAllowed } from './admin-grants.js';
import { validJetonAmount, jetonAmountError, jetonGrantLabel, jetonOperations, type JetonOperation } from '../jetons.js';
import type { ReviewCallback } from './account-review.js';
import { accountForChat } from './account-actions.js';
import { jetonRecipients } from './control-center-data.js';
import { managementOwner } from './presence.js';
import { limit, PortalError, rpc, studentNumber, uuidPattern } from './portal-store.js';
import { telegram } from './telegram-delivery.js';

const searchPrompt = 'برای افزودن ژتون دستی، نام، نام کاربری یا شمارهٔ دانشجویی را در پاسخ به این پیام وارد کنید.';
const removeSearchPrompt = 'برای کاهش ژتون، نام، نام کاربری یا شمارهٔ دانشجویی را در پاسخ به این پیام وارد کنید.';
const quantityPrefix = 'تعداد ژتون را به صورت مضرب ۵ در پاسخ به این پیام وارد کنید.';
const removeQuantityPrefix = 'تعداد ژتونِ کاهشی را به صورت مضرب ۵ در پاسخ به این پیام وارد کنید.';
const numeric = new Intl.NumberFormat('fa-IR');

export async function grantJetons(chat: string, id: string, amount: unknown, source: 'site'|'telegram', requestId: string, operation:JetonOperation = 'add', authorizedSiteDelegate = false) {
  if (chat !== managementOwner().telegram && !(source==='site' && authorizedSiteDelegate) &&
      !(source==='telegram' && await botAllowed(chat,operation==='remove'?'jetonsRemove':'jetonsAdd'))) throw new PortalError(403,'دسترسی مدیر لازم است.');
  if (!validJetonAmount(amount)) throw new PortalError(422,jetonAmountError);
  await limit('manual-jetons:'+chat,40);
  const remove=operation==='remove';
  const result = await rpc<string>(remove?'portal_uniludo_debit_jetons':'portal_uniludo_grant_jetons',{
    p_profile:id,p_actor_chat:chat,p_source:source,p_request_id:requestId,p_amount:amount,
  });
  if (result === 'inactive') throw new PortalError(409,'حساب دیگر فعال نیست.');
  if (result === 'insufficient') throw new PortalError(422,'موجودی ژتون این حساب کمتر از مقدار واردشده است.');
  const expected=remove?'removed':'added';
  if (result !== expected && result !== 'already-'+expected) throw new PortalError(409,'این درخواست قبلاً با اطلاعات دیگری ثبت شده است.');
  return {amount,repeated:result==='already-'+expected};
}

function send(chat: string, text: string, markup?: object) {
  return telegram('sendMessage',{chat_id:chat,text,protect_content:true,reply_markup:markup});
}

export async function openJetonBotMenu(chat:string) {
  const owner=chat===managementOwner().telegram;
  const add=await botAllowed(chat,'jetonsAdd',owner);
  const remove=await botAllowed(chat,'jetonsRemove',owner);
  if (!add&&!remove) return;
  await send(chat,jetonGrantLabel,{inline_keyboard:[[
    ...(add?[{text:jetonOperations.add,callback_data:'jeton:search-add'}]:[]),
    ...(remove?[{text:jetonOperations.remove,callback_data:'jeton:search-rem'}]:[]),
  ]]});
}

export async function jetonBotReply(chat: string, text: string, prompt: string | undefined) {
  const searching=prompt===searchPrompt||prompt===removeSearchPrompt;
  const remove=prompt===removeSearchPrompt||Boolean(prompt?.startsWith(removeQuantityPrefix+'\n'));
  if (!searching && !remove && !prompt?.startsWith(quantityPrefix+'\n')) return false;
  const owner = chat===managementOwner().telegram;
  if (!await botAllowed(chat,remove?'jetonsRemove':'jetonsAdd',owner)) return false;
  if (owner && !(await accountForChat(chat))?.active) return true;
  if (text === '/cancel' || text === 'لغو') {
    await send(chat,'تغییر ژتون لغو شد.');
    return true;
  }
  try {
    if (searching) {
      const {rows,more} = await jetonRecipients(text);
      const retry={text:'جست‌وجوی دوباره',callback_data:remove?'jeton:search-rem':'jeton:search-add'};
      if (!rows.length) await send(chat,'حساب فعالی پیدا نشد. دوباره جست‌وجو کنید.',{inline_keyboard:[[retry]]});
      else await send(chat,more?'حساب مورد نظر را انتخاب کنید یا عبارت دقیق‌تری جست‌وجو کنید.':'حساب فعال مورد نظر را انتخاب کنید.',{
        inline_keyboard:[...rows.map(row=>[{text:`${row.name} · ${row.username}`,callback_data:(remove?'jeton:pick-rem:':'jeton:pick:')+row.id}]),
          [retry,{text:'لغو',callback_data:'jeton:cancel'}]],
      });
    } else {
      const id=prompt!.split('\n').at(-1)??'';
      if (!uuidPattern.test(id)) return true;
      const value=studentNumber(text);
      if (!/^\d{1,7}$/.test(value) || !validJetonAmount(Number(value))) {
        await send(chat,jetonAmountError+' دوباره به پیام درخواست تعداد پاسخ دهید.');
        return true;
      }
      const [row]=(await jetonRecipients('',id)).rows;
      if (!row) throw new PortalError(409,'حساب دیگر فعال نیست.');
      await send(chat,`${remove?'کاهش':'افزایش'} ${numeric.format(Number(value))} ژتون حساب ${row.name} (${row.username}) را تأیید می‌کنید؟`,{
        inline_keyboard:[[{text:'تأیید '+jetonOperations[remove?'remove':'add'],callback_data:`jeton:${remove?'rem':'add'}:${id}:${value}`},{text:'لغو',callback_data:'jeton:cancel'}]],
      });
    }
  } catch (error) {
    await send(chat,error instanceof PortalError && error.status<500 ? error.message : 'دریافت اطلاعات انجام نشد. دوباره تلاش کنید.');
  }
  return true;
}

export async function jetonBotCallback(callback: ReviewCallback) {
  const message=callback.message as (ReviewCallback['message'] & {date?:number});
  const chat=String(message?.chat?.id);
  if (!callback.id || message?.chat?.type!=='private' || message.chat.id!==callback.from?.id) return;
  const answer=(text?:string)=>telegram('answerCallbackQuery',{callback_query_id:callback.id,text}).catch(()=>{});
  try {
    const [,action,id,value]=(callback.data??'').split(':');
    const owner = chat===managementOwner().telegram;
    const add = await botAllowed(chat,'jetonsAdd',owner);
    const removeAllowed = await botAllowed(chat,'jetonsRemove',owner);
    if (!add && !removeAllowed) return answer('مجوز مدیریت ژتون را ندارید.');
    if (owner && !(await accountForChat(chat))?.active) return answer('حساب مدیر فعال نیست.');
    if (['search-add','pick','add'].includes(action) && !add ||
        ['search-rem','pick-rem','rem'].includes(action) && !removeAllowed) return answer('مجوز این عملیات را ندارید.');
    const messageId=message.message_id;
    if (action==='open') {
      await answer();
      await send(chat,jetonGrantLabel,{inline_keyboard:[[
        ...(add?[{text:jetonOperations.add,callback_data:'jeton:search-add'}]:[]),
        ...(removeAllowed?[{text:jetonOperations.remove,callback_data:'jeton:search-rem'}]:[]),
      ]]});
      return;
    }
    if (action==='search-add'||action==='search-rem') {
      await answer();
      await send(chat,action==='search-rem'?removeSearchPrompt:searchPrompt,{force_reply:true,input_field_placeholder:'نام یا شمارهٔ دانشجویی'});
      return;
    }
    if (!Number.isSafeInteger(messageId)) return;
    const finish=(text:string)=>telegram('editMessageText',{
      chat_id:chat,message_id:messageId,text,reply_markup:{inline_keyboard:[]},
    });
    if (action==='cancel') { await answer(); await finish(jetonGrantLabel+' لغو شد.'); return; }
    if (!uuidPattern.test(id??'')) return;
    if (action==='pick'||action==='pick-rem') {
      const [row]=(await jetonRecipients('',id)).rows;
      if (!row) throw new PortalError(409,'حساب دیگر فعال نیست.');
      await answer();
      await send(chat,`${action==='pick-rem'?removeQuantityPrefix:quantityPrefix}\n${row.name} · ${row.username}\n${id}`,{force_reply:true,input_field_placeholder:'مقدار ژتون'});
    } else if ((action==='add'||action==='rem') && /^\d{1,7}$/.test(value??'')) {
      if (!message.date || Date.now()/1000-message.date>900) {
        await answer('این تأیید منقضی شده است. دوباره ژتون را ثبت کنید.');
        return;
      }
      const remove=action==='rem';
      const result=await grantJetons(chat,id,Number(value),'telegram',`${chat}:${messageId}`,remove?'remove':'add');
      await answer('ژتون ثبت شد.');
      await finish(`${numeric.format(result.amount)} ژتون ${remove?'از حساب انتخاب‌شده کم شد':'به حساب انتخاب‌شده اضافه شد'}.`).catch(()=>{});
    }
  } catch (error) {
    await answer(error instanceof PortalError && error.status<500 ? error.message : 'عملیات کامل نشد. دوباره تلاش کنید.');
  }
}
