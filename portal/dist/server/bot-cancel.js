import { query, supabase, write } from "./portal-store.js";
const table = "portal_bot_cancelled_prompts";
const privateChat = /^[1-9][0-9]{0,15}$/;
const workflow = /^(?:acct:(?!status$|reset$)|accounts:|andaz:(?!start$)|erae:|jeton:|rights:|membership:(?!check$)|birthday:|week:|notes:(?:link|message|title)$|tal:(?!list(?::|$)))/;
const botCancelButton = { text: "\u0644\u063A\u0648 \u0648 \u0628\u0627\u0632\u06AF\u0634\u062A \u0628\u0647 \u0645\u0646\u0648\u06CC \u0627\u0635\u0644\u06CC", callback_data: "bot:cancel" };
const isBotWorkflow = (data) => typeof data === "string" && workflow.test(data);
const isNativeCancel = (data) => /^(?:announce-(?:cancel|stop):|acct:(?:no|close):)/.test(data);
const isBotCancel = (data) => /^bot:cancel(?::[1-9][0-9]{0,9})?$/.test(data) || /^(?:andaz|jeton):cancel$/.test(data);
function validBotMessageId(value) {
  return typeof value === "number" && Number.isInteger(value) && value > 0 && value <= 2147483647;
}
async function cancelledBotPrompt(chat, message) {
  if (!privateChat.test(chat) || !validBotMessageId(message)) return false;
  const rows = await query(table, {
    chat_id: "eq." + chat,
    through_message: "gte." + message,
    select: "through_message",
    limit: "1"
  });
  return rows.length > 0;
}
async function cancelBotPrompt(chat, message) {
  if (!privateChat.test(chat) || !validBotMessageId(message)) return;
  await supabase(
    "/rest/v1/" + table + "?on_conflict=chat_id",
    "POST",
    { chat_id: chat, through_message: message },
    false,
    void 0,
    "resolution=ignore-duplicates"
  );
  await write(table, "PATCH", { through_message: message }, { chat_id: "eq." + chat, through_message: "lt." + message });
}
function clearBotAccountList(chat) {
  return write("portal_admin_user_lists", "DELETE", void 0, { chat_id: "eq." + chat });
}
export {
  botCancelButton,
  cancelBotPrompt,
  cancelledBotPrompt,
  clearBotAccountList,
  isBotCancel,
  isBotWorkflow,
  isNativeCancel,
  validBotMessageId
};
