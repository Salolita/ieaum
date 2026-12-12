import { andazTitle } from "../andaz-courses.js";
import { liveCodeLabel } from "../live-code.js";
import { notesLabel } from "../notes.js";
import { talentTitle } from "../talent/catalog.js";
import { uniLudoLabel } from "../uniludo/service.js";
import { limit, query, rpc, supabase } from "./portal-store.js";
import { telegram } from "./telegram-delivery.js";
const serviceAccessLabel = "\u0627\u0639\u0644\u0627\u0646 \u0648\u0631\u0648\u062F \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627";
const table = "portal_service_access_preferences";
const serviceNames = {
  solver: "\u0646\u0627\u0645\u0631\u0627\u0644\u0628",
  presentation: "\u0627\u0631\u0627\u0626\u0647\u200C\u0637\u0648\u0631\u06CC",
  panel: "\u067E\u0646\u0644 IEAUM",
  quizzes: "\u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627",
  andaz: andazTitle,
  talent: talentTitle,
  livecode: liveCodeLabel,
  notes: notesLabel,
  menchak: uniLudoLabel,
  brandhub: "\u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628"
};
const serviceTarget = (value) => Object.hasOwn(serviceNames, value);
const usageServices = Object.entries(serviceNames).filter(([key]) => key !== "panel" && key !== "brandhub");
async function isEnabled(chat) {
  const [preference] = await query(table, { chat_id: "eq." + chat, select: "enabled", limit: "1" });
  return preference?.enabled ?? true;
}
function recordServiceTime(profileId, target, source, baseline = false) {
  if (target === "panel" || target === "brandhub") return Promise.resolve();
  return rpc("portal_service_time_pulse", {
    p_profile: profileId,
    p_service: target,
    p_source: source,
    p_baseline: baseline
  }, 600).catch(() => void 0);
}
async function notifyServiceAccess(profileId, chat, target) {
  const record = target === "panel" || target === "brandhub" ? Promise.resolve() : rpc("portal_record_service_usage", { p_profile: profileId, p_service: target }).catch(() => {
  });
  await Promise.all([record, deliverServiceNotice(profileId, chat, target)]);
}
async function deliverServiceNotice(profileId, chat, target) {
  if (!chat) return;
  try {
    if (!await isEnabled(chat)) return;
    await limit(`service:opened:${profileId}:${target}`, 1);
    await telegram("sendMessage", { chat_id: chat, text: target === "brandhub" ? "\u0648\u0627\u0631\u062F \xAB\u0628\u0631\u0646\u062F\u0647\u0627\u0628\xBB \u0634\u062F\u06CC\u062F." : `\u0648\u0627\u0631\u062F \u0633\u0631\u0648\u06CC\u0633 \xAB${serviceNames[target]}\xBB \u0634\u062F\u06CC\u062F.` });
  } catch {
  }
}
function noticeMenu(enabled) {
  return {
    text: enabled ? "\u0627\u0639\u0644\u0627\u0646 \u0648\u0631\u0648\u062F \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u0641\u0639\u0627\u0644 \u0627\u0633\u062A." : "\u0627\u0639\u0644\u0627\u0646 \u0648\u0631\u0648\u062F \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0627\u0633\u062A.",
    reply_markup: { inline_keyboard: [[{ text: enabled ? "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u06A9\u0631\u062F\u0646" : "\u0641\u0639\u0627\u0644 \u06A9\u0631\u062F\u0646", callback_data: enabled ? "service-notice:off" : "service-notice:on" }]] }
  };
}
async function showServiceAccessMenu(chat) {
  try {
    await telegram("sendMessage", { chat_id: chat, ...noticeMenu(await isEnabled(chat)) });
  } catch {
    await telegram("sendMessage", { chat_id: chat, text: "\u062A\u0646\u0638\u06CC\u0645 \u0627\u0639\u0644\u0627\u0646 \u0648\u0631\u0648\u062F \u0641\u0639\u0644\u0627\u064B \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." }).catch(() => {
    });
  }
}
async function setServiceAccessPreference(callback) {
  const message = callback.message;
  const id = message?.chat?.id;
  if (message?.chat?.type !== "private" || typeof id !== "number" || !Number.isSafeInteger(id) || id <= 0 || id !== callback.from?.id || typeof callback.id !== "string") return;
  if (callback.data !== "service-notice:on" && callback.data !== "service-notice:off") return;
  const chat = String(id);
  const enabled = callback.data === "service-notice:on";
  const answer = (text) => telegram("answerCallbackQuery", { callback_query_id: callback.id, text }).catch(() => {
  });
  try {
    await limit("service-notice:settings:" + chat, 12);
    await supabase(`/rest/v1/${table}?on_conflict=chat_id`, "POST", { chat_id: chat, enabled }, false, void 0, "resolution=merge-duplicates");
  } catch {
    await answer("\u062A\u0646\u0638\u06CC\u0645 \u0630\u062E\u06CC\u0631\u0647 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F.");
    return;
  }
  await answer("\u062A\u0646\u0638\u06CC\u0645 \u0627\u0639\u0644\u0627\u0646 \u0630\u062E\u06CC\u0631\u0647 \u0634\u062F.");
  const fields = { chat_id: chat, ...noticeMenu(enabled) };
  if (message.message_id) await telegram("editMessageText", { ...fields, message_id: message.message_id }).catch(() => {
  });
  else await telegram("sendMessage", fields);
}
export {
  notifyServiceAccess,
  recordServiceTime,
  serviceAccessLabel,
  serviceTarget,
  setServiceAccessPreference,
  showServiceAccessMenu,
  usageServices
};
