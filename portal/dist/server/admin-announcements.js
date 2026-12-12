import { botAllowed } from "./admin-grants.js";
import { accountForChat } from "./account-actions.js";
import { studentGroups } from "./portal-quizzes.js";
import { ownerTelegram } from "./presence.js";
import { admins } from "./account-review.js";
import { randomUUID } from "node:crypto";
import { recordBotContact } from "./bot-contacts.js";
import { compatibleUsernamePattern } from "../client/utils/account-fields.js";
import { PortalError, query, rpc, supabase, uuidPattern, write } from "./portal-store.js";
import { telegram, TelegramDeliveryError } from "./telegram-delivery.js";
const announcementLabel = "\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC";
const announcementStatusLabel = "\u0648\u0636\u0639\u06CC\u062A \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC";
function statusButtons(id) {
  return { inline_keyboard: [[{ text: "\u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u0648\u0636\u0639\u06CC\u062A", callback_data: `announce-status:${id}` }]] };
}
async function loadStatus(chat, id) {
  const [status] = await rpc("portal_announcement_status", { p_admin: chat, p_id: id ?? null });
  if (!status) return null;
  const settled = status.state === "sent";
  const delivered = status.delivered?.toLocaleString("fa-IR");
  const failed = status.failed?.toLocaleString("fa-IR");
  const text = [
    settled ? "\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A." : "\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u062F\u0631 \u0635\u0641 \u0627\u0631\u0633\u0627\u0644 \u0627\u0633\u062A.",
    delivered === void 0 || failed === void 0 ? "\u062C\u0632\u0626\u06CC\u0627\u062A \u0627\u06CC\u0646 \u0627\u0631\u0633\u0627\u0644 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : `\u0627\u0631\u0633\u0627\u0644 \u0645\u0648\u0641\u0642: ${delivered}
\u0627\u0631\u0633\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642: ${failed}`,
    ...settled ? [] : [`\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631: ${status.remaining.toLocaleString("fa-IR")}`]
  ].join("\n\n");
  return { text, reply_markup: statusButtons(status.id) };
}
async function showAnnouncementStatus(chat) {
  if (!await botAllowed(chat, "delivery", admins().includes(chat))) return;
  const status = await loadStatus(chat) ?? (!admins().includes(chat) ? await loadStatus(ownerTelegram) : null);
  if (status) await send(chat, status.text, status.reply_markup);
  else await send(chat, "\u0647\u0646\u0648\u0632 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u0634\u0645\u0627 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
}
const announcementPrompt = "\u0645\u062A\u0646 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0631\u0627 \u062F\u0631 \u067E\u0627\u0633\u062E \u0628\u0647 \u0647\u0645\u06CC\u0646 \u067E\u06CC\u0627\u0645 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F \u062A\u0627 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0631\u0627 \u0628\u0628\u06CC\u0646\u06CC\u062F.";
const link_preview_options = { is_disabled: true };
const send = (chat_id, text, reply_markup) => telegram("sendMessage", { chat_id, text, reply_markup, link_preview_options });
const audienceLabel = { all: "\u0647\u0645\u0647\u0654 \u06A9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0628\u0627\u062A", accounts: "\u062F\u0627\u0631\u0646\u062F\u06AF\u0627\u0646 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644" };
const selectedActions = ["announce-people", "announce-groups", "announce-group", "announce-picked"];
const shortId = (id) => Buffer.from(id.replaceAll("-", ""), "hex").toString("base64url");
function expandId(id) {
  const hex = Buffer.from(id, "base64url").toString("hex");
  return hex.replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/, "$1-$2-$3-$4-$5");
}
const abortSelection = (id) => [{ text: "\u0644\u063A\u0648", callback_data: "announce-cancel:" + id }];
const sendPreview = (chat, draft) => send(chat, `\u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC

${draft.body}

\u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.`, {
  inline_keyboard: [
    [{ text: audienceLabel.all, callback_data: `announce-all:${draft.id}` }],
    [{ text: audienceLabel.accounts, callback_data: `announce-accounts:${draft.id}` }],
    [
      { text: "\u0627\u0641\u0631\u0627\u062F \u0645\u0634\u062E\u0635", callback_data: "announce-people:" + draft.id },
      { text: "\u06AF\u0631\u0648\u0647\u200C\u0647\u0627\u06CC \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647", callback_data: "announce-groups:" + draft.id }
    ],
    abortSelection(draft.id)
  ]
});
function editAnnouncement(chat, messageId, text, reply_markup = { inline_keyboard: [] }) {
  if (!messageId) return send(chat, text, reply_markup);
  return telegram("editMessageText", { chat_id: chat, message_id: messageId, text, reply_markup, link_preview_options }).catch(() => send(chat, text, reply_markup));
}
async function saveComposer(chat, announcementId, replace = true) {
  const id = randomUUID();
  await supabase("/rest/v1/portal_announcement_composers?on_conflict=admin_telegram_id", "POST", {
    admin_telegram_id: chat,
    id,
    announcement_id: announcementId,
    expires_at: new Date(Date.now() + 9e5).toISOString()
  }, false, void 0, replace ? "resolution=merge-duplicates" : "resolution=ignore-duplicates");
  return id;
}
async function openAnnouncement(chat) {
  const id = await saveComposer(chat, null);
  await send(chat, "\u0645\u062A\u0646 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0631\u0627 \u062F\u0631 \u0686\u062A \u0628\u0641\u0631\u0633\u062A\u06CC\u062F \u062A\u0627 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0631\u0627 \u0628\u0628\u06CC\u0646\u06CC\u062F.", {
    inline_keyboard: [[{ text: "\u0644\u063A\u0648", callback_data: `announce-stop:${id}` }]]
  });
}
async function announcementInput(chat, messageId, text, legacyReply) {
  const cancel = text === "/cancel" || text === "\u0644\u063A\u0648";
  if (!cancel && (!text || text.startsWith("/") || !Number.isSafeInteger(messageId))) return false;
  const [pending] = await write("portal_announcement_composers", "DELETE", void 0, {
    admin_telegram_id: `eq.${chat}`,
    expires_at: `gt.${(/* @__PURE__ */ new Date()).toISOString()}`,
    select: "id,announcement_id"
  });
  if (!pending && !legacyReply) return false;
  if (legacyReply) await telegram("deleteMessage", { chat_id: chat, message_id: legacyReply }).catch(() => {
  });
  if (cancel) await send(chat, "\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0644\u063A\u0648 \u0634\u062F.");
  else if (pending?.announcement_id) {
    const filter = draftFilter(chat, pending.announcement_id);
    const [draft] = await query("portal_announcements", filter);
    if (!draft) await send(chat, "\u0627\u06CC\u0646 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u06CC\u06AF\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    else {
      try {
        const audience = [...new Set(text.toLowerCase().split(/[\s,،]+/).filter(Boolean))];
        if (!audience.length || audience.length > 100 || audience.some((name) => !compatibleUsernamePattern.test(name))) {
          throw new PortalError(422, "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06F1 \u062A\u0627 \u06F1\u06F0\u06F0 \u062D\u0633\u0627\u0628 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
        }
        await showSelectedPreview(chat, void 0, draft, filter, audience);
      } catch (error) {
        if (!(error instanceof PortalError) || error.status !== 422) throw error;
        const id = await saveComposer(chat, draft.id, false);
        await send(chat, error.message + "\n\u0646\u0627\u0645\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u06CC \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.", {
          inline_keyboard: [[{ text: "\u0644\u063A\u0648 \u0627\u0646\u062A\u062E\u0627\u0628", callback_data: "announce-stop:" + id }]]
        });
      }
    }
  } else await previewAnnouncement(chat, messageId, text);
  return true;
}
async function previewAnnouncement(chat, sourceMessageId, body) {
  if (!body || body.length > 3800) {
    await send(chat, "\u0645\u062A\u0646\u06CC \u062A\u0627 \u06F3\u06F8\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    await openAnnouncement(chat);
    return;
  }
  let draft;
  try {
    [draft] = await write("portal_announcements", "POST", {
      admin_telegram_id: chat,
      source_message_id: sourceMessageId,
      body
    }, { select: "id,body" });
  } catch (error) {
    if (!(error instanceof PortalError) || error.status !== 409) throw error;
    [draft] = await query("portal_announcements", {
      admin_telegram_id: `eq.${chat}`,
      source_message_id: `eq.${sourceMessageId}`,
      state: "eq.draft",
      expires_at: `gt.${(/* @__PURE__ */ new Date()).toISOString()}`,
      select: "id,body"
    });
  }
  if (!draft) return;
  await sendPreview(chat, draft);
}
async function decideAnnouncement(callback) {
  if (typeof callback.id !== "string") return;
  const answer = (text) => telegram("answerCallbackQuery", { callback_query_id: callback.id, text }).catch(() => {
  });
  const [action, rawId, detail] = (typeof callback.data === "string" ? callback.data : "").split(":");
  const id = action === "announce-group" && /^[\w-]{22}$/.test(rawId ?? "") ? expandId(rawId) : rawId;
  const chat = callback.message?.chat;
  if (chat?.type !== "private" || chat.id !== callback.from?.id || !await botAllowed(String(chat.id), action === "announce-status" ? "delivery" : "broadcast", admins().includes(String(chat.id))) || !uuidPattern.test(id ?? "") || !["announce-send", "announce-all", "announce-accounts", "announce-send-all", "announce-send-accounts", "announce-cancel", "announce-stop", "announce-status", ...selectedActions].includes(action)) {
    await answer("\u0627\u062C\u0627\u0632\u0647\u0654 \u0627\u0646\u062C\u0627\u0645 \u0627\u06CC\u0646 \u06A9\u0627\u0631 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
    return;
  }
  const owner = String(chat.id);
  const messageId = callback.message?.message_id;
  const edit = (text) => editAnnouncement(owner, messageId, text);
  if (action === "announce-status") {
    const status = await loadStatus(owner, id) ?? (!admins().includes(owner) ? await loadStatus(ownerTelegram, id) : null);
    if (!status) return answer("\u0648\u0636\u0639\u06CC\u062A \u0627\u06CC\u0646 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    if (messageId) await telegram("editMessageText", { chat_id: owner, message_id: messageId, ...status, link_preview_options }).catch((error) => {
      if (!(error instanceof TelegramDeliveryError && error.status === 400)) throw error;
    });
    else await send(owner, status.text, status.reply_markup);
    return answer("\u0648\u0636\u0639\u06CC\u062A \u062A\u0627\u0632\u0647 \u0634\u062F.");
  }
  const filter = draftFilter(owner, id);
  const stale = "\u0627\u06CC\u0646 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u0642\u0628\u0644\u0627\u064B \u0628\u0631\u0631\u0633\u06CC \u0634\u062F\u0647 \u06CC\u0627 \u0645\u0646\u0642\u0636\u06CC \u0634\u062F\u0647 \u0627\u0633\u062A.";
  if (action === "announce-stop") {
    const [removed] = await write("portal_announcement_composers", "DELETE", void 0, { admin_telegram_id: `eq.${owner}`, id: `eq.${id}`, select: "id" });
    if (!removed) return answer(stale);
    await answer("\u0644\u063A\u0648 \u0634\u062F.");
    await edit("\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0644\u063A\u0648 \u0634\u062F.");
    return;
  }
  if (action === "announce-cancel") {
    const [draft] = await write("portal_announcements", "PATCH", { state: "cancelled", selected_profile_ids: null, selection_key: null }, filter);
    if (!draft) return answer(stale);
    await answer("\u0644\u063A\u0648 \u0634\u062F.");
    await edit("\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0644\u063A\u0648 \u0634\u062F.");
    return;
  }
  if (selectedActions.includes(action)) {
    const [draft] = await query("portal_announcements", filter);
    if (!draft) return answer(stale);
    if (action === "announce-people") {
      const composer = await saveComposer(owner, id);
      await answer("\u0646\u0627\u0645\u200C\u0647\u0627\u06CC \u06A9\u0627\u0631\u0628\u0631\u06CC \u0631\u0627 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F.");
      await send(owner, "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u062D\u0633\u0627\u0628\u200C\u0647\u0627\u06CC \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0631\u0627 \u0628\u0627 \u0641\u0627\u0635\u0644\u0647 \u06CC\u0627 \u0648\u06CC\u0631\u06AF\u0648\u0644 \u0628\u0641\u0631\u0633\u062A\u06CC\u062F. \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F0\u06F0 \u062D\u0633\u0627\u0628.", {
        inline_keyboard: [[{ text: "\u0644\u063A\u0648 \u0627\u0646\u062A\u062E\u0627\u0628", callback_data: "announce-stop:" + composer }]]
      });
      return;
    }
    if (action === "announce-picked") {
      if (!/^[a-f0-9]{8}$/.test(detail ?? "") || typeof messageId !== "number" || !Number.isSafeInteger(messageId) || messageId <= 0) return answer(stale);
      const count2 = await rpc("portal_enqueue_bot_selection", { p_id: id, p_admin: owner, p_message: messageId, p_key: detail });
      if (count2 === null) return answer(stale);
      if (!count2) return answer("\u0647\u06CC\u0686 \u06AF\u06CC\u0631\u0646\u062F\u0647\u0654 \u0641\u0639\u0627\u0644 \u0648 \u0645\u062A\u0635\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
      await answer("\u0627\u0631\u0633\u0627\u0644 \u062F\u0631 \u0635\u0641 \u0642\u0631\u0627\u0631 \u06AF\u0631\u0641\u062A.");
      await editAnnouncement(owner, messageId, "\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0627\u0646\u062A\u062E\u0627\u0628\u06CC \u062F\u0631 \u0635\u0641 \u0627\u0633\u062A.\n\u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646 " + count2.toLocaleString("fa-IR") + " \u0646\u0641\u0631", statusButtons(id));
      return;
    }
    const identity = await accountForChat(owner);
    if (!identity?.active) return answer("\u0628\u0631\u0627\u06CC \u0627\u0646\u062A\u062E\u0627\u0628 \u06AF\u0631\u0648\u0647\u060C \u0627\u0628\u062A\u062F\u0627 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u0633\u0627\u06CC\u062A \u0631\u0627 \u0628\u0647 \u0631\u0628\u0627\u062A \u0648\u0635\u0644 \u06A9\u0646\u06CC\u062F.");
    if (action === "announce-groups") {
      const offset = Number(detail ?? 0);
      if (!Number.isSafeInteger(offset) || offset < 0 || offset > 5e3) return answer(stale);
      const groups = await query("portal_quiz_student_groups", {
        owner_id: "eq." + identity.id,
        select: "id,name",
        order: "name.asc,id.asc",
        offset: String(offset),
        limit: "9"
      });
      if (!groups.length) return answer("\u06AF\u0631\u0648\u0647 \u0630\u062E\u06CC\u0631\u0647\u200C\u0634\u062F\u0647\u200C\u0627\u06CC \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u0648\u062C\u0648\u062F \u0646\u062F\u0627\u0631\u062F.");
      const rows = groups.slice(0, 8).map((group) => [{ text: group.name, callback_data: ["announce-group", shortId(id), shortId(group.id)].join(":") }]);
      if (groups.length > 8) rows.push([{ text: "\u06AF\u0631\u0648\u0647\u200C\u0647\u0627\u06CC \u0628\u06CC\u0634\u062A\u0631", callback_data: "announce-groups:" + id + ":" + (offset + 8) }]);
      rows.push(abortSelection(id));
      await answer("\u06AF\u0631\u0648\u0647 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
      await editAnnouncement(owner, messageId, "\u0627\u0632 \u0645\u06CC\u0627\u0646 \u06AF\u0631\u0648\u0647\u200C\u0647\u0627\u06CC \u062D\u0633\u0627\u0628 \u062E\u0648\u062F\u060C \u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646 \u067E\u06CC\u0627\u0645 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.", { inline_keyboard: rows });
      return;
    }
    if (!/^[\w-]{22}$/.test(detail ?? "") || !uuidPattern.test(expandId(detail))) return answer(stale);
    try {
      const data = await studentGroups("quiz:group-members", { id: expandId(detail) }, identity.id);
      if (!data.group || !("students" in data.group) || !data.group.students.length) return answer("\u0627\u06CC\u0646 \u06AF\u0631\u0648\u0647 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC \u0641\u0639\u0627\u0644\u06CC \u0646\u062F\u0627\u0631\u062F.");
      await showSelectedPreview(owner, messageId, draft, filter, data.group.students.map((student) => student.username), data.group.name);
      await answer("\u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.");
    } catch (error) {
      if (!(error instanceof PortalError) || ![404, 422].includes(error.status)) throw error;
      await answer(error.status === 404 ? "\u06AF\u0631\u0648\u0647 \u062F\u0631 \u062D\u0633\u0627\u0628 \u0634\u0645\u0627 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F." : error.message);
    }
    return;
  }
  const audience = action.endsWith("-all") ? "all" : "accounts";
  if (action === "announce-all" || action === "announce-accounts") {
    const [draft] = await query("portal_announcements", filter);
    if (!draft) return answer(stale);
    await answer("\u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646 \u0627\u0646\u062A\u062E\u0627\u0628 \u0634\u062F\u0646\u062F.");
    await editAnnouncement(owner, messageId, `\u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646: ${audienceLabel[audience]}

${draft.body}`, {
      inline_keyboard: [[
        { text: "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0631\u0633\u0627\u0644", callback_data: `announce-send-${audience}:${id}` },
        { text: "\u0644\u063A\u0648", callback_data: `announce-cancel:${id}` }
      ]]
    });
    return;
  }
  if (typeof messageId !== "number" || !Number.isSafeInteger(messageId) || messageId <= 0) return answer("\u067E\u06CC\u0627\u0645 \u062A\u0623\u06CC\u06CC\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const count = await rpc("portal_enqueue_announcement", { p_id: id, p_admin: owner, p_message: messageId, p_audience: audience });
  if (count === null) return answer(stale);
  await answer("\u0627\u0631\u0633\u0627\u0644 \u062F\u0631 \u0635\u0641 \u0642\u0631\u0627\u0631 \u06AF\u0631\u0641\u062A.");
  await editAnnouncement(owner, messageId, `\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u0628\u0631\u0627\u06CC \xAB${audienceLabel[audience]}\xBB \u062F\u0631 \u0635\u0641 \u0627\u0631\u0633\u0627\u0644 \u0627\u0633\u062A.

\u062A\u0639\u062F\u0627\u062F \u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646: ${count.toLocaleString("fa-IR")}`, statusButtons(id));
}
function draftFilter(chat, id) {
  return { id: "eq." + id, admin_telegram_id: "eq." + chat, state: "eq.draft", expires_at: "gt." + (/* @__PURE__ */ new Date()).toISOString(), select: "id,body" };
}
async function showSelectedPreview(chat, messageId, draft, filter, selected, group) {
  const recipients = await query("portal_profiles", {
    username: "in.(" + selected.map((name) => '"' + name + '"').join(",") + ")",
    active: "eq.true",
    telegram_id: "not.is.null",
    select: "id,username",
    order: "username.asc"
  });
  if (!recipients.length) throw new PortalError(422, "\u0647\u06CC\u0686 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 \u0645\u062A\u0635\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
  const skipped = selected.length - recipients.length;
  if (!group && skipped) {
    const found = new Set(recipients.map((recipient) => recipient.username));
    const missing = selected.filter((name) => !found.has(name)).slice(0, 5).join("\u060C ");
    throw new PortalError(422, "\u0627\u06CC\u0646 \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u06CC\u0627 \u0645\u062A\u0635\u0644 \u0628\u0647 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0646\u06CC\u0633\u062A\u0646\u062F. " + missing + (skipped > 5 ? "\u060C \u2026" : ""));
  }
  const key = randomUUID().slice(0, 8);
  const [saved] = await write("portal_announcements", "PATCH", { selected_profile_ids: recipients.map((recipient) => recipient.id), selection_key: key }, filter);
  if (!saved) return send(chat, "\u0627\u06CC\u0646 \u067E\u06CC\u0634\u200C\u0646\u0645\u0627\u06CC\u0634 \u062F\u06CC\u06AF\u0631 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  const sample = recipients.slice(0, 2).map((recipient) => recipient.username).join("\u060C ") + (recipients.length > 2 ? "\u060C \u2026" : "");
  const summary = "\u06AF\u06CC\u0631\u0646\u062F\u06AF\u0627\u0646 " + recipients.length.toLocaleString("fa-IR") + " \u0646\u0641\u0631" + (group ? " \u0627\u0632 \u06AF\u0631\u0648\u0647 " + group : "");
  const note = skipped ? "\n" + skipped.toLocaleString("fa-IR") + " \u062D\u0633\u0627\u0628 \u063A\u06CC\u0631\u0645\u062A\u0635\u0644 \u06A9\u0646\u0627\u0631 \u06AF\u0630\u0627\u0634\u062A\u0647 \u0634\u062F." : "";
  await editAnnouncement(chat, messageId, `${summary}
${sample}${note}

${draft.body}`, {
    inline_keyboard: [
      [{ text: "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0627\u0631\u0633\u0627\u0644 \u0641\u0642\u0637 \u0628\u0647 \u0627\u06CC\u0646 \u0627\u0641\u0631\u0627\u062F", callback_data: ["announce-picked", draft.id, key].join(":") }],
      abortSelection(draft.id)
    ]
  });
}
async function deliver({ announcement_id, chat_id, body, attempts }) {
  let result = { state: "sent" };
  try {
    await send(chat_id, body);
  } catch (error) {
    result = { state: "failed" };
    if (error instanceof TelegramDeliveryError && error.status === 403) await recordBotContact(chat_id, false).catch(() => {
    });
    if (error instanceof TelegramDeliveryError && error.status === 429 && attempts < 3) {
      const delay = Number.isFinite(error.retryAfter) ? Math.max(1, error.retryAfter) + 1 : 60;
      result = { state: "pending", available_at: new Date(Date.now() + delay * 1e3).toISOString() };
    }
  }
  await write("portal_announcement_deliveries", "PATCH", result, { announcement_id: `eq.${announcement_id}`, chat_id: `eq.${chat_id}`, state: "eq.sending" });
}
async function deliverQueuedAnnouncements() {
  const deadline = Date.now() + 18e3;
  while (Date.now() < deadline) {
    const batch = await rpc("portal_claim_announcement_deliveries", { p_count: 12 });
    if (!batch.length) break;
    await Promise.allSettled(batch.map(deliver));
    await new Promise((resolve) => setTimeout(resolve, 1050));
  }
  const summaries = await rpc("portal_finish_announcements", {});
  await Promise.allSettled(summaries.map(async ({ announcement_id, admin_telegram_id, message_id, delivered, failed }) => {
    const summary = delivered + failed ? `\u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A.
\u0627\u0631\u0633\u0627\u0644 \u0645\u0648\u0641\u0642: ${delivered.toLocaleString("fa-IR")}
\u0627\u0631\u0633\u0627\u0644 \u0646\u0627\u0645\u0648\u0641\u0642: ${failed.toLocaleString("fa-IR")}` : "\u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u06AF\u0631\u0648\u0647 \u06AF\u06CC\u0631\u0646\u062F\u0647\u200C\u0627\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.";
    if (message_id) await editAnnouncement(admin_telegram_id, message_id, summary, statusButtons(announcement_id)).catch(() => {
    });
    await write("portal_announcement_deliveries", "DELETE", void 0, { announcement_id: `eq.${announcement_id}` });
  }));
}
export {
  announcementInput,
  announcementLabel,
  announcementPrompt,
  announcementStatusLabel,
  decideAnnouncement,
  deliverQueuedAnnouncements,
  openAnnouncement,
  previewAnnouncement,
  showAnnouncementStatus
};
