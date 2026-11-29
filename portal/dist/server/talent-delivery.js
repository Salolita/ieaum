import { rpc } from "./portal-store.js";
import { telegram, TelegramDeliveryError } from "./telegram-delivery.js";
import { interestLevels, learningFocus } from "../talent/model.js";
const botButton = (request, text) => ({ text, callback_data: "tal:chat:" + request });
async function deliver(job) {
  const finish = (p_result, p_delay = 0) => rpc("portal_talent_finish", { p_id: job.id, p_lease: job.lease, p_result, p_delay });
  let text;
  let keyboard;
  if (job.kind === "offer") {
    const level = interestLevels.find((item) => item.id === job.level)?.label ?? "\u0645\u0634\u062E\u0635 \u0646\u0634\u062F\u0647";
    const focus = learningFocus.find((item) => item.id === job.focus)?.label ?? "\u06CC\u0627\u062F\u06AF\u06CC\u0631\u06CC \u0648 \u062A\u0645\u0631\u06CC\u0646";
    text = `\u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648

\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u062F\u06AF\u06CC\u0631\u06CC \xAB${job.title}\xBB
\u0646\u0648\u0639 \u06A9\u0645\u06A9: ${focus}
\u0633\u0637\u062D \u0641\u0639\u0644\u06CC: ${level}

\u0627\u06AF\u0631 \u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u06CC\u062F \u06A9\u0645\u06A9 \u06A9\u0646\u06CC\u062F\u060C \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0631\u0627 \u0628\u067E\u0630\u06CC\u0631\u06CC\u062F.`;
    keyboard = [[{ text: "\u0642\u0628\u0648\u0644 \u0645\u06CC\u200C\u06A9\u0646\u0645", callback_data: "tal:yes:" + job.id }, { text: "\u0631\u062F \u062F\u0631\u062E\u0648\u0627\u0633\u062A", callback_data: "tal:no:" + job.id }]];
  } else if (job.kind === "relay") {
    text = `\u067E\u06CC\u0627\u0645 \u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648 \u062F\u0631\u0628\u0627\u0631\u0647\u0654 \xAB${job.title}\xBB

${job.body}`;
    keyboard = [[botButton(job.request_id, "\u067E\u0627\u0633\u062E \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0631\u0628\u0627\u062A")]];
  } else {
    text = `\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u062F\u06AF\u06CC\u0631\u06CC \xAB${job.title}\xBB \u067E\u0630\u06CC\u0631\u0641\u062A\u0647 \u0634\u062F. \u0645\u06CC\u200C\u062A\u0648\u0627\u0646\u06CC\u062F \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u0631\u0627 \u0634\u0631\u0648\u0639 \u06A9\u0646\u06CC\u062F.`;
    keyboard = [[botButton(job.request_id, "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u0627\u0632 \u0637\u0631\u06CC\u0642 \u0631\u0628\u0627\u062A")]];
    const peer = await telegram("getChat", { chat_id: job.other_chat }).catch(() => null);
    if (peer?.type === "private" && String(peer.id) === job.other_chat && /^[a-zA-Z][a-zA-Z0-9_]{3,31}$/.test(peer.username ?? "")) {
      keyboard.unshift([{ text: "\u0634\u0631\u0648\u0639 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u062F\u0631 \u062A\u0644\u06AF\u0631\u0627\u0645", url: "https://t.me/" + peer.username }]);
    }
  }
  try {
    await telegram("sendMessage", {
      chat_id: job.chat,
      text,
      reply_markup: { inline_keyboard: keyboard },
      protect_content: true,
      link_preview_options: { is_disabled: true }
    });
  } catch (failure) {
    if (failure instanceof TelegramDeliveryError && failure.rejected) {
      if (failure.status === 403 || failure.status === 400) return finish("unavailable");
      if ((failure.status === 429 || failure.status >= 500) && job.attempts < 6) {
        return finish("pending", failure.retryAfter ?? 30 * 2 ** (job.attempts - 1));
      }
      return finish("failed");
    }
    return finish("uncertain");
  }
  return finish("sent");
}
async function deliverTalentNotices() {
  const jobs = await rpc("portal_talent_claim", {});
  const results = await Promise.allSettled(jobs.map(deliver));
  return { processed: results.filter((outcome) => outcome.status === "fulfilled").length };
}
export {
  deliverTalentNotices
};
