import { andazTitle } from '../andaz-courses.js';
import { liveCodeLabel } from '../live-code.js';
import { notesLabel } from '../notes.js';
import { talentTitle } from '../talent/catalog.js';
import { uniLudoLabel } from '../uniludo/service.js';
import type { ReviewCallback } from './account-review.js';
import { limit, query, rpc, supabase } from './portal-store.js';
import { telegram } from './telegram-delivery.js';

export const serviceAccessLabel = 'اعلان ورود به سرویس‌ها';
const table = 'portal_service_access_preferences';
const serviceNames = {
  solver:'نامرالب', presentation:'ارائه‌طوری', panel:'پنل IEAUM', quizzes:'آزمون‌ها',
  andaz:andazTitle, talent:talentTitle, livecode:liveCodeLabel, notes:notesLabel, menchak:uniLudoLabel, brandhub:'برند‌هاب',
};
export type ServiceTarget = keyof typeof serviceNames;
export const serviceTarget = (value: string): value is ServiceTarget => Object.hasOwn(serviceNames,value);
export const usageServices = Object.entries(serviceNames).filter(([key]) => key !== 'panel' && key !== 'brandhub');

async function isEnabled(chat: string) {
  const [preference] = await query<{enabled:boolean}[]>(table,{chat_id:'eq.'+chat,select:'enabled',limit:'1'});
  return preference?.enabled ?? true;
}

export function recordServiceTime(profileId: string, target: ServiceTarget, source: 'web' | 'bot' | 'miniapp', baseline = false) {
  if (target === 'panel' || target === 'brandhub') return Promise.resolve();
  return rpc('portal_service_time_pulse', {
    p_profile: profileId, p_service: target, p_source: source, p_baseline: baseline,
  }, 600).catch(() => undefined);
}

export async function notifyServiceAccess(profileId: string, chat: string | null | undefined, target: ServiceTarget) {
  const record = target === 'panel' || target === 'brandhub' ? Promise.resolve()
    : rpc('portal_record_service_usage',{p_profile:profileId,p_service:target}).catch(() => {});
  await Promise.all([record,deliverServiceNotice(profileId,chat,target)]);
}

async function deliverServiceNotice(profileId: string, chat: string | null | undefined, target: ServiceTarget) {
  if (!chat) return;
  try {
    if (!await isEnabled(chat)) return;
    await limit(`service:opened:${profileId}:${target}`,1);
    await telegram('sendMessage',{chat_id:chat,text:target==='brandhub'?'وارد «برندهاب» شدید.':`وارد سرویس «${serviceNames[target]}» شدید.`});
  } catch {
    // Delivery errors must never block an authenticated service entry.
  }
}

function noticeMenu(enabled: boolean) {
  return {
    text: enabled ? 'اعلان ورود به سرویس‌ها فعال است.' : 'اعلان ورود به سرویس‌ها غیرفعال است.',
    reply_markup:{inline_keyboard:[[{text:enabled ? 'غیرفعال کردن' : 'فعال کردن',callback_data:enabled ? 'service-notice:off' : 'service-notice:on'}]]},
  };
}

export async function showServiceAccessMenu(chat: string) {
  try { await telegram('sendMessage',{chat_id:chat,...noticeMenu(await isEnabled(chat))}); }
  catch { await telegram('sendMessage',{chat_id:chat,text:'تنظیم اعلان ورود فعلاً در دسترس نیست. دوباره تلاش کنید.'}).catch(() => {}); }
}

export async function setServiceAccessPreference(callback: ReviewCallback) {
  const message = callback.message;
  const id = message?.chat?.id;
  if (message?.chat?.type !== 'private' || typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0
    || id !== callback.from?.id || typeof callback.id !== 'string') return;
  if (callback.data !== 'service-notice:on' && callback.data !== 'service-notice:off') return;
  const chat = String(id);
  const enabled = callback.data === 'service-notice:on';
  const answer = (text: string) => telegram('answerCallbackQuery',{callback_query_id:callback.id,text}).catch(() => {});
  try {
    await limit('service-notice:settings:'+chat,12);
    await supabase(`/rest/v1/${table}?on_conflict=chat_id`,'POST',{chat_id:chat,enabled},false,undefined,'resolution=merge-duplicates');
  } catch {
    await answer('تنظیم ذخیره نشد. دوباره تلاش کنید.');
    return;
  }
  await answer('تنظیم اعلان ذخیره شد.');
  const fields = {chat_id:chat,...noticeMenu(enabled)};
  if (message.message_id) await telegram('editMessageText',{...fields,message_id:message.message_id}).catch(() => {});
  else await telegram('sendMessage',fields);
}
