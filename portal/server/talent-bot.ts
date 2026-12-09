import {issueLoginLink} from './portal-entry.js';
import {limit, rpc, uuidPattern, write} from './portal-store.js';
import {recordServiceTime} from './service-access-notices.js';
import {telegram} from './telegram-delivery.js';
import {talentPath} from '../talent/catalog.js';
import type {ReviewCallback} from './account-review.js';

const origin = 'https://ieaum.ir';
const relayPrompt = 'پیام استعدادتو را در پاسخ به همین پیام بنویسید.';
const send = (chat: string, text: string, reply_markup?: object) => telegram<{message_id:number}>('sendMessage',
  {chat_id:chat,text,reply_markup,protect_content:true,link_preview_options:{is_disabled:true}});

export async function openTalent(chat:string, account?: {id:string; active:boolean; role?:string}) {
  if (account?.active && account.role==='student') {
    const url=await issueLoginLink(account.id,chat,'talent');
    return send(chat,'ثبت استعداد و درخواست یادگیری در وب انجام می‌شود.', {inline_keyboard:[[{text:'ورود به استعدادتو',url}]]});
  }
  return send(chat,'برای استفاده از استعدادتو، با حساب دانشجویی فعال وارد شوید.', {
    inline_keyboard:[[{text:'باز کردن استعدادتو',url:origin+talentPath}],
      ...(!account ? [[{text:'اتصال حساب دانشجویی',web_app:{url:origin+'/account/?mode=link&to=talent'}}]] : [])],
  });
}

export async function openTalentChat(chat:string, id:string) {
  await limit('talent:chat:'+chat,12);
  const [peer]=await rpc<{sender:string}[]>('portal_talent_peer',{p_request:id,p_chat:chat});
  if (!peer) return false;
  const prompt=await send(chat,relayPrompt,{force_reply:true,selective:true});
  await write('portal_talent_prompts','POST',{chat_id:chat,message_id:prompt.message_id,request_id:id,sender_id:peer.sender});
  await recordServiceTime(peer.sender,'talent','bot');
  return true;
}

export async function talentCallback(callback:ReviewCallback) {
  const id=callback.message?.chat?.id;
  const callbackId=callback.id;
  if (callback.message?.chat?.type!=='private' || typeof id!=='number' || !Number.isSafeInteger(id) || id<=0
    || id!==callback.from?.id || typeof callbackId!=='string') return;
  const chat=String(id);
  const [,action,key,extra]=callback.data?.split(':') ?? [];
  const answer=(text:string)=>telegram('answerCallbackQuery',{callback_query_id:callbackId,text}).catch(()=>{});
  if (extra!==undefined || !key || !uuidPattern.test(key) || !['yes','no','chat'].includes(action)) {
    await answer('این دکمه معتبر نیست.');
    return;
  }
  try {
    if (action==='chat') {
      await answer(await openTalentChat(chat,key) ? 'در پاسخ به پیام ربات بنویسید.' : 'این گفت‌وگو در دسترس نیست.');
      return;
    }
    const result=await rpc<string>('portal_talent_decide',{p_offer:key,p_chat:chat,p_accept:action==='yes'});
    await answer(result==='accepted' ? 'درخواست پذیرفته شد.' : result==='rejected' ? 'پیشنهاد برای شما بسته شد.' : 'این پیشنهاد دیگر قابل پذیرش نیست.');
    if (callback.message?.message_id && result!=='closed') {
      await telegram('editMessageReplyMarkup',{chat_id:chat,message_id:callback.message.message_id,
        reply_markup:{inline_keyboard:[]}}).catch(()=>{});
    }
  } catch {
    await answer('انجام نشد. دوباره تلاش کنید.');
    if (action==='chat') await send(chat,'آماده‌کردن گفت‌وگو ممکن نشد. دوباره دکمه را بزنید.').catch(()=>{});
  }
}

export async function handleTalentReply(chat:string,text:string,prompt?: {message_id?:number;text?:string}) {
  if (prompt?.text!==relayPrompt || !Number.isSafeInteger(prompt.message_id)) return false;
  if ([...text].length>1500) {
    await send(chat,'پیام را در حداکثر ۱۵۰۰ نویسه و در پاسخ به همان پیام بفرستید.');
    return true;
  }
  const result=await rpc<string>('portal_talent_relay',{p_chat:chat,p_message:prompt.message_id,p_body:text});
  await send(chat,result==='closed' ? 'این پاسخ منقضی شده یا گفت‌وگو در دسترس نیست.' : 'پیام برای ارسال به طرف گفت‌وگو ثبت شد.');
  return true;
}
