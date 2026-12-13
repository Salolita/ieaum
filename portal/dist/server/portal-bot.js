import { adminBotMessage, adminBotCallback, adminsLabel } from "./admin-bot.js";
import { botGrants } from "./admin-grants.js";
import { equalSecret, limit, PortalError, query, readBody, reply, setting, uuidPattern } from "./portal-store.js";
import { admins, decideReview, notifyMembershipLogin, pendingReviews, reviewStatusText } from "./account-review.js";
import { telegram } from "./telegram-delivery.js";
import { liveCodeContactUrl, liveCodeLabel, liveCodeOffline, liveCodeOnline, liveCodeUrl } from "../live-code.js";
import { issueLoginLink, issueResetCode } from "./portal-entry.js";
import { announcementInput, announcementLabel, announcementPrompt, announcementStatusLabel, decideAnnouncement, openAnnouncement, showAnnouncementStatus } from "./admin-announcements.js";
import { askWeekTime, legacyUsersLabel, listAccounts, sendAccountsCsv, manageListedUser, noticesLabel, setCustomWeekTime, setWeekAnchor, setWeekSubscription, showCurrentWeek, todayWeekLabel, usersLabel, weekLabel, weekMenu, weekPrompt, weekSettingsLabel, weekTimePrompt } from "./bot-services.js";
import { accountForChat, handleAccountCallback, handleAccountReason, profileLabel, showProfile, statusMessage } from "./account-actions.js";
import { handlePresentationCallback, handlePresentationEdit, myPresentationsLabel, presentationMenu, showPresentations } from "./erae-bot.js";
import { presenceMenu, presenceMenuLabel, updatePresence } from "./site-management.js";
import { ownerTelegram } from "./presence.js";
import { notesLabel, notesMenu, openNotesSettings, saveNotesLink } from "./notes-bot.js";
import { recordBotContact } from "./bot-contacts.js";
import { channelCallback, channelMenu, channelsLabel, handleChannelReply, handleSharedChannel, requireMembership } from "./required-channels.js";
import { birthdayLabel, birthdayMenu, birthdayPrompt, handleBirthdayCallback, saveBirthdayTemplate } from "./bot-features.js";
import { roomIdPattern, uniLudoLabel, uniLudoUrl } from "../uniludo/service.js";
import { andazCallback, openAndaz } from "./andaz-bot.js";
import { andazTitle } from "../andaz-courses.js";
import { talentChatPrefix, talentTitle } from "../talent/catalog.js";
import { handleTalentReply, openTalent, openTalentChat, talentCallback } from "./talent-bot.js";
import { serviceAccessLabel, setServiceAccessPreference, showServiceAccessMenu } from "./service-access-notices.js";
import { jetonBotCallback, jetonBotReply, openJetonBotMenu } from "./manual-jetons.js";
import { cancelBotPrompt, cancelledBotPrompt, clearBotAccountList, isBotCancel, isBotWorkflow, isNativeCancel, validBotMessageId } from "./bot-cancel.js";
const labels = {
  home: "\u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644",
  solver: "\u0646\u0627\u0645\u0631\u0627\u0644\u0628",
  quizzes: "\u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627",
  student: "\u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648",
  teacher: "\u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0627\u0633\u062A\u0627\u062F",
  status: "\u0648\u0636\u0639\u06CC\u062A \u062D\u0633\u0627\u0628 \u0648 \u0627\u062A\u0635\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645",
  about: "\u062F\u0631\u0628\u0627\u0631\u0647 \u0645\u0627",
  sizing: andazTitle,
  talent: talentTitle,
  requests: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0646\u0627\u0645",
  reset: "\u0641\u0631\u0627\u0645\u0648\u0634\u06CC \u0631\u0645\u0632 \u0639\u0628\u0648\u0631",
  services: "\u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627",
  presentation: "\u0627\u0631\u0627\u0626\u0647\u200C\u0637\u0648\u0631\u06CC",
  back: "\u0645\u0646\u0648\u06CC \u0627\u0635\u0644\u06CC"
};
const replyKeyboard = (rows) => ({
  keyboard: rows.map((row) => row.map((text) => ({ text }))),
  resize_keyboard: true,
  is_persistent: true,
  one_time_keyboard: false
});
const link = (text, url) => ({ text, url });
const miniApp = (text, params) => ({
  text,
  web_app: { url: new URL("/account/?" + params, "https://ieaum.ir").href }
});
function keyboard(chat, hasAccount, grants) {
  const rows = [[labels.home, labels.services], [labels.quizzes, profileLabel], [noticesLabel, labels.about]];
  if (!hasAccount) rows.push([labels.student, labels.teacher]);
  const legacy = admins().includes(chat);
  const adminItems = [
    ...legacy || grants.includes("reviews") ? [labels.requests] : [],
    ...legacy || grants.some((right) => ["accounts", "accountsCsv", "accountEdit"].includes(right)) ? [usersLabel] : []
  ];
  if (adminItems.length) rows.push(adminItems);
  if (legacy || grants.includes("channels")) rows.push([channelsLabel]);
  if (chat === ownerTelegram) rows.push([adminsLabel]);
  if (grants.some((right) => ["jetonsAdd", "jetonsRemove"].includes(right))) rows.push(["\u0645\u062F\u06CC\u0631\u06CC\u062A \u0698\u062A\u0648\u0646\u200C\u0647\u0627"]);
  return replyKeyboard(rows);
}
async function sendReset(chat) {
  const account = await accountForChat(chat);
  if (!account?.active) {
    await telegram("sendMessage", { chat_id: chat, text: "\u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0645\u0632\u060C \u0627\u0632 \u062A\u0644\u06AF\u0631\u0627\u0645\u06CC \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F \u06A9\u0647 \u0628\u0647 \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 IEAUM \u0645\u062A\u0635\u0644 \u0627\u0633\u062A." });
    return;
  }
  const code = await issueResetCode(account.id, chat);
  await telegram("sendMessage", {
    chat_id: chat,
    text: "\u0628\u0631\u0627\u06CC \u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u062C\u062F\u06CC\u062F\u060C \u0641\u0631\u0645 \u0628\u0627\u0632\u06CC\u0627\u0628\u06CC \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F. \u062F\u06A9\u0645\u0647 \u062A\u0627 \u06F1\u06F0 \u062F\u0642\u06CC\u0642\u0647 \u0645\u0639\u062A\u0628\u0631 \u0627\u0633\u062A.",
    reply_markup: { inline_keyboard: [[miniApp("\u062A\u0639\u06CC\u06CC\u0646 \u0631\u0645\u0632 \u062C\u062F\u06CC\u062F", "mode=reset&code=" + code)]] }
  });
}
async function refreshPortalMenu(chat, hasAccount) {
  return telegram("sendMessage", {
    chat_id: chat,
    text: "\u0627\u0632 \u0645\u0646\u0648 \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u0648\u0627\u0631\u062F \u0633\u0627\u06CC\u062A \u0634\u0648\u06CC\u062F \u06CC\u0627 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.",
    reply_markup: keyboard(chat, hasAccount, await botGrants(chat))
  });
}
async function returnToMenu(chat) {
  await refreshPortalMenu(chat, Boolean(await accountForChat(chat)));
}
async function telegramWebhook(request) {
  if (!equalSecret(request.headers.get("x-telegram-bot-api-secret-token") ?? "", setting("TELEGRAM_WEBHOOK_SECRET"))) {
    throw new PortalError(403, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const update = await readBody(request);
  if (update.my_chat_member) {
    const membership = update.my_chat_member;
    const chat2 = membership.chat;
    const status = membership.new_chat_member?.status;
    if (chat2?.type === "private" && typeof chat2.id === "number" && Number.isSafeInteger(chat2.id) && chat2.id > 0 && (status === "member" || status === "kicked")) {
      await recordBotContact(chat2.id, status === "member", membership.date);
    }
    return reply({ ok: true });
  }
  if (update.callback_query) {
    const callback = update.callback_query;
    const channel = callback.message?.chat;
    const data = callback.data;
    if (channel?.type === "private" && channel.id === callback.from?.id && typeof callback.id === "string" && typeof data === "string") {
      const chat2 = String(channel.id);
      const messageId = callback.message?.message_id;
      if (isBotCancel(data) || isNativeCancel(data)) {
        await limit("bot-cancel:" + chat2, 25);
        const promptId = data.startsWith("bot:cancel:") ? Number(data.slice("bot:cancel:".length)) : messageId;
        if (isBotCancel(data) && validBotMessageId(promptId) && validBotMessageId(messageId) && promptId <= messageId) {
          await cancelBotPrompt(chat2, promptId);
        }
        if (data.startsWith("acct:")) {
          await handleAccountCallback(callback, refreshPortalMenu, sendReset);
          await clearBotAccountList(chat2);
        } else if (data.startsWith("announce-")) {
          await decideAnnouncement(callback);
        } else {
          if (data === "bot:cancel" && callback.message?.text?.startsWith("\u0628\u0631\u0627\u06CC \u0645\u062F\u06CC\u0631\u06CC\u062A \u062D\u0633\u0627\u0628\u060C \u0634\u0645\u0627\u0631\u0647\u0654 \u0631\u062F\u06CC\u0641")) await clearBotAccountList(chat2);
          await telegram("answerCallbackQuery", { callback_query_id: callback.id, text: "\u0644\u063A\u0648 \u0634\u062F." }).catch(() => {
          });
          if (validBotMessageId(messageId)) await telegram("editMessageReplyMarkup", {
            chat_id: chat2,
            message_id: messageId,
            reply_markup: { inline_keyboard: [] }
          }).catch(() => {
          });
        }
        await returnToMenu(chat2);
        return reply({ ok: true });
      }
      if (isBotWorkflow(data) && await cancelledBotPrompt(chat2, messageId)) {
        await telegram("answerCallbackQuery", { callback_query_id: callback.id, text: "\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A." }).catch(() => {
        });
        return reply({ ok: true });
      }
    }
    if (typeof callback.data === "string" && callback.data.startsWith("rights:")) {
      await adminBotCallback(callback);
      return reply({ ok: true });
    }
    if (typeof callback.data === "string" && callback.data.startsWith("membership:")) {
      try {
        await channelCallback(callback, async (chat2) => refreshPortalMenu(chat2, Boolean(await accountForChat(chat2))));
      } catch (error) {
        if (!(error instanceof PortalError) || error.status !== 429) throw error;
      }
      return reply({ ok: true });
    }
    if (channel?.type === "private" && channel.id === callback.from?.id && typeof callback.id === "string" && !await requireMembership(String(channel.id), admins().includes(String(channel.id)))) {
      await telegram("answerCallbackQuery", { callback_query_id: callback.id }).catch(() => {
      });
      return reply({ ok: true });
    }
    const rights = channel?.type === "private" && channel.id === callback.from?.id ? await botGrants(String(channel.id)) : [];
    if (typeof callback.data === "string" && /^presence:(on|off|telegram|report)$/.test(callback.data)) {
      if (channel?.type === "private" && (String(channel.id) === ownerTelegram || rights.includes("presence")) && channel.id === callback.from?.id && typeof callback.id === "string") {
        await telegram("answerCallbackQuery", { callback_query_id: callback.id });
        await updatePresence(String(channel.id), callback.data.slice("presence:".length), callback.message?.message_id);
      }
    } else if (typeof callback.data === "string" && callback.data.startsWith("andaz:")) {
      await andazCallback(callback).catch(async () => {
        const chat2 = callback.message?.chat;
        if (chat2?.type === "private" && chat2.id === callback.from?.id) {
          await telegram("sendMessage", { chat_id: chat2.id, text: "\u062F\u0631\u06CC\u0627\u0641\u062A \u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0627\u0646\u062F\u0627\u0632 \u0628\u0631\u0627\u0646\u062F\u0627\u0632 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646." }).catch(() => {
          });
        }
      });
    } else if (typeof callback.data === "string" && callback.data.startsWith("tal:")) await talentCallback(callback);
    else if (callback.data === "service-notice:on" || callback.data === "service-notice:off") await setServiceAccessPreference(callback);
    else if (typeof callback.data === "string" && callback.data.startsWith("jeton:")) await jetonBotCallback(callback);
    else if (callback.data === "notes:link" || callback.data === "notes:message" || callback.data === "notes:title") await openNotesSettings(callback);
    else if (callback.data === "accounts:csv") {
      if (channel?.type === "private" && Number.isSafeInteger(channel.id) && channel.id === callback.from?.id && typeof callback.id === "string") {
        const chat2 = String(channel.id);
        const allowed = admins().includes(chat2) || rights.includes("accountsCsv");
        await telegram("answerCallbackQuery", { callback_query_id: callback.id, ...allowed ? {} : { text: "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A." } });
        if (allowed) await sendAccountsCsv(chat2).catch((error) => telegram("sendMessage", { chat_id: chat2, text: error instanceof PortalError ? error.message : "\u0627\u0631\u0633\u0627\u0644 \u0641\u0627\u06CC\u0644 \u0627\u0639\u0636\u0627 \u0645\u0645\u06A9\u0646 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." }));
      }
    } else if (typeof callback.data === "string" && callback.data.startsWith("acct:")) await handleAccountCallback(callback, refreshPortalMenu, sendReset);
    else if (typeof callback.data === "string" && callback.data.startsWith("birthday:")) await handleBirthdayCallback(callback);
    else if (typeof callback.data === "string" && callback.data.startsWith("erae:")) await handlePresentationCallback(callback);
    else if (typeof callback.data === "string" && /^week:(on|off|fri|sat|custom)$/.test(callback.data)) {
      const chat2 = callback.message?.chat;
      if (chat2?.type === "private" && Number.isSafeInteger(chat2.id) && chat2.id === callback.from?.id && typeof callback.id === "string") {
        const recipient = String(chat2.id);
        await telegram("answerCallbackQuery", { callback_query_id: callback.id });
        if (callback.data === "week:custom") await askWeekTime(recipient);
        else {
          const schedule = callback.data === "week:fri" ? { weekday: 5, minute_of_day: 1260 } : callback.data === "week:sat" ? { weekday: 6, minute_of_day: 360 } : void 0;
          await setWeekSubscription(recipient, callback.data !== "week:off", schedule);
          await weekMenu(recipient);
        }
      }
    } else if (typeof callback.data === "string" && callback.data.startsWith("announce-")) await decideAnnouncement(callback);
    else await decideReview(callback);
    return reply({ ok: true });
  }
  const message = update.message;
  if (message?.chat?.type !== "private" || !message.from || typeof message.from.id !== "number" || !Number.isSafeInteger(message.from.id) || message.from.id <= 0 || message.chat.id !== message.from.id) return reply({ ok: true });
  const chat = String(message.from.id);
  const text = typeof message.text === "string" ? message.text.trim() : "";
  const [command, input] = text.split(/\s+/, 2);
  const send = (text2, reply_markup) => telegram("sendMessage", { chat_id: chat, text: text2, reply_markup, link_preview_options: { is_disabled: true } });
  try {
    await recordBotContact(chat, true, message.date).catch(() => {
    });
    const isAdmin = admins().includes(chat);
    const rights = isAdmin ? [] : await botGrants(chat);
    const can = (right) => isAdmin || rights.includes(right);
    const canSetPresence = chat === ownerTelegram || rights.includes("presence");
    if (can("channels") && message.chat_shared) {
      await limit(`telegram:${chat}`, 25);
      await handleSharedChannel(chat, message.chat_shared, async () => {
        await refreshPortalMenu(chat, Boolean(await accountForChat(chat)));
      });
      return reply({ ok: true });
    }
    const replied = message.reply_to_message?.from?.is_bot === true ? message.reply_to_message : void 0;
    if (isAdmin && (text === announcementLabel || command === "/announce")) {
      await limit(`telegram:${chat}`, 25);
      await openAnnouncement(chat);
      return reply({ ok: true });
    }
    if (!text) return reply({ ok: true });
    await limit(`telegram:${chat}`, 25);
    if (text === labels.back || text === "\u0644\u063A\u0648" || command === "/cancel") {
      await cancelBotPrompt(chat, message.message_id);
      if (can("accountEdit")) await clearBotAccountList(chat);
      if (can("broadcast")) await announcementInput(chat, message.message_id, "/cancel");
      await returnToMenu(chat);
      return reply({ ok: true });
    }
    if (!await requireMembership(chat, isAdmin || chat === ownerTelegram)) return reply({ ok: true });
    if (replied && await cancelledBotPrompt(chat, replied.message_id)) {
      await send("\u0627\u06CC\u0646 \u0645\u0631\u062D\u0644\u0647 \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A. \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u0627\u0632 \u0645\u0646\u0648\u06CC \u0627\u0635\u0644\u06CC \u062F\u0648\u0628\u0627\u0631\u0647 \u0622\u063A\u0627\u0632 \u06A9\u0646\u06CC\u062F.");
      return reply({ ok: true });
    }
    if (await adminBotMessage(chat, text, replied?.text)) return reply({ ok: true });
    if (!isAdmin && rights.includes("broadcast") && (text === announcementLabel || command === "/announce")) {
      await openAnnouncement(chat);
      return reply({ ok: true });
    }
    if ((rights.includes("jetonsAdd") || rights.includes("jetonsRemove")) && (text === "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0698\u062A\u0648\u0646\u200C\u0647\u0627" || command === "/jetons")) {
      await openJetonBotMenu(chat);
      return reply({ ok: true });
    }
    if (replied && await jetonBotReply(chat, text, replied.text)) return reply({ ok: true });
    if (replied && await handleTalentReply(chat, text, replied)) return reply({ ok: true });
    if (replied && await saveNotesLink(chat, replied.text, text)) return reply({ ok: true });
    if (can("delivery") && (text === announcementStatusLabel || command === "/announcement_status")) {
      await showAnnouncementStatus(chat);
      return reply({ ok: true });
    }
    if (can("channels") && (text === channelsLabel || command === "/channels")) {
      await channelMenu(chat);
      return reply({ ok: true });
    }
    if (replied && await handleChannelReply(chat, replied.text, text)) return reply({ ok: true });
    if (can("birthday") && (text === birthdayLabel || command === "/birthday")) {
      await birthdayMenu(chat);
      return reply({ ok: true });
    }
    if (can("birthday") && replied?.text === birthdayPrompt) {
      await saveBirthdayTemplate(chat, text);
      return reply({ ok: true });
    }
    if (message.reply_to_message?.from?.is_bot && await handleAccountReason(chat, message.reply_to_message.text, text)) return reply({ ok: true });
    if (message.reply_to_message?.from?.is_bot && await handlePresentationEdit(chat, message.reply_to_message.text, text)) return reply({ ok: true });
    if (message.reply_to_message?.from?.is_bot && message.reply_to_message.text === weekTimePrompt) {
      await setCustomWeekTime(chat, text);
      return reply({ ok: true });
    }
    if (text === myPresentationsLabel || command === "/presentations") {
      await showPresentations(chat);
      return reply({ ok: true });
    }
    if (canSetPresence && (text === presenceMenuLabel || command === "/presence")) {
      await presenceMenu(chat);
      return reply({ ok: true });
    }
    if ((can("accounts") || can("accountsCsv") || can("accountEdit")) && (text === usersLabel || text === legacyUsersLabel || command === "/users")) {
      if (can("accounts") || can("accountEdit")) await listAccounts(chat);
      else await sendAccountsCsv(chat);
      return reply({ ok: true });
    }
    if (can("accountEdit") && /^\d{1,8}$/.test(text.replace(/[۰-۹٠-٩]/g, "0"))) {
      await manageListedUser(chat, text);
      return reply({ ok: true });
    }
    if (can("week") && (text === weekSettingsLabel || command === "/week_settings")) {
      await send(weekPrompt, { force_reply: true });
      return reply({ ok: true });
    }
    if (can("week") && message.reply_to_message?.from?.is_bot && message.reply_to_message.text === weekPrompt) {
      await setWeekAnchor(chat, text);
      return reply({ ok: true });
    }
    if (text === weekLabel || command === "/week") {
      await weekMenu(chat);
      return reply({ ok: true });
    }
    if (text === noticesLabel) {
      const rows = [[weekLabel, todayWeekLabel], [serviceAccessLabel]];
      const announcements = [...can("broadcast") ? [announcementLabel] : [], ...can("delivery") ? [announcementStatusLabel] : []];
      const schedules = [...can("week") ? [weekSettingsLabel] : [], ...can("birthday") ? [birthdayLabel] : []];
      if (announcements.length) rows.push(announcements);
      if (schedules.length) rows.push(schedules);
      if (canSetPresence) rows.push([presenceMenuLabel]);
      rows.push([labels.back]);
      await send("\u0646\u0648\u0639 \u0627\u0639\u0644\u0627\u0646 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.", replyKeyboard(rows));
      return reply({ ok: true });
    }
    if (text === serviceAccessLabel) {
      await showServiceAccessMenu(chat);
      return reply({ ok: true });
    }
    if (text === todayWeekLabel) {
      await showCurrentWeek(chat);
      return reply({ ok: true });
    }
    if (can("broadcast") && text !== labels.back && await announcementInput(chat, message.message_id, text, replied?.text === announcementPrompt ? replied.message_id : void 0)) return reply({ ok: true });
    if (text === notesLabel || text === "\u062C\u0632\u0648\u0627\u062A" || command === "/notes") {
      await notesMenu(chat);
      return reply({ ok: true });
    }
    const [account] = await query("portal_profiles", {
      telegram_id: `eq.${chat}`,
      select: "id,active,review_status,role",
      limit: "1"
    });
    const menu = keyboard(chat, Boolean(account), rights);
    const login = async (target, linkAccount = false) => {
      if (command === "/start") await refreshPortalMenu(chat, Boolean(account)).catch(() => {
      });
      if (account?.review_status === "pending" && !linkAccount) await notifyMembershipLogin(account.id).catch(() => {
      });
      if (account?.active && !linkAccount) {
        const button2 = target === "solver" ? "\u0648\u0631\u0648\u062F \u0628\u0647 \u0646\u0627\u0645\u0631\u0627\u0644\u0628" : labels.home;
        const url = await issueLoginLink(account.id, chat, target);
        await send("\u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F \u06A9\u0644\u06CC\u06A9 \u0646\u0645\u0627\u06CC\u06CC\u062F.", { inline_keyboard: [[link(button2, url)]] });
        return;
      }
      if (account && !account.active) {
        await send(account.review_status === "approved" ? "\u062D\u0633\u0627\u0628 \u062F\u0631 \u062D\u0627\u0644 \u062D\u0627\u0636\u0631 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : reviewStatusText[account.review_status], menu);
        return;
      }
      const route = target === "solver" ? setting("PORTAL_ORIGIN") : "https://ieaum.ir/panel/";
      const button = link("\u0648\u0631\u0648\u062F", route);
      await send("\u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F \u06A9\u0644\u06CC\u06A9 \u0646\u0645\u0627\u06CC\u06CC\u062F.", { inline_keyboard: [[linkAccount ? miniApp("\u0627\u062A\u0635\u0627\u0644 \u062D\u0633\u0627\u0628 \u062A\u0644\u06AF\u0631\u0627\u0645", "mode=link&to=panel") : button]] });
    };
    const signup = async (role) => {
      if (account) {
        await send("\u0642\u0628\u0644\u0627\u064B \u062D\u0633\u0627\u0628 IEAUM \u0633\u0627\u062E\u062A\u0647\u200C\u0627\u06CC\u062F. \u0627\u0632 \u06AF\u0632\u06CC\u0646\u0647\u0654 \u0648\u0631\u0648\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.", menu);
        return;
      }
      if (command === "/start") await refreshPortalMenu(chat, false).catch(() => {
      });
      await send("\u0641\u0631\u0645 \u0633\u0627\u062E\u062A \u062D\u0633\u0627\u0628 \u0631\u0627 \u062F\u0631 \u0645\u06CC\u0646\u06CC\u200C\u0627\u067E \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F.", { inline_keyboard: [[miniApp(labels[role], "role=" + role)]] });
    };
    if (can("reviews") && (command === "/requests" || text === labels.requests || text === "\u062F\u0639\u0648\u062A \u062F\u0627\u0646\u0634\u062C\u0648" || command === "/student")) {
      await pendingReviews(chat);
    } else if (command === "/start" && input === "signup") {
      if (account) await send("\u0642\u0628\u0644\u0627\u064B \u062D\u0633\u0627\u0628 IEAUM \u0633\u0627\u062E\u062A\u0647\u200C\u0627\u06CC\u062F. \u0627\u0632 \u06AF\u0632\u06CC\u0646\u0647\u0654 \u0648\u0631\u0648\u062F \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u06A9\u0646\u06CC\u062F.", menu);
      else {
        await refreshPortalMenu(chat, false).catch(() => {
        });
        await send("\u0646\u0648\u0639 \u062D\u0633\u0627\u0628 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F \u062A\u0627 \u0641\u0631\u0645 \u0645\u0633\u062A\u0642\u06CC\u0645 \u062F\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0627\u0632 \u0634\u0648\u062F.", {
          inline_keyboard: [[miniApp(labels.student, "role=student")], [miniApp(labels.teacher, "role=teacher")]]
        });
      }
    } else if (text === labels.teacher || text === "\u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u062D\u0633\u0627\u0628 \u0627\u0633\u062A\u0627\u062F" || text === "\u062F\u0639\u0648\u062A \u0627\u0633\u062A\u0627\u062F" || command === "/teacher" || command === "/start" && input === "teacher") {
      await signup("teacher");
    } else if (text === labels.student || command === "/start" && input === "student") {
      await signup("student");
    } else if (text === labels.home || text === "\u0648\u0631\u0648\u062F \u0628\u0647 \u0633\u0627\u06CC\u062A" || command === "/site" || command === "/start" && input === "home") {
      await login("panel");
    } else if (text === labels.services || command === "/services") {
      await send("\u06CC\u06A9 \u0633\u0631\u0648\u06CC\u0633 \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.", replyKeyboard([[labels.solver, labels.presentation], [labels.sizing, labels.talent], [liveCodeLabel, notesLabel], [uniLudoLabel, labels.back]]));
    } else if (text === uniLudoLabel || text === "\u0645\u0646\u0686 \u0635\u0646\u0627\u06CC\u0639" || command === "/uniludo" || command === "/start" && (input === "uniludo" || input?.startsWith("uniludo_") && roomIdPattern.test(input.slice(8)))) {
      if (account?.active) {
        const invited = command === "/start" && input?.startsWith("uniludo_");
        const url = invited ? uniLudoUrl + "?room=" + input.slice(8) : uniLudoUrl;
        await send(invited ? "\u0628\u0631\u0627\u06CC \u0648\u0631\u0648\u062F \u0628\u0647 \u062C\u0644\u0633\u0647\u0654 \u0628\u0627\u0632\u06CC\u060C \u062F\u0639\u0648\u062A \u0631\u0627 \u062A\u0623\u06CC\u06CC\u062F \u0648 \u0645\u06CC\u0646\u06CC\u200C\u0627\u067E \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F." : `\u0645\u06CC\u0646\u06CC\u200C\u0627\u067E ${uniLudoLabel} \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F.`, {
          inline_keyboard: [[{ text: invited ? "\u062A\u0623\u06CC\u06CC\u062F \u0648 \u0648\u0631\u0648\u062F \u0628\u0647 \u062C\u0644\u0633\u0647" : "\u0628\u0627\u0632 \u06A9\u0631\u062F\u0646 " + uniLudoLabel, web_app: { url } }]]
        });
      } else {
        await send("\u0628\u0631\u0627\u06CC \u0628\u0627\u0632\u06CC\u060C \u062D\u0633\u0627\u0628 \u0641\u0639\u0627\u0644 IEAUM \u0631\u0627 \u0628\u0647 \u0647\u0645\u06CC\u0646 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u062A\u0635\u0644 \u06A9\u0646\u06CC\u062F.", {
          inline_keyboard: [
            [miniApp("\u0648\u0631\u0648\u062F \u0648 \u0627\u062A\u0635\u0627\u0644 \u062D\u0633\u0627\u0628", "mode=link&to=panel")],
            [miniApp(labels.student, "role=student"), miniApp(labels.teacher, "role=teacher")]
          ]
        });
      }
    } else if (text === liveCodeLabel) {
      if (await liveCodeOnline()) await send(liveCodeLabel, { inline_keyboard: [[link("\u0648\u0631\u0648\u062F \u0628\u0647 \u0627\u062C\u0631\u0627\u06CC \u0632\u0646\u062F\u0647 \u06A9\u062F", liveCodeUrl)]] });
      else await telegram("sendMessage", {
        chat_id: chat,
        parse_mode: "HTML",
        text: `${liveCodeOffline}

\u0628\u0631\u0627\u06CC \u0641\u0639\u0627\u0644\u200C\u0633\u0627\u0632\u06CC \u0627\u06CC\u0646 \u0628\u062E\u0634 \u0628\u0627 <a href="${liveCodeContactUrl}">\u0645\u062F\u06CC\u0631</a> \u0647\u0645\u0627\u0647\u0646\u06AF \u06A9\u0646\u06CC\u062F.`,
        link_preview_options: { is_disabled: true }
      });
    } else if (text === labels.presentation || command === "/presentation" || command === "/start" && input === "presentation") {
      if (command === "/start") await refreshPortalMenu(chat, Boolean(account)).catch(() => {
      });
      await presentationMenu(chat, account);
    } else if ([labels.solver, "\u0646\u0627\u0645\u0631\u0627\u0644\u064E\u0628"].includes(text) || command === "/numralab" || command === "/start" && input === "solver") {
      await login("solver");
    } else if (chat === ownerTelegram && account?.active && (text === labels.quizzes || command === "/quizzes")) {
      const panel = new URL(await issueLoginLink(account.id, chat, "panel"));
      panel.searchParams.set("quizzes", "manage");
      await send("\u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627 \u062F\u0631 \u067E\u0646\u0644 IEAUM \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A.", { inline_keyboard: [[link("\u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627", panel.href)]] });
    } else if ([labels.quizzes, "\u0648\u0631\u0648\u062F \u0628\u0647 \u067E\u0646\u0644"].includes(text) || ["/panel", "/quizzes"].includes(command) || command === "/start" && input === "login") {
      await login("panel");
    } else if (text === labels.reset || command === "/reset" || command === "/start" && input === "reset") {
      if (command === "/start") await refreshPortalMenu(chat, Boolean(account)).catch(() => {
      });
      await sendReset(chat);
    } else if (text === labels.sizing || command === "/start" && input === "andaz") {
      await openAndaz(chat);
    } else if (command === "/start" && input?.startsWith(talentChatPrefix)) {
      const id = input.slice(talentChatPrefix.length);
      if (!uuidPattern.test(id) || !await openTalentChat(chat, id)) await send("\u0627\u06CC\u0646 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    } else if (text === labels.talent || command === "/talent" || command === "/start" && input === "talent") {
      await openTalent(chat, account);
    } else if (text === labels.about || text === "\u0631\u0627\u0647\u0646\u0645\u0627" || command === "/about") {
      await send("\u062F\u0633\u062A\u06CC\u0627\u0631 \u0645\u0647\u0646\u062F\u0633\u0627\u0646 \u0635\u0646\u0627\u06CC\u0639 \u062F\u0627\u0646\u0634\u06AF\u0627\u0647 \u0622\u0632\u0627\u062F \u0645\u0634\u0647\u062F", { inline_keyboard: [[link("\u0648\u0631\u0648\u062F \u0628\u0647 \u06A9\u0627\u0646\u0627\u0644 \u062A\u0644\u06AF\u0631\u0627\u0645", "https://t.me/ieaum_club")]] });
    } else if (text === profileLabel || command === "/profile") {
      const profile = await accountForChat(chat);
      if (profile) await showProfile(chat, profile, miniApp("", "mode=profile").web_app.url);
      else await send("\u0647\u0646\u0648\u0632 \u062D\u0633\u0627\u0628\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u062A\u0635\u0644 \u0646\u06CC\u0633\u062A.", { inline_keyboard: [
        [miniApp("\u0648\u0631\u0648\u062F \u0648 \u0627\u062A\u0635\u0627\u0644 \u062D\u0633\u0627\u0628", "mode=link&to=panel")],
        [miniApp(labels.student, "role=student"), miniApp(labels.teacher, "role=teacher")]
      ] });
    } else if (command === "/status" || text === labels.status || command === "/start" && input === "link") {
      if (!account) await login("panel", true);
      else {
        if (command === "/start") await refreshPortalMenu(chat, true).catch(() => {
        });
        const profile = await accountForChat(chat);
        if (profile) await send(statusMessage(profile));
      }
    } else if (command === "/id" || text === "\u0634\u0646\u0627\u0633\u0647\u0654 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0645\u0646") {
      await send(`\u0634\u0646\u0627\u0633\u0647\u0654 \u0639\u062F\u062F\u06CC \u062A\u0644\u06AF\u0631\u0627\u0645 \u0634\u0645\u0627: ${chat}`, menu);
    } else {
      await send("\u0628\u0647 \u0631\u0628\u0627\u062A \u062F\u0633\u062A\u06CC\u0627\u0631 \u0645\u0647\u0646\u062F\u0633\u0627\u0646 \u0635\u0646\u0627\u06CC\u0639 \u062E\u0648\u0634 \u0622\u0645\u062F\u06CC\u062F.", menu);
    }
  } catch (error) {
    if (error instanceof PortalError && error.status === 429) await send(error.message);
    else throw error;
  }
  return reply({ ok: true });
}
function eligibleStudent(number) {
  return /^[0-9]{6,20}$/.test(number) && number.startsWith(setting("STUDENT_NUMBER_PREFIX"));
}
export {
  eligibleStudent,
  refreshPortalMenu,
  telegramWebhook
};
