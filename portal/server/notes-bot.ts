import { botAllowed } from './admin-grants.js';
import { type ReviewCallback } from './account-review.js';
import { ownerTelegram } from './presence.js';
import { limit, query, write } from './portal-store.js';
import { telegram } from './telegram-delivery.js';
import { notesLabel } from '../notes.js';
import { accountForChat } from './account-actions.js';
import { notifyServiceAccess } from './service-access-notices.js';

export { notesLabel };
const legacyNotesPrompt = 'لینک گروه جزوات را در پاسخ به همین پیام بفرستید. برای حذف لینک، یک خط تیره بفرستید.';
const notesPrompt = 'لینک گروه جزوه‌خونه را در پاسخ به همین پیام بفرستید. برای حذف لینک، یک خط تیره بفرستید.';

const linkPrompt = 'نشانی گروه یا ربات جزوه‌خونه را با https://t.me/ بفرستید. برای حذف لینک، یک خط تیره بفرستید.';
const messagePrompt = 'متن پیام جزوه‌خونه را تا ۲۰۰۰ نویسه بفرستید. برای بازگشت به متن پیش‌فرض یک خط تیره بفرستید.';
const titlePrompt = 'عنوان دکمهٔ لینک جزوه‌خونه را در یک خط تا ۶۴ نویسه بفرستید. برای بازگشت به عنوان پیش‌فرض یک خط تیره بفرستید.';

function groupUrl(value: string) {
  if (value.length > 240 || !/^https:\/\/t\.me\/(?:[a-zA-Z][a-zA-Z0-9_]{3,31}|\+[A-Za-z0-9_-]{6,}|joinchat\/[A-Za-z0-9_-]{6,})\/?$/.test(value)) return null;
  return value;
}

export async function readNotesLink() {
  const [settings] = await query<{ notes_group_url: string | null }[]>('portal_bot_preferences', {
    id: 'eq.1', select: 'notes_group_url', limit: '1',
  });
  return settings?.notes_group_url ? groupUrl(settings.notes_group_url) : null;
}

export async function notesMenu(chat: string) {
  type Preferences = {notes_group_url:string|null; notes_message?:string; notes_link_title?:string};
  const [settings] = await query<Preferences[]>('portal_bot_preferences', {
    id:'eq.1',select:'notes_group_url,notes_message,notes_link_title',limit:'1',
  }).catch(async () => [{notes_group_url:await readNotesLink()} as Preferences]);
  const url = settings?.notes_group_url ? groupUrl(settings.notes_group_url) : null;
  const rows = url ? [[{ text: settings?.notes_link_title || 'ورود به گروه جزوه‌خونه', url }]] : [];
  await telegram('sendMessage', {
    chat_id: chat,
    text: url ? settings?.notes_message || 'برای دسترسی به جزوه‌خونه، گروه تلگرام را باز کنید.' : 'لینک گروه جزوه‌خونه هنوز تنظیم نشده است.',
    reply_markup: { inline_keyboard: [...rows, ...(await botAllowed(chat,'notes',chat===ownerTelegram) ? [
      [{ text:'تنظیم لینک', callback_data:'notes:link' }],
      [{ text:'ویرایش متن پیام', callback_data:'notes:message' }],
      [{ text:'ویرایش عنوان لینک', callback_data:'notes:title' }],
    ] : [])] },
    link_preview_options: { is_disabled: true },
  });
  if (url) {
    const account = await accountForChat(chat).catch(() => null);
    if (account?.active) await notifyServiceAccess(account.id,chat,'notes');
  }
}

export async function openNotesSettings(callback: ReviewCallback) {
  const chat = callback.message?.chat;
  if (typeof callback.id !== 'string' || chat?.type !== 'private' || chat.id !== callback.from?.id || !await botAllowed(String(chat.id),'notes',String(chat.id)===ownerTelegram)) return;
  await telegram('answerCallbackQuery', { callback_query_id: callback.id });
  const prompt = callback.data==='notes:title' ? titlePrompt : callback.data==='notes:message' ? messagePrompt : linkPrompt;
  await telegram('sendMessage', { chat_id: chat.id, text: prompt, reply_markup: { force_reply: true },
    link_preview_options: { is_disabled: true } });
}

export async function saveNotesLink(chat: string, replyTo: string | undefined, value: string) {
  if (!replyTo || ![notesPrompt,legacyNotesPrompt,linkPrompt,titlePrompt,messagePrompt].includes(replyTo) || !await botAllowed(chat,'notes',chat===ownerTelegram)) return false;
  await limit('notes-link:' + chat, 15);
  if (replyTo===messagePrompt || replyTo===titlePrompt) {
    const isTitle = replyTo===titlePrompt;
    const text = value.trim();
    if (!text || text.length>(isTitle?64:2000) || (isTitle && /[\r\n]/.test(text))) {
      await telegram('sendMessage',{chat_id:chat,text:'متن خالی، طولانی یا چندخطی برای این گزینه معتبر نیست.'});
      await telegram('sendMessage',{chat_id:chat,text:replyTo,reply_markup:{force_reply:true}});
      return true;
    }
    const saved = await write<{id:number}[]>('portal_bot_preferences','PATCH',{
      [isTitle?'notes_link_title':'notes_message']:text==='-'?null:text,
    },{id:'eq.1',select:'id'}).catch(()=>[]);
    await telegram('sendMessage',{chat_id:chat,text:saved.length?'تنظیمات جزوه‌خونه ذخیره شد.':'ذخیرهٔ تنظیمات انجام نشد. دوباره تلاش کنید.'});
    if (saved.length) await notesMenu(chat);
    return true;
  }
  const url = groupUrl(value);
  if (!url && value !== '-') {
    await telegram('sendMessage', { chat_id: chat, text: 'نشانی لینک معتبر نیست. از یک لینک https://t.me استفاده کنید.' });
    await telegram('sendMessage', { chat_id: chat, text: linkPrompt, reply_markup: { force_reply: true } });
    return true;
  }
  await storeNotesLink(url);
  await notesMenu(chat);
  return true;
}

export function validNotesLink(value: string) { return groupUrl(value); }

export async function storeNotesLink(url: string | null) {
  return write<{ id: number }[]>('portal_bot_preferences', 'PATCH', { notes_group_url: url }, { id: 'eq.1', select: 'id' });
}
