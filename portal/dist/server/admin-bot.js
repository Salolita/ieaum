import { botPermissions } from "../admin-permissions.js";
import { botAdminNames, getGrant, listAdminGrants, saveAdminGrant } from "./admin-grants.js";
import { ownerTelegram } from "./presence.js";
import { limit, PortalError, studentNumber } from "./portal-store.js";
import { telegram } from "./telegram-delivery.js";
const adminsLabel = "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u062F\u0645\u06CC\u0646\u200C\u0647\u0627\u06CC \u0631\u0628\u0627\u062A";
const buttons = Object.entries(botPermissions);
const revisionTag = (revision) => revision?.slice(-10) ?? "-";
const prompt = "\u0622\u06CC\u062F\u06CC \u0639\u062F\u062F\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645 \u0627\u062F\u0645\u06CC\u0646 \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
const send = (chat, text, reply_markup) => telegram("sendMessage", { chat_id: chat, text, reply_markup, protect_content: true });
const button = (text, callback_data) => ({ text, callback_data });
async function list(chat, page = 0) {
  const { rows, more } = await listAdminGrants("bot", page);
  await send(chat, rows.length ? "\u0627\u062F\u0645\u06CC\u0646 \u0631\u0628\u0627\u062A \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F." : "\u0627\u062F\u0645\u06CC\u0646\u06CC \u0627\u0632 \u0627\u06CC\u0646 \u0628\u062E\u0634 \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.", { inline_keyboard: [
    ...rows.map((row) => [button(row.name ? row.name + " \xB7 " + row.subject : row.subject, "rights:open:" + row.subject)]),
    [...page ? [button("\u0642\u0628\u0644\u06CC", "rights:page:" + (page - 1))] : [], ...more ? [button("\u0628\u0639\u062F\u06CC", "rights:page:" + (page + 1))] : []].filter(Boolean),
    [button("\u062A\u0639\u0631\u06CC\u0641 \u06CC\u0627 \u06CC\u0627\u0641\u062A\u0646 \u0627\u062F\u0645\u06CC\u0646", "rights:new")]
  ].filter((row) => row.length) });
}
async function render(chat, target, messageId) {
  if (!/^[1-9][0-9]{0,15}$/.test(target)) throw new PortalError(422, "\u0622\u06CC\u062F\u06CC \u0639\u062F\u062F\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const current = await getGrant("bot", target);
  const name = (await botAdminNames([target])).get(target);
  const fields = {
    chat_id: chat,
    text: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0627\u062F\u0645\u06CC\u0646 \u0631\u0628\u0627\u062A " + (name ? name + " \xB7 " : "") + target + "\n\u0628\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0631 \u06AF\u0632\u06CC\u0646\u0647\u060C \u0647\u0645\u0627\u0646 \u062F\u0633\u062A\u0631\u0633\u06CC \u062B\u0628\u062A \u06CC\u0627 \u0644\u063A\u0648 \u0645\u06CC\u200C\u0634\u0648\u062F.",
    reply_markup: { inline_keyboard: [
      ...buttons.map(([key, label], index) => [button((current?.permissions.includes(key) ? "\u2713 " : "\u25CB ") + label, "rights:set:" + target + ":" + index + ":" + (current?.permissions.includes(key) ? "0" : "1") + ":" + revisionTag(current?.revision))]),
      ...current ? [[button("\u0644\u063A\u0648 \u0647\u0645\u0647\u0654 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627", "rights:revoke:" + target + ":" + revisionTag(current.revision))]] : [],
      [button("\u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0641\u0647\u0631\u0633\u062A", "rights:page:0")]
    ] }
  };
  if (messageId) await telegram("editMessageText", { ...fields, message_id: messageId }).catch(() => {
  });
  else await telegram("sendMessage", { ...fields, protect_content: true });
}
async function adminBotMessage(chat, text, replied) {
  if (chat !== ownerTelegram || text !== adminsLabel && !/^\/admins(?:\s|$)/.test(text) && replied !== prompt) return false;
  try {
    await limit("delegation:bot:" + chat, 80);
    const target = studentNumber(replied === prompt ? text : text.replace(/^\/admins\s*/, ""));
    if (text === adminsLabel || !target) await list(chat);
    else await render(chat, target);
  } catch (error) {
    await send(chat, error instanceof PortalError && error.status < 500 ? error.message : "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u062F\u0645\u06CC\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  }
  return true;
}
async function adminBotCallback(callback) {
  const chat = callback.message?.chat;
  if (chat?.type !== "private" || chat.id !== callback.from?.id || String(chat.id) !== ownerTelegram || typeof callback.id !== "string") return;
  const recipient = String(chat.id);
  const answer = (text = "") => telegram("answerCallbackQuery", { callback_query_id: callback.id, text }).catch(() => {
  });
  const [, action, target, entry, enabled, tag] = (callback.data ?? "").split(":");
  try {
    await limit("delegation:bot:" + recipient, 80);
    if (action === "new") {
      await answer();
      await send(recipient, prompt, { force_reply: true });
      return;
    }
    if (action === "page" && /^\d{1,3}$/.test(target)) {
      await answer();
      await list(recipient, Number(target));
      return;
    }
    if (!/^[1-9][0-9]{0,15}$/.test(target ?? "")) return answer("\u0634\u0646\u0627\u0633\u0647\u0654 \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    if (action === "open") {
      await answer();
      await render(recipient, target);
      return;
    }
    if (action === "revoke") {
      await answer();
      await send(recipient, "\u062A\u0645\u0627\u0645 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627\u06CC \u0627\u06CC\u0646 \u0627\u062F\u0645\u06CC\u0646 \u0644\u063A\u0648 \u0634\u0648\u0646\u062F\u061F", { inline_keyboard: [[button("\u0644\u063A\u0648 \u0647\u0645\u0647\u0654 \u062F\u0633\u062A\u0631\u0633\u06CC\u200C\u0647\u0627", "rights:confirm:" + target + ":" + entry), button("\u0627\u0646\u0635\u0631\u0627\u0641", "rights:open:" + target)]] });
      return;
    }
    const current = await getGrant("bot", target);
    if ((action === "set" ? tag : entry) !== revisionTag(current?.revision)) {
      await answer("\u0645\u062C\u0648\u0632\u0647\u0627 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647\u200C\u0627\u0646\u062F. \u0635\u0641\u062D\u0647\u0654 \u0627\u062F\u0645\u06CC\u0646 \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F.");
      return;
    }
    const rights = new Set(current?.permissions ?? []);
    const key = /^\d{1,2}$/.test(entry ?? "") ? buttons[Number(entry)]?.[0] : void 0;
    if (action === "confirm") rights.clear();
    else if (action === "set" && key && ["0", "1"].includes(enabled)) {
      if (enabled === "1") rights.add(key);
      else rights.delete(key);
    } else return answer("\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    await saveAdminGrant("bot", target, [...rights], current?.revision ?? null);
    await answer("\u0645\u062C\u0648\u0632\u0647\u0627 \u062B\u0628\u062A \u0634\u062F.");
    if (action === "confirm") await list(recipient);
    else await render(recipient, target, callback.message?.message_id);
  } catch (error) {
    await answer(error instanceof PortalError && error.status < 500 ? error.message : "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u062F\u0645\u06CC\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  }
}
export {
  adminBotCallback,
  adminBotMessage,
  adminsLabel
};
