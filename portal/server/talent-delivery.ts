import {rpc} from './portal-store.js';
import {telegram, TelegramDeliveryError} from './telegram-delivery.js';
import {interestLevels, learningFocus} from '../talent/model.js';

type Job = {
  id: string; request_id: string; kind: 'offer'|'matched'|'relay'; body: string|null;
  chat: string; other_chat:string; title:string; level:string; focus:string; lease:string; attempts:number;
};

const botButton = (request: string, text: string) => ({text, callback_data:'tal:chat:'+request});

async function deliver(job: Job) {
  const finish = (p_result:string, p_delay=0) => rpc('portal_talent_finish',{p_id:job.id,p_lease:job.lease,p_result,p_delay});
  let text: string;
  let keyboard: {text:string; callback_data?:string; url?:string}[][];
  if (job.kind==='offer') {
    const level=interestLevels.find(item=>item.id===job.level)?.label ?? 'مشخص نشده';
    const focus=learningFocus.find(item=>item.id===job.focus)?.label ?? 'یادگیری و تمرین';
    text = `استعدادتو\n\nدرخواست یادگیری «${job.title}»\nنوع کمک: ${focus}\nسطح فعلی: ${level}\n\nاگر می‌خواهید کمک کنید، درخواست را بپذیرید.`;
    keyboard = [[{text:'قبول می‌کنم',callback_data:'tal:yes:'+job.id},{text:'رد درخواست',callback_data:'tal:no:'+job.id}]];
  } else if (job.kind==='relay') {
    text = `پیام استعدادتو دربارهٔ «${job.title}»\n\n${job.body}`;
    keyboard = [[botButton(job.request_id,'پاسخ از طریق ربات')]];
  } else {
    text = `درخواست یادگیری «${job.title}» پذیرفته شد. می‌توانید گفت‌وگو را شروع کنید.`;
    keyboard = [[botButton(job.request_id,'گفت‌وگو از طریق ربات')]];
    const peer = await telegram<{id:number; type:string; username?:string}>('getChat',{chat_id:job.other_chat}).catch(()=>null);
    if (peer?.type==='private' && String(peer.id)===job.other_chat && /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(peer.username ?? '')) {
      keyboard.unshift([{text:'شروع گفت‌وگو در تلگرام',url:'https://t.me/'+peer.username}]);
    }
  }
  try {
    await telegram('sendMessage',{chat_id:job.chat,text,reply_markup:{inline_keyboard:keyboard},
      protect_content:true,link_preview_options:{is_disabled:true}});
  } catch (failure) {
    if (failure instanceof TelegramDeliveryError && failure.rejected) {
      if (failure.status===403 || failure.status===400) return finish('unavailable');
      if ((failure.status===429 || failure.status>=500) && job.attempts<6) {
        return finish('pending',failure.retryAfter ?? 30*2**(job.attempts-1));
      }
      return finish('failed');
    }
    // Telegram has no idempotency key. A lost response cannot safely be retried.
    return finish('uncertain');
  }
  return finish('sent');
}

export async function deliverTalentNotices() {
  const jobs=await rpc<Job[]>('portal_talent_claim', {});
  const results=await Promise.allSettled(jobs.map(deliver));
  return {processed:results.filter(outcome=>outcome.status==='fulfilled').length};
}
