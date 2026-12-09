import { issueLoginLink } from "./portal-entry.js";
import { limit, rpc, uuidPattern, write } from "./portal-store.js";
import { recordServiceTime } from "./service-access-notices.js";
import { telegram } from "./telegram-delivery.js";
import { talentPath } from "../talent/catalog.js";
const origin = "https://ieaum.ir";
const relayPrompt = "\u067E\u06CC\u0627\u0645 \u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648 \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0647\u0645\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0646\u0648\u06CC\u0633\u06CC\u062F.";
const send = (chat, text, reply_markup) => telegram(
  "sendMessage",
  { chat_id: chat, text, reply_markup, protect_content: true, link_preview_options: { is_disabled: true } }
);
async function openTalent(chat, account) {
  if (account?.active && account.role === "student") {
    const url = await issueLoginLink(account.id, chat, "talent");
    return send(chat, "\u062B\u0628\u062A \u0627\u0633\u062A\u0639\u062F\u0627\u062F \u0648 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u062F\u06AF\u06CC\u0631\u06CC \u062F\u0631 \u0648\u0628 \u0627\u0646\u062C\u0627\u0645 \u0645\u06CC\u200C\u0634\u0648\u062F.", { inline_keyboard: [[{ text: "\u0648\u0631\u0648\u062F \u0628\u0647 \u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648", url }]] });
  }
  return send(chat, "\u0628\u0631\u0627\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0627\u0632 \u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648\u060C \u0628\u0627 \u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0641\u0639\u0627\u0644 \u0648\u0627\u0631\u062F \u0634\u0648\u06CC\u062F.", {
    inline_keyboard: [
      [{ text: "\u0628\u0627\u0632 \u06A9\u0631\u062F\u0646 \u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648", url: origin + talentPath }],
      ...!account ? [[{ text: "\u0627\u062A\u0635\u0627\u0644 \u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC", web_app: { url: origin + "/account/?mode=link&to=talent" } }]] : []
    ]
  });
}
async function openTalentChat(chat, id) {
  await limit("talent:chat:" + chat, 12);
  const [peer] = await rpc("portal_talent_peer", { p_request: id, p_chat: chat });
  if (!peer) return false;
  const prompt = await send(chat, relayPrompt, { force_reply: true, selective: true });
  await write("portal_talent_prompts", "POST", { chat_id: chat, message_id: prompt.message_id, request_id: id, sender_id: peer.sender });
  await recordServiceTime(peer.sender, "talent", "bot");
  return true;
}
async function talentCallback(callback) {
  const id = callback.message?.chat?.id;
  const callbackId = callback.id;
  if (callback.message?.chat?.type !== "private" || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || id !== callback.from?.id || typeof callbackId !== "string") return;
  const chat = String(id);
  const [, action, key, extra] = callback.data?.split(":") ?? [];
  const answer = (text) => telegram("answerCallbackQuery", { callback_query_id: callbackId, text }).catch(() => {
  });
  if (extra !== void 0 || !key || !uuidPattern.test(key) || !["yes", "no", "chat"].includes(action)) {
    await answer("\u0627\u06CC\u0646 \u062F\u06A9\u0645\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    return;
  }
  try {
    if (action === "chat") {
      await answer(await openTalentChat(chat, key) ? "\u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u067E\u06CC\u0627\u0645 \u0631\u0628\u0627\u062A \u0628\u0646\u0648\u06CC\u0633\u06CC\u062F." : "\u0627\u06CC\u0646 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
      return;
    }
    const result = await rpc("portal_talent_decide", { p_offer: key, p_chat: chat, p_accept: action === "yes" });
    await answer(result === "accepted" ? "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u067E\u0630\u06CC\u0631\u0641\u062A\u0647 \u0634\u062F." : result === "rejected" ? "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u0628\u0631\u0627\u06CC \u0634\u0645\u0627 \u0628\u0633\u062A\u0647 \u0634\u062F." : "\u0627\u06CC\u0646 \u067E\u06CC\u0634\u0646\u0647\u0627\u062F \u062F\u06CC\u06AF\u0631 \u0642\u0627\u0628\u0644 \u067E\u0630\u06CC\u0631\u0634 \u0646\u06CC\u0633\u062A.");
    if (callback.message?.message_id && result !== "closed") {
      await telegram("editMessageReplyMarkup", {
        chat_id: chat,
        message_id: callback.message.message_id,
        reply_markup: { inline_keyboard: [] }
      }).catch(() => {
      });
    }
  } catch {
    await answer("\u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.");
    if (action === "chat") await send(chat, "\u0622\u0645\u0627\u062F\u0647\u200C\u06A9\u0631\u062F\u0646 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062F\u06A9\u0645\u0647 \u0631\u0627 \u0628\u0632\u0646\u06CC\u062F.").catch(() => {
    });
  }
}
async function handleTalentReply(chat, text, prompt) {
  if (prompt?.text !== relayPrompt || !Number.isSafeInteger(prompt.message_id)) return false;
  if ([...text].length > 1500) {
    await send(chat, "\u067E\u06CC\u0627\u0645 \u0631\u0627 \u062F\u0631 \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F5\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0648 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0647\u0645\u0627\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.");
    return true;
  }
  const result = await rpc("portal_talent_relay", { p_chat: chat, p_message: prompt.message_id, p_body: text });
  await send(chat, result === "closed" ? "\u0627\u06CC\u0646 \u067E\u0627\u0633\u062E \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u06CC\u0627 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : "\u067E\u06CC\u0627\u0645 \u0628\u0631\u0627\u06CC \u0627\u0631\u0633\u0627\u0644 \u0628\u0647 \u0637\u0631\u0641 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u062B\u0628\u062A \u0634\u062F.");
  return true;
}
export {
  handleTalentReply,
  openTalent,
  openTalentChat,
  talentCallback
};
