import { query, supabase, write } from './portal-store.js';

const table = 'portal_bot_cancelled_prompts';
const privateChat = /^[1-9][0-9]{0,15}$/;
const workflow = /^(?:acct:(?!status$|reset$)|accounts:|andaz:(?!start$)|erae:|jeton:|rights:|membership:(?!check$)|birthday:|week:|notes:(?:link|message|title)$|tal:(?!list(?::|$)))/;
export const botCancelButton = { text: 'لغو و بازگشت به منوی اصلی', callback_data: 'bot:cancel' };
export const isBotWorkflow = (data: unknown): data is string => typeof data === 'string' && workflow.test(data);
export const isNativeCancel = (data: string) => /^(?:announce-(?:cancel|stop):|acct:(?:no|close):)/.test(data);
export const isBotCancel = (data: string) => /^bot:cancel(?::[1-9][0-9]{0,9})?$/.test(data) || /^(?:andaz|jeton):cancel$/.test(data);

export function validBotMessageId(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value > 0 && value <= 2147483647;
}

export async function cancelledBotPrompt(chat: string, message: unknown) {
  if (!privateChat.test(chat) || !validBotMessageId(message)) return false;
  const rows = await query<{ through_message: number }[]>(table, {
    chat_id: 'eq.' + chat, through_message: 'gte.' + message, select: 'through_message', limit: '1',
  });
  return rows.length > 0;
}

export async function cancelBotPrompt(chat: string, message: unknown) {
  if (!privateChat.test(chat) || !validBotMessageId(message)) return;
  await supabase('/rest/v1/' + table + '?on_conflict=chat_id', 'POST', { chat_id: chat, through_message: message },
    false, undefined, 'resolution=ignore-duplicates');
  await write(table, 'PATCH', { through_message: message }, { chat_id: 'eq.' + chat, through_message: 'lt.' + message });
}

export function clearBotAccountList(chat: string) {
  return write('portal_admin_user_lists', 'DELETE', undefined, { chat_id: 'eq.' + chat });
}
