import { botAllowed } from "./admin-grants.js";
import { validJetonAmount, jetonAmountError, jetonGrantLabel, jetonOperations } from "../jetons.js";
import { accountForChat } from "./account-actions.js";
import { jetonRecipients } from "./control-center-data.js";
import { managementOwner } from "./presence.js";
import { limit, PortalError, rpc, studentNumber, uuidPattern } from "./portal-store.js";
import { telegram } from "./telegram-delivery.js";
const searchPrompt = "\u0628\u0631\u0627\u06CC \u0627\u0641\u0632\u0648\u062F\u0646 \u0698\u062A\u0648\u0646 \u062F\u0633\u062A\u06CC\u060C \u0646\u0627\u0645\u060C \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
const removeSearchPrompt = "\u0628\u0631\u0627\u06CC \u06A9\u0627\u0647\u0634 \u0698\u062A\u0648\u0646\u060C \u0646\u0627\u0645\u060C \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
const quantityPrefix = "\u062A\u0639\u062F\u0627\u062F \u0698\u062A\u0648\u0646 \u0631\u0627 \u0628\u0647 \u0635\u0648\u0631\u062A \u0645\u0636\u0631\u0628 \u06F5 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
const removeQuantityPrefix = "\u062A\u0639\u062F\u0627\u062F \u0698\u062A\u0648\u0646\u0650 \u06A9\u0627\u0647\u0634\u06CC \u0631\u0627 \u0628\u0647 \u0635\u0648\u0631\u062A \u0645\u0636\u0631\u0628 \u06F5 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0627\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.";
const numeric = new Intl.NumberFormat("fa-IR");
async function grantJetons(chat, id, amount, source, requestId, operation = "add", authorizedSiteDelegate = false) {
  if (chat !== managementOwner().telegram && !(source === "site" && authorizedSiteDelegate) && !(source === "telegram" && await botAllowed(chat, operation === "remove" ? "jetonsRemove" : "jetonsAdd"))) throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A.");
  if (!validJetonAmount(amount)) throw new PortalError(422, jetonAmountError);
  await limit("manual-jetons:" + chat, 40);
  const remove = operation === "remove";
  const result = await rpc(remove ? "portal_uniludo_debit_jetons" : "portal_uniludo_grant_jetons", {
    p_profile: id,
    p_actor_chat: chat,
    p_source: source,
    p_request_id: requestId,
    p_amount: amount
  });
  if (result === "inactive") throw new PortalError(409, "\u062D\u0633\u0627\u0628 \u062F\u06CC\u06AF\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
  if (result === "insufficient") throw new PortalError(422, "\u0645\u0648\u062C\u0648\u062F\u06CC \u0698\u062A\u0648\u0646 \u0627\u06CC\u0646 \u062D\u0633\u0627\u0628 \u06A9\u0645\u062A\u0631 \u0627\u0632 \u0645\u0642\u062F\u0627\u0631 \u0648\u0627\u0631\u062F\u0634\u062F\u0647 \u0627\u0633\u062A.");
  const expected = remove ? "removed" : "added";
  if (result !== expected && result !== "already-" + expected) throw new PortalError(409, "\u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0642\u0628\u0644\u0627\u064B \u0628\u0627 \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u06CC\u06AF\u0631\u06CC \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.");
  return { amount, repeated: result === "already-" + expected };
}
function send(chat, text, markup) {
  return telegram("sendMessage", { chat_id: chat, text, protect_content: true, reply_markup: markup });
}
async function openJetonBotMenu(chat) {
  const owner = chat === managementOwner().telegram;
  const add = await botAllowed(chat, "jetonsAdd", owner);
  const remove = await botAllowed(chat, "jetonsRemove", owner);
  if (!add && !remove) return;
  await send(chat, jetonGrantLabel, { inline_keyboard: [[
    ...add ? [{ text: jetonOperations.add, callback_data: "jeton:search-add" }] : [],
    ...remove ? [{ text: jetonOperations.remove, callback_data: "jeton:search-rem" }] : []
  ]] });
}
async function jetonBotReply(chat, text, prompt) {
  const searching = prompt === searchPrompt || prompt === removeSearchPrompt;
  const remove = prompt === removeSearchPrompt || Boolean(prompt?.startsWith(removeQuantityPrefix + "\n"));
  if (!searching && !remove && !prompt?.startsWith(quantityPrefix + "\n")) return false;
  const owner = chat === managementOwner().telegram;
  if (!await botAllowed(chat, remove ? "jetonsRemove" : "jetonsAdd", owner)) return false;
  if (owner && !(await accountForChat(chat))?.active) return true;
  if (text === "/cancel" || text === "\u0644\u063A\u0648") {
    await send(chat, "\u062A\u063A\u06CC\u06CC\u0631 \u0698\u062A\u0648\u0646 \u0644\u063A\u0648 \u0634\u062F.");
    return true;
  }
  try {
    if (searching) {
      const { rows, more } = await jetonRecipients(text);
      const retry = { text: "\u062C\u0633\u062A\u200C\u0648\u062C\u0648\u06CC \u062F\u0648\u0628\u0627\u0631\u0647", callback_data: remove ? "jeton:search-rem" : "jeton:search-add" };
      if (!rows.length) await send(chat, "\u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u06A9\u0646\u06CC\u062F.", { inline_keyboard: [[retry]] });
      else await send(chat, more ? "\u062D\u0633\u0627\u0628 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u0639\u0628\u0627\u0631\u062A \u062F\u0642\u06CC\u0642\u200C\u062A\u0631\u06CC \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u06A9\u0646\u06CC\u062F." : "\u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u0645\u0648\u0631\u062F \u0646\u0638\u0631 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.", {
        inline_keyboard: [
          ...rows.map((row) => [{ text: `${row.name} \xB7 ${row.username}`, callback_data: (remove ? "jeton:pick-rem:" : "jeton:pick:") + row.id }]),
          [retry, { text: "\u0644\u063A\u0648", callback_data: "jeton:cancel" }]
        ]
      });
    } else {
      const id = prompt.split("\n").at(-1) ?? "";
      if (!uuidPattern.test(id)) return true;
      const value = studentNumber(text);
      if (!/^\d{1,7}$/.test(value) || !validJetonAmount(Number(value))) {
        await send(chat, jetonAmountError + " \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0647 \u067E\u06CC\u0627\u0645 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062A\u0639\u062F\u0627\u062F \u067E\u0627\u0633\u062E \u062F\u0647\u06CC\u062F.");
        return true;
      }
      const [row] = (await jetonRecipients("", id)).rows;
      if (!row) throw new PortalError(409, "\u062D\u0633\u0627\u0628 \u062F\u06CC\u06AF\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
      await send(chat, `${remove ? "\u06A9\u0627\u0647\u0634" : "\u0627\u0641\u0632\u0627\u06CC\u0634"} ${numeric.format(Number(value))} \u0698\u062A\u0648\u0646 \u062D\u0633\u0627\u0628 ${row.name} (${row.username}) \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0645\u06CC\u200C\u06A9\u0646\u06CC\u062F\u061F`, {
        inline_keyboard: [[{ text: "\u062A\u0623\u06CC\u06CC\u062F " + jetonOperations[remove ? "remove" : "add"], callback_data: `jeton:${remove ? "rem" : "add"}:${id}:${value}` }, { text: "\u0644\u063A\u0648", callback_data: "jeton:cancel" }]]
      });
    }
  } catch (error) {
    await send(chat, error instanceof PortalError && error.status < 500 ? error.message : "\u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.");
  }
  return true;
}
async function jetonBotCallback(callback) {
  const message = callback.message;
  const chat = String(message?.chat?.id);
  if (!callback.id || message?.chat?.type !== "private" || message.chat.id !== callback.from?.id) return;
  const answer = (text) => telegram("answerCallbackQuery", { callback_query_id: callback.id, text }).catch(() => {
  });
  try {
    const [, action, id, value] = (callback.data ?? "").split(":");
    const owner = chat === managementOwner().telegram;
    const add = await botAllowed(chat, "jetonsAdd", owner);
    const removeAllowed = await botAllowed(chat, "jetonsRemove", owner);
    if (!add && !removeAllowed) return answer("\u0645\u062C\u0648\u0632 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0698\u062A\u0648\u0646 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
    if (owner && !(await accountForChat(chat))?.active) return answer("\u062D\u0633\u0627\u0628 \u0645\u062F\u06CC\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
    if (["search-add", "pick", "add"].includes(action) && !add || ["search-rem", "pick-rem", "rem"].includes(action) && !removeAllowed) return answer("\u0645\u062C\u0648\u0632 \u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
    const messageId = message.message_id;
    if (action === "open") {
      await answer();
      await send(chat, jetonGrantLabel, { inline_keyboard: [[
        ...add ? [{ text: jetonOperations.add, callback_data: "jeton:search-add" }] : [],
        ...removeAllowed ? [{ text: jetonOperations.remove, callback_data: "jeton:search-rem" }] : []
      ]] });
      return;
    }
    if (action === "search-add" || action === "search-rem") {
      await answer();
      await send(chat, action === "search-rem" ? removeSearchPrompt : searchPrompt, { force_reply: true, input_field_placeholder: "\u0646\u0627\u0645 \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC" });
      return;
    }
    if (!Number.isSafeInteger(messageId)) return;
    const finish = (text) => telegram("editMessageText", {
      chat_id: chat,
      message_id: messageId,
      text,
      reply_markup: { inline_keyboard: [] }
    });
    if (action === "cancel") {
      await answer();
      await finish(jetonGrantLabel + " \u0644\u063A\u0648 \u0634\u062F.");
      return;
    }
    if (!uuidPattern.test(id ?? "")) return;
    if (action === "pick" || action === "pick-rem") {
      const [row] = (await jetonRecipients("", id)).rows;
      if (!row) throw new PortalError(409, "\u062D\u0633\u0627\u0628 \u062F\u06CC\u06AF\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
      await answer();
      await send(chat, `${action === "pick-rem" ? removeQuantityPrefix : quantityPrefix}
${row.name} \xB7 ${row.username}
${id}`, { force_reply: true, input_field_placeholder: "\u0645\u0642\u062F\u0627\u0631 \u0698\u062A\u0648\u0646" });
    } else if ((action === "add" || action === "rem") && /^\d{1,7}$/.test(value ?? "")) {
      if (!message.date || Date.now() / 1e3 - message.date > 900) {
        await answer("\u0627\u06CC\u0646 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A. \u062F\u0648\u0628\u0627\u0631\u0647 \u0698\u062A\u0648\u0646 \u0631\u0627 \u062B\u0628\u062A \u06A9\u0646\u06CC\u062F.");
        return;
      }
      const remove = action === "rem";
      const result = await grantJetons(chat, id, Number(value), "telegram", `${chat}:${messageId}`, remove ? "remove" : "add");
      await answer("\u0698\u062A\u0648\u0646 \u062B\u0628\u062A \u0634\u062F.");
      await finish(`${numeric.format(result.amount)} \u0698\u062A\u0648\u0646 ${remove ? "\u0627\u0632 \u062D\u0633\u0627\u0628 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u06A9\u0645 \u0634\u062F" : "\u0628\u0647 \u062D\u0633\u0627\u0628 \u0627\u0646\u062A\u062E\u0627\u0628\u200C\u0634\u062F\u0647 \u0627\u0636\u0627\u0641\u0647 \u0634\u062F"}.`).catch(() => {
      });
    }
  } catch (error) {
    await answer(error instanceof PortalError && error.status < 500 ? error.message : "\u0639\u0645\u0644\u06CC\u0627\u062A \u06A9\u0627\u0645\u0644 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.");
  }
}
export {
  grantJetons,
  jetonBotCallback,
  jetonBotReply,
  openJetonBotMenu
};
