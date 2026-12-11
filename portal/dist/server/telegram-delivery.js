import { setting } from "./portal-store.js";
import { botCancelButton, isBotCancel, isBotWorkflow, isNativeCancel, validBotMessageId } from "./bot-cancel.js";
class TelegramDeliveryError extends Error {
  constructor(status, retryAfter, rejected = false) {
    super("Telegram delivery failed");
    this.status = status;
    this.retryAfter = retryAfter;
    this.rejected = rejected;
  }
}
async function telegram(method, body, timeoutMs = 5e3) {
  if (method !== "sendMessage" && method !== "editMessageText") return telegramRequest(method, body, timeoutMs);
  const message = body;
  if (!/^[1-9][0-9]{0,15}$/.test(String(message.chat_id))) return telegramRequest(method, body, timeoutMs);
  const markup = message.reply_markup;
  const keyboard = markup?.inline_keyboard;
  if (Array.isArray(keyboard) && keyboard.flat().some((button) => isBotWorkflow(button.callback_data)) && !keyboard.flat().some((button) => button.callback_data && (isBotCancel(button.callback_data) || isNativeCancel(button.callback_data)))) {
    return telegramRequest(method, { ...body, reply_markup: { ...markup, inline_keyboard: [...keyboard, [botCancelButton]] } }, timeoutMs);
  }
  const result = await telegramRequest(method, body, timeoutMs);
  if (method === "sendMessage" && markup?.force_reply) {
    const id = result?.message_id;
    if (validBotMessageId(id)) await telegramRequest("sendMessage", {
      chat_id: message.chat_id,
      text: "\u0627\u06AF\u0631 \u0645\u0646\u0635\u0631\u0641 \u0634\u062F\u06CC\u062F\u060C \u0628\u0647 \u0645\u0646\u0648\u06CC \u0627\u0635\u0644\u06CC \u0628\u0631\u06AF\u0631\u062F\u06CC\u062F.",
      reply_markup: { inline_keyboard: [[{ ...botCancelButton, callback_data: "bot:cancel:" + id }]] }
    }).catch(() => {
    });
  }
  return result;
}
async function telegramRequest(method, body, timeoutMs = 5e3) {
  const multipart = body instanceof FormData;
  const response = await fetch(`https://api.telegram.org/bot${setting("TELEGRAM_BOT_TOKEN")}/${method}`, {
    method: "POST",
    ...multipart ? { body } : {
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body)
    },
    signal: AbortSignal.timeout(timeoutMs)
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.ok) throw new TelegramDeliveryError(
    result?.error_code ?? response.status,
    result?.parameters?.retry_after,
    result?.ok === false && Number.isInteger(result.error_code)
  );
  return result.result;
}
const panelButton = (text = "\u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644 IEAUM") => ({
  inline_keyboard: [[{ text, url: "https://ieaum.ir/panel/" }]]
});
export {
  TelegramDeliveryError,
  panelButton,
  telegram
};
