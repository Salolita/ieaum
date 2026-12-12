import { botAllowed } from './admin-grants.js';
import { accountForChat } from './account-actions.js';
import { studentGroups } from './portal-quizzes.js';
import { ownerTelegram } from './presence.js';
import { admins, type ReviewCallback } from './account-review.js';
import { randomUUID } from 'node:crypto';
import { recordBotContact } from './bot-contacts.js';
import { compatibleUsernamePattern } from '../client/utils/account-fields.js';
import { PortalError, query, rpc, supabase, uuidPattern, write } from './portal-store.js';
import { telegram, TelegramDeliveryError } from './telegram-delivery.js';

export const announcementLabel = 'اطلاع‌رسانی';
export const announcementStatusLabel = 'وضعیت اطلاع‌رسانی';

function statusButtons(id: string) {
  return { inline_keyboard: [[{ text: 'تازه‌سازی وضعیت', callback_data: `announce-status:${id}` }]] };
}

type AnnouncementStatus = { id: string; state: 'sending' | 'sent'; delivered: number | null; failed: number | null; remaining: number };

async function loadStatus(chat: string, id?: string) {
  const [status] = await rpc<AnnouncementStatus[]>('portal_announcement_status', { p_admin: chat, p_id: id ?? null });
  if (!status) return null;
  const settled = status.state === 'sent';
  const delivered = status.delivered?.toLocaleString('fa-IR');
  const failed = status.failed?.toLocaleString('fa-IR');
  const text = [
    settled ? 'اطلاع‌رسانی پایان یافت.' : 'اطلاع‌رسانی در صف ارسال است.',
    delivered === undefined || failed === undefined ? 'جزئیات این ارسال در دسترس نیست.' :
      `ارسال موفق: ${delivered}\nارسال ناموفق: ${failed}`,
    ...(settled ? [] : [`در انتظار: ${status.remaining.toLocaleString('fa-IR')}`]),
  ].join('\n\n');
  return { text, reply_markup: statusButtons(status.id) };
}

export async function showAnnouncementStatus(chat: string) {
  if (!await botAllowed(chat,'delivery',admins().includes(chat))) return;
  const status = await loadStatus(chat) ?? (!admins().includes(chat) ? await loadStatus(ownerTelegram) : null);
  if (status) await send(chat, status.text, status.reply_markup);
  else await send(chat, 'هنوز اطلاع‌رسانی ثبت‌شده‌ای برای شما وجود ندارد.');
}
export const announcementPrompt = 'متن اطلاع‌رسانی را در پاسخ به همین پیام بفرستید تا پیش‌نمایش را ببینید.';
const link_preview_options = { is_disabled: true };
const send = (chat_id: string, text: string, reply_markup?: object) =>
  telegram('sendMessage', { chat_id, text, reply_markup, link_preview_options });

interface Draft {
  id: string;
  body: string;
}

const audienceLabel = { all: 'همهٔ کاربران ربات', accounts: 'دارندگان حساب فعال متصل' };
type Audience = keyof typeof audienceLabel;
const selectedActions = ['announce-people','announce-groups','announce-group','announce-picked'];
const shortId = (id:string) => Buffer.from(id.replaceAll('-',''),'hex').toString('base64url');
function expandId(id:string) {
  const hex = Buffer.from(id,'base64url').toString('hex');
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
}
const abortSelection = (id:string) => [{text:'لغو',callback_data:'announce-cancel:'+id}];
const sendPreview = (chat: string, draft: Draft) => send(chat, `پیش‌نمایش اطلاع‌رسانی\n\n${draft.body}\n\nگیرندگان را انتخاب کنید.`, {
  inline_keyboard: [[{ text: audienceLabel.all, callback_data: `announce-all:${draft.id}` }],
    [{ text: audienceLabel.accounts, callback_data: `announce-accounts:${draft.id}` }],
    [{ text:'افراد مشخص', callback_data:'announce-people:'+draft.id },
      { text:'گروه‌های ذخیره‌شده', callback_data:'announce-groups:'+draft.id }],
    abortSelection(draft.id)],
});

function editAnnouncement(chat: string, messageId: number | undefined, text: string, reply_markup = { inline_keyboard: [] as { text: string; callback_data: string }[][] }) {
  if (!messageId) return send(chat, text, reply_markup);
  return telegram('editMessageText', { chat_id: chat, message_id: messageId, text, reply_markup, link_preview_options })
    .catch(() => send(chat, text, reply_markup));
}

async function saveComposer(chat:string, announcementId:string|null, replace = true) {
  const id = randomUUID();
  await supabase('/rest/v1/portal_announcement_composers?on_conflict=admin_telegram_id', 'POST', {
    admin_telegram_id:chat, id, announcement_id:announcementId, expires_at:new Date(Date.now()+900_000).toISOString(),
  }, false, undefined, replace?'resolution=merge-duplicates':'resolution=ignore-duplicates');
  return id;
}

export async function openAnnouncement(chat: string) {
  const id = await saveComposer(chat,null);
  await send(chat, 'متن اطلاع‌رسانی را در چت بفرستید تا پیش‌نمایش را ببینید.', {
    inline_keyboard:[[{text:'لغو',callback_data:`announce-stop:${id}`}]],
  });
}

export async function announcementInput(chat: string, messageId: number | undefined, text: string, legacyReply?: number) {
  const cancel = text === '/cancel' || text === 'لغو';
  if (!cancel && (!text || text.startsWith('/') || !Number.isSafeInteger(messageId))) return false;
  const [pending] = await write<{ id:string;announcement_id?:string|null }[]>('portal_announcement_composers','DELETE',undefined,{
    admin_telegram_id:`eq.${chat}`, expires_at:`gt.${new Date().toISOString()}`, select:'id,announcement_id',
  });
  if (!pending && !legacyReply) return false;
  if (legacyReply) await telegram('deleteMessage', { chat_id:chat, message_id:legacyReply }).catch(() => {});
  if (cancel) await send(chat, 'اطلاع‌رسانی لغو شد.');
  else if (pending?.announcement_id) {
    const filter = draftFilter(chat,pending.announcement_id);
    const [draft] = await query<Draft[]>('portal_announcements',filter);
    if (!draft) await send(chat,'این پیش‌نمایش دیگر در دسترس نیست.');
    else {
      try {
        const audience = [...new Set(text.toLowerCase().split(/[\s,،]+/).filter(Boolean))];
        if (!audience.length || audience.length>100 || audience.some(name=>!compatibleUsernamePattern.test(name))) {
          throw new PortalError(422,'نام کاربری ۱ تا ۱۰۰ حساب را وارد کنید.');
        }
        await showSelectedPreview(chat,undefined,draft,filter,audience);
      } catch (error) {
        if (!(error instanceof PortalError) || error.status !== 422) throw error;
        const id = await saveComposer(chat,draft.id,false);
        await send(chat,error.message+'\nنام‌های کاربری را دوباره بفرستید.',{
          inline_keyboard:[[{text:'لغو انتخاب',callback_data:'announce-stop:'+id}]],
        });
      }
    }
  } else await previewAnnouncement(chat, messageId!, text);
  return true;
}

export async function previewAnnouncement(chat: string, sourceMessageId: number, body: string) {
  if (!body || body.length > 3800) {
    await send(chat, 'متنی تا ۳۸۰۰ نویسه وارد کنید.');
    await openAnnouncement(chat);
    return;
  }
  let draft: Draft;
  try {
    [draft] = await write<Draft[]>('portal_announcements', 'POST', {
      admin_telegram_id: chat, source_message_id: sourceMessageId, body,
    }, { select: 'id,body' });
  } catch (error) {
    // Telegram may retry an update. Keep its preview tied to the original draft.
    if (!(error instanceof PortalError) || error.status !== 409) throw error;
    [draft] = await query<Draft[]>('portal_announcements', {
      admin_telegram_id: `eq.${chat}`, source_message_id: `eq.${sourceMessageId}`, state: 'eq.draft',
      expires_at: `gt.${new Date().toISOString()}`, select: 'id,body',
    });
  }
  if (!draft) return;
  await sendPreview(chat, draft);
}

export async function decideAnnouncement(callback: ReviewCallback) {
  if (typeof callback.id !== 'string') return;
  const answer = (text: string) => telegram('answerCallbackQuery', { callback_query_id: callback.id, text }).catch(() => {});
  const [action, rawId, detail] = (typeof callback.data === 'string' ? callback.data : '').split(':');
  const id = action==='announce-group' && /^[\w-]{22}$/.test(rawId??'') ? expandId(rawId) : rawId;
  const chat = callback.message?.chat;
  if (chat?.type !== 'private' || chat.id !== callback.from?.id || !await botAllowed(String(chat.id),action==='announce-status'?'delivery':'broadcast',admins().includes(String(chat.id)))
    || !uuidPattern.test(id ?? '') || !['announce-send', 'announce-all', 'announce-accounts', 'announce-send-all', 'announce-send-accounts', 'announce-cancel', 'announce-stop', 'announce-status', ...selectedActions].includes(action)) {
    await answer('اجازهٔ انجام این کار را ندارید.');
    return;
  }

  const owner = String(chat.id);
  const messageId = callback.message?.message_id;
  const edit = (text: string) => editAnnouncement(owner, messageId, text);
  if (action === 'announce-status') {
    const status = await loadStatus(owner, id) ?? (!admins().includes(owner) ? await loadStatus(ownerTelegram,id) : null);
    if (!status) return answer('وضعیت این اطلاع‌رسانی در دسترس نیست.');
    // A repeat refresh with identical text is a no-op in Telegram.
    if (messageId) await telegram('editMessageText', { chat_id: owner, message_id: messageId, ...status, link_preview_options })
      .catch((error) => { if (!(error instanceof TelegramDeliveryError && error.status === 400)) throw error; });
    else await send(owner, status.text, status.reply_markup);
    return answer('وضعیت تازه شد.');
  }
  const filter = draftFilter(owner,id);

  const stale = 'این پیش‌نمایش قبلاً بررسی شده یا منقضی شده است.';
  if (action === 'announce-stop') {
    const [removed] = await write<unknown[]>('portal_announcement_composers', 'DELETE', undefined, { admin_telegram_id:`eq.${owner}`, id:`eq.${id}`, select:'id' });
    if (!removed) return answer(stale);
    await answer('لغو شد.');
    await edit('اطلاع‌رسانی لغو شد.');
    return;
  }
  if (action === 'announce-cancel') {
    const [draft] = await write<Draft[]>('portal_announcements', 'PATCH', { state: 'cancelled', selected_profile_ids:null, selection_key:null }, filter);
    if (!draft) return answer(stale);
    await answer('لغو شد.');
    await edit('اطلاع‌رسانی لغو شد.');
    return;
  }

  if (selectedActions.includes(action)) {
    const [draft] = await query<Draft[]>('portal_announcements',filter);
    if (!draft) return answer(stale);
    if (action==='announce-people') {
      const composer = await saveComposer(owner,id);
      await answer('نام‌های کاربری را بفرستید.');
      await send(owner,'نام کاربری حساب‌های فعال متصل به تلگرام را با فاصله یا ویرگول بفرستید. حداکثر ۱۰۰ حساب.',{
        inline_keyboard:[[{text:'لغو انتخاب',callback_data:'announce-stop:'+composer}]],
      });
      return;
    }
    if (action==='announce-picked') {
      if (!/^[a-f0-9]{8}$/.test(detail??'') || typeof messageId!=='number' || !Number.isSafeInteger(messageId) || messageId<=0) return answer(stale);
      const count = await rpc<number|null>('portal_enqueue_bot_selection',{p_id:id,p_admin:owner,p_message:messageId,p_key:detail});
      if (count===null) return answer(stale);
      if (!count) return answer('هیچ گیرندهٔ فعال و متصل به تلگرام پیدا نشد.');
      await answer('ارسال در صف قرار گرفت.');
      await editAnnouncement(owner,messageId,'اطلاع‌رسانی انتخابی در صف است.\nگیرندگان '+count.toLocaleString('fa-IR')+' نفر',statusButtons(id));
      return;
    }
    const identity = await accountForChat(owner);
    if (!identity?.active) return answer('برای انتخاب گروه، ابتدا حساب فعال سایت را به ربات وصل کنید.');
    if (action==='announce-groups') {
      const offset = Number(detail??0);
      if (!Number.isSafeInteger(offset) || offset<0 || offset>5000) return answer(stale);
      const groups = await query<{id:string;name:string}[]>('portal_quiz_student_groups',{
        owner_id:'eq.'+identity.id,select:'id,name',order:'name.asc,id.asc',offset:String(offset),limit:'9',
      });
      if (!groups.length) return answer('گروه ذخیره‌شده‌ای برای حساب شما وجود ندارد.');
      const rows = groups.slice(0,8).map(group=>[{text:group.name,callback_data:['announce-group',shortId(id),shortId(group.id)].join(':')}]);
      if (groups.length>8) rows.push([{text:'گروه‌های بیشتر',callback_data:'announce-groups:'+id+':'+(offset+8)}]);
      rows.push(abortSelection(id));
      await answer('گروه را انتخاب کنید.');
      await editAnnouncement(owner,messageId,'از میان گروه‌های حساب خود، گیرندگان پیام را انتخاب کنید.',{inline_keyboard:rows});
      return;
    }
    if (!/^[\w-]{22}$/.test(detail??'') || !uuidPattern.test(expandId(detail))) return answer(stale);
    try {
      const data = await studentGroups('quiz:group-members',{id:expandId(detail)},identity.id);
      if (!data.group || !('students' in data.group) || !data.group.students.length) return answer('این گروه دانشجوی فعالی ندارد.');
      await showSelectedPreview(owner,messageId,draft,filter,data.group.students.map(student=>student.username),data.group.name);
      await answer('گیرندگان را بررسی کنید.');
    } catch (error) {
      if (!(error instanceof PortalError) || ![404,422].includes(error.status)) throw error;
      await answer(error.status===404 ? 'گروه در حساب شما پیدا نشد.' : error.message);
    }
    return;
  }

  const audience: Audience = action.endsWith('-all') ? 'all' : 'accounts';
  if (action === 'announce-all' || action === 'announce-accounts') {
    const [draft] = await query<Draft[]>('portal_announcements', filter);
    if (!draft) return answer(stale);
    await answer('گیرندگان انتخاب شدند.');
    await editAnnouncement(owner, messageId, `گیرندگان: ${audienceLabel[audience]}\n\n${draft.body}`, {
      inline_keyboard: [[{ text: 'تأیید و ارسال', callback_data: `announce-send-${audience}:${id}` },
        { text: 'لغو', callback_data: `announce-cancel:${id}` }]],
    });
    return;
  }
  if (typeof messageId !== 'number' || !Number.isSafeInteger(messageId) || messageId <= 0) return answer('پیام تأیید معتبر نیست.');
  const count = await rpc<number | null>('portal_enqueue_announcement', { p_id: id, p_admin: owner, p_message: messageId, p_audience: audience });
  if (count === null) return answer(stale);
  await answer('ارسال در صف قرار گرفت.');
  await editAnnouncement(owner, messageId, `اطلاع‌رسانی برای «${audienceLabel[audience]}» در صف ارسال است.\n\nتعداد گیرندگان: ${count.toLocaleString('fa-IR')}`, statusButtons(id));
}

function draftFilter(chat:string,id:string) {
  return {id:'eq.'+id,admin_telegram_id:'eq.'+chat,state:'eq.draft',expires_at:'gt.'+new Date().toISOString(),select:'id,body'};
}

async function showSelectedPreview(chat:string,messageId:number|undefined,draft:Draft,filter:ReturnType<typeof draftFilter>,selected:string[],group?:string) {
  const recipients = await query<{id:string;username:string}[]>('portal_profiles',{
    username:'in.('+selected.map(name=>'"'+name+'"').join(',')+')',active:'eq.true',telegram_id:'not.is.null',
    select:'id,username', order:'username.asc',
  });
  if (!recipients.length) throw new PortalError(422,'هیچ حساب فعال متصل به تلگرام پیدا نشد.');
  const skipped = selected.length-recipients.length;
  if (!group && skipped) {
    const found = new Set(recipients.map(recipient=>recipient.username));
    const missing = selected.filter(name=>!found.has(name)).slice(0,5).join('، ');
    throw new PortalError(422,'این حساب‌ها فعال یا متصل به تلگرام نیستند. '+missing+(skipped>5?'، …':''));
  }
  const key = randomUUID().slice(0,8);
  const [saved] = await write<Draft[]>('portal_announcements','PATCH',{selected_profile_ids:recipients.map(recipient=>recipient.id),selection_key:key},filter);
  if (!saved) return send(chat,'این پیش‌نمایش دیگر در دسترس نیست.');
  const sample = recipients.slice(0,2).map(recipient=>recipient.username).join('، ') + (recipients.length>2 ? '، …' : '');
  const summary = 'گیرندگان '+recipients.length.toLocaleString('fa-IR')+' نفر'+(group?' از گروه '+group:'');
  const note = skipped ? '\n'+skipped.toLocaleString('fa-IR')+' حساب غیرمتصل کنار گذاشته شد.' : '';
  await editAnnouncement(chat,messageId,`${summary}\n${sample}${note}\n\n${draft.body}`,{
    inline_keyboard:[[{text:'تأیید و ارسال فقط به این افراد',callback_data:['announce-picked',draft.id,key].join(':')}],
      abortSelection(draft.id)],
  });
}

interface Delivery { announcement_id: string; chat_id: string; body: string; attempts: number }
interface Summary { announcement_id: string; admin_telegram_id: string; message_id: number; delivered: number; failed: number }

async function deliver({ announcement_id, chat_id, body, attempts }: Delivery) {
  let result: { state: 'sent' | 'failed' | 'pending'; available_at?: string } = { state: 'sent' };
  try {
    await send(chat_id, body);
  } catch (error) {
    result = { state: 'failed' };
    if (error instanceof TelegramDeliveryError && error.status === 403) await recordBotContact(chat_id, false).catch(() => {});
    if (error instanceof TelegramDeliveryError && error.status === 429 && attempts < 3) {
      const delay = Number.isFinite(error.retryAfter) ? Math.max(1, error.retryAfter!) + 1 : 60;
      result = { state: 'pending', available_at: new Date(Date.now() + delay * 1000).toISOString() };
    }
  }
  await write('portal_announcement_deliveries', 'PATCH', result, { announcement_id: `eq.${announcement_id}`, chat_id: `eq.${chat_id}`, state: 'eq.sending' });
}

export async function deliverQueuedAnnouncements() {
  const deadline = Date.now() + 18_000;
  while (Date.now() < deadline) {
    const batch = await rpc<Delivery[]>('portal_claim_announcement_deliveries', { p_count: 12 });
    if (!batch.length) break;
    await Promise.allSettled(batch.map(deliver));
    await new Promise((resolve) => setTimeout(resolve, 1050));
  }
  const summaries = await rpc<Summary[]>('portal_finish_announcements', {});
  await Promise.allSettled(summaries.map(async ({ announcement_id, admin_telegram_id, message_id, delivered, failed }) => {
    const summary = delivered + failed
      ? `اطلاع‌رسانی پایان یافت.\nارسال موفق: ${delivered.toLocaleString('fa-IR')}\nارسال ناموفق: ${failed.toLocaleString('fa-IR')}`
      : 'برای این گروه گیرنده‌ای پیدا نشد.';
    if (message_id) await editAnnouncement(admin_telegram_id, message_id, summary, statusButtons(announcement_id)).catch(() => {});
    await write('portal_announcement_deliveries', 'DELETE', undefined, { announcement_id: `eq.${announcement_id}` });
  }));
}
