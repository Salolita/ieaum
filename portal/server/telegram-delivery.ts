import { setting } from './portal-store.js';

export class TelegramDeliveryError extends Error {
  constructor(readonly status: number, readonly retryAfter?: number, readonly rejected = false) { super('Telegram delivery failed'); }
}

export async function telegram<T = void>(method: string, body: object): Promise<T> {
  const multipart = body instanceof FormData;
  const response = await fetch(`https://api.telegram.org/bot${setting('TELEGRAM_BOT_TOKEN')}/${method}`, {
    method: 'POST', ...(multipart ? { body } : {
      headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    }),
    signal: AbortSignal.timeout(5000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new TelegramDeliveryError(result?.error_code ?? response.status, result?.parameters?.retry_after,
    result?.ok === false && Number.isInteger(result.error_code));
  return result.result as T;
}

export const panelButton = (text = 'ورود به پنل IEAUM') => ({
  inline_keyboard: [[{ text, url: 'https://ieaum.ir/panel/' }]],
});
