import { setting } from './portal-store.js';
import { botCancelButton, isBotCancel, isBotWorkflow, isNativeCancel, validBotMessageId } from './bot-cancel.js';

export class TelegramDeliveryError extends Error {
  constructor(readonly status: number, readonly retryAfter?: number, readonly rejected = false) { super('Telegram delivery failed'); }
}

export async function telegram<T = void>(method: string, body: object, timeoutMs = 5000): Promise<T> {
  if (method !== 'sendMessage' && method !== 'editMessageText') return telegramRequest<T>(method, body, timeoutMs);
  const message = body as {
    chat_id?: string | number;
    reply_markup?: { force_reply?: boolean; inline_keyboard?: { text?: string; callback_data?: string }[][] };
  };
  if (!/^[1-9][0-9]{0,15}$/.test(String(message.chat_id))) return telegramRequest<T>(method, body, timeoutMs);
  const markup = message.reply_markup;
  const keyboard = markup?.inline_keyboard;
  if (Array.isArray(keyboard) && keyboard.flat().some(button => isBotWorkflow(button.callback_data)) &&
    !keyboard.flat().some(button => button.callback_data && (isBotCancel(button.callback_data) || isNativeCancel(button.callback_data)))) {
    return telegramRequest<T>(method, { ...body, reply_markup: { ...markup, inline_keyboard: [...keyboard, [botCancelButton]] } }, timeoutMs);
  }
  const result = await telegramRequest<T>(method, body, timeoutMs);
  if (method === 'sendMessage' && markup?.force_reply) {
    const id = (result as { message_id?: number } | null)?.message_id;
    if (validBotMessageId(id)) await telegramRequest('sendMessage', {
      chat_id: message.chat_id, text: 'اگر منصرف شدید، به منوی اصلی برگردید.',
      reply_markup: { inline_keyboard: [[{ ...botCancelButton, callback_data: 'bot:cancel:' + id }]] },
    }).catch(() => {});
  }
  return result;
}

async function telegramRequest<T = void>(method: string, body: object, timeoutMs = 5000): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch(`https://api.telegram.org/bot${setting('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', ...(multipart ? { body } : {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    signal: AbortSignal.timeout(timeoutMs),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new TelegramDeliveryError(result?.error_code ?? response.status, result?.parameters?.retry_after,
    result?.ok === false && Number.isInteger(result.error_code));
  return result.result as T;
}

export const panelButton = (text = 'ورود به پنل IEAUM') => ({
  inline_keyboard: [[{ text, url: 'https://ieaum.ir/panel/' }]],
});
