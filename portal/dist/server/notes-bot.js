import { botAllowed } from "./admin-grants.js";
import { ownerTelegram } from "./presence.js";
import { limit, query, write } from "./portal-store.js";
import { telegram } from "./telegram-delivery.js";
import { notesLabel } from "../notes.js";
import { accountForChat } from "./account-actions.js";
import { notifyServiceAccess } from "./service-access-notices.js";
const legacyNotesPrompt = "\u0644\u06CC\u0646\u06A9 \u06AF\u0631\u0648\u0647 \u062C\u0632\u0648\u0627\u062A \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0647\u0645\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F. \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u0644\u06CC\u0646\u06A9\u060C \u06CC\u06A9 \u062E\u0637 \u062A\u06CC\u0631\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.";
const notesPrompt = "\u0644\u06CC\u0646\u06A9 \u06AF\u0631\u0648\u0647 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0647\u0645\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F. \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u0644\u06CC\u0646\u06A9\u060C \u06CC\u06A9 \u062E\u0637 \u062A\u06CC\u0631\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.";
const linkPrompt = "\u0646\u0634\u0627\u0646\u06CC \u06AF\u0631\u0648\u0647 \u06CC\u0627 \u0631\u0628\u0627\u062A \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0631\u0627 \u0628\u0627 https://t.me/ \u0628\u0641\u0631\u0633\u062A\u06CC\u062F. \u0628\u0631\u0627\u06CC \u062D\u0630\u0641 \u0644\u06CC\u0646\u06A9\u060C \u06CC\u06A9 \u062E\u0637 \u062A\u06CC\u0631\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.";
const messagePrompt = "\u0645\u062A\u0646 \u067E\u06CC\u0627\u0645 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0631\u0627 \u062A\u0627 \u06F2\u06F0\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F. \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0645\u062A\u0646 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u06CC\u06A9 \u062E\u0637 \u062A\u06CC\u0631\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.";
const titlePrompt = "\u0639\u0646\u0648\u0627\u0646 \u062F\u06A9\u0645\u0647\u0654 \u0644\u06CC\u0646\u06A9 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0631\u0627 \u062F\u0631 \u06CC\u06A9 \u062E\u0637 \u062A\u0627 \u06F6\u06F4 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F. \u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0639\u0646\u0648\u0627\u0646 \u067E\u06CC\u0634\u200C\u0641\u0631\u0636 \u06CC\u06A9 \u062E\u0637 \u062A\u06CC\u0631\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.";
function groupUrl(value) {
  if (value.length > 240 || !/^https:\/\/t\.me\/(?:[a-zA-Z][a-zA-Z0-9_]{3,31}|\+[A-Za-z0-9_-]{6,}|joinchat\/[A-Za-z0-9_-]{6,})\/?$/.test(value)) return null;
  return value;
}
async function readNotesLink() {
  const [settings] = await query("portal_bot_preferences", {
    id: "eq.1",
    select: "notes_group_url",
    limit: "1"
  });
  return settings?.notes_group_url ? groupUrl(settings.notes_group_url) : null;
}
async function notesMenu(chat) {
  const [settings] = await query("portal_bot_preferences", {
    id: "eq.1",
    select: "notes_group_url,notes_message,notes_link_title",
    limit: "1"
  }).catch(async () => [{ notes_group_url: await readNotesLink() }]);
  const url = settings?.notes_group_url ? groupUrl(settings.notes_group_url) : null;
  const rows = url ? [[{ text: settings?.notes_link_title || "\u0648\u0631\u0648\u062F \u0628\u0647 \u06AF\u0631\u0648\u0647 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647", url }]] : [];
  await telegram("sendMessage", {
    chat_id: chat,
    text: url ? settings?.notes_message || "\u0628\u0631\u0627\u06CC \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647\u060C \u06AF\u0631\u0648\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F." : "\u0644\u06CC\u0646\u06A9 \u06AF\u0631\u0648\u0647 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0647\u0646\u0648\u0632 \u062A\u0646\u0638\u06CC\u0645 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.",
    reply_markup: { inline_keyboard: [...rows, ...await botAllowed(chat, "notes", chat === ownerTelegram) ? [
      [{ text: "\u062A\u0646\u0638\u06CC\u0645 \u0644\u06CC\u0646\u06A9", callback_data: "notes:link" }],
      [{ text: "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0645\u062A\u0646 \u067E\u06CC\u0627\u0645", callback_data: "notes:message" }],
      [{ text: "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0639\u0646\u0648\u0627\u0646 \u0644\u06CC\u0646\u06A9", callback_data: "notes:title" }]
    ] : []] },
    link_preview_options: { is_disabled: true }
  });
  if (url) {
    const account = await accountForChat(chat).catch(() => null);
    if (account?.active) await notifyServiceAccess(account.id, chat, "notes");
  }
}
async function openNotesSettings(callback) {
  const chat = callback.message?.chat;
  if (typeof callback.id !== "string" || chat?.type !== "private" || chat.id !== callback.from?.id || !await botAllowed(String(chat.id), "notes", String(chat.id) === ownerTelegram)) return;
  await telegram("answerCallbackQuery", { callback_query_id: callback.id });
  const prompt = callback.data === "notes:title" ? titlePrompt : callback.data === "notes:message" ? messagePrompt : linkPrompt;
  await telegram("sendMessage", {
    chat_id: chat.id,
    text: prompt,
    reply_markup: { force_reply: true },
    link_preview_options: { is_disabled: true }
  });
}
async function saveNotesLink(chat, replyTo, value) {
  if (!replyTo || ![notesPrompt, legacyNotesPrompt, linkPrompt, titlePrompt, messagePrompt].includes(replyTo) || !await botAllowed(chat, "notes", chat === ownerTelegram)) return false;
  await limit("notes-link:" + chat, 15);
  if (replyTo === messagePrompt || replyTo === titlePrompt) {
    const isTitle = replyTo === titlePrompt;
    const text = value.trim();
    if (!text || text.length > (isTitle ? 64 : 2e3) || isTitle && /[\r\n]/.test(text)) {
      await telegram("sendMessage", { chat_id: chat, text: "\u0645\u062A\u0646 \u062E\u0627\u0644\u06CC\u060C \u0637\u0648\u0644\u0627\u0646\u06CC \u06CC\u0627 \u0686\u0646\u062F\u062E\u0637\u06CC \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u06AF\u0632\u06CC\u0646\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." });
      await telegram("sendMessage", { chat_id: chat, text: replyTo, reply_markup: { force_reply: true } });
      return true;
    }
    const saved = await write("portal_bot_preferences", "PATCH", {
      [isTitle ? "notes_link_title" : "notes_message"]: text === "-" ? null : text
    }, { id: "eq.1", select: "id" }).catch(() => []);
    await telegram("sendMessage", { chat_id: chat, text: saved.length ? "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F." : "\u0630\u062E\u06CC\u0631\u0647\u0654 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." });
    if (saved.length) await notesMenu(chat);
    return true;
  }
  const url = groupUrl(value);
  if (!url && value !== "-") {
    await telegram("sendMessage", { chat_id: chat, text: "\u0646\u0634\u0627\u0646\u06CC \u0644\u06CC\u0646\u06A9 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A. \u0627\u0632 \u06CC\u06A9 \u0644\u06CC\u0646\u06A9 https://t.me \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F." });
    await telegram("sendMessage", { chat_id: chat, text: linkPrompt, reply_markup: { force_reply: true } });
    return true;
  }
  await storeNotesLink(url);
  await notesMenu(chat);
  return true;
}
function validNotesLink(value) {
  return groupUrl(value);
}
async function storeNotesLink(url) {
  return write("portal_bot_preferences", "PATCH", { notes_group_url: url }, { id: "eq.1", select: "id" });
}
export {
  notesLabel,
  notesMenu,
  openNotesSettings,
  readNotesLink,
  saveNotesLink,
  storeNotesLink,
  validNotesLink
};
