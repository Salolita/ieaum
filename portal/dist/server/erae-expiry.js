import { query, reply, rpc, write } from "./portal-store.js";
import { telegram } from "./telegram-delivery.js";
async function deliverPresentationExpiry(request) {
  const key = /^Bearer ([a-f0-9-]{72})$/.exec(request.headers.get("authorization") ?? "")?.[1];
  if (request.method !== "POST" || !key || !await rpc("portal_valid_week_worker", { p_key: key }).catch(() => false)) {
    return reply({ error: "Unauthorized" }, 401);
  }
  const notices = await rpc("erae_claim_expiry_notices", {});
  const results = await Promise.allSettled(notices.map(async (notice) => {
    const warning = notice.kind === "warning";
    const [owner] = await query("portal_profiles", {
      id: "eq." + notice.owner_id,
      active: "eq.true",
      select: "telegram_id",
      limit: "1"
    });
    const current = !warning || (await query("erae_rooms", {
      id: "eq." + notice.room_id,
      expires_at: "eq." + notice.expires_at,
      select: "id",
      limit: "1"
    })).length > 0;
    if (owner?.telegram_id && current) await telegram("sendMessage", {
      chat_id: owner.telegram_id,
      text: warning ? `\u0627\u0631\u0627\u0626\u0647\u0654 \xAB${notice.title}\xBB \u062A\u0627 \u06F3 \u0633\u0627\u0639\u062A \u0622\u06CC\u0646\u062F\u0647 \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062D\u0630\u0641 \u0645\u06CC\u200C\u0634\u0648\u062F.

\u0628\u0631\u0627\u06CC \u062A\u0645\u062F\u06CC\u062F \u0632\u0645\u0627\u0646 \u0646\u06AF\u0647\u062F\u0627\u0631\u06CC \u0628\u0647\u200C\u0645\u062F\u062A \u06F3 \u0631\u0648\u0632\u060C \u0627\u0632 \u062F\u06A9\u0645\u0647\u0654 \u0632\u06CC\u0631 \u0648\u0627\u0631\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u0631\u0627\u0626\u0647 \u0634\u0648\u06CC\u062F.` : `\u0627\u0631\u0627\u0626\u0647\u0654 \xAB${notice.title}\xBB \u0628\u0647\u200C\u0635\u0648\u0631\u062A \u062E\u0648\u062F\u06A9\u0627\u0631 \u062D\u0630\u0641 \u0634\u062F.`,
      ...warning ? { reply_markup: { inline_keyboard: [[{
        text: "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0648 \u062A\u0645\u062F\u06CC\u062F \u0627\u0631\u0627\u0626\u0647",
        url: "https://ieaum.ir/erae-tori/?edit=" + notice.room_id
      }]] } } : {}
    });
    await write("erae_expiry_notices", "PATCH", { sent: true }, {
      room_id: "eq." + notice.room_id,
      expires_at: "eq." + notice.expires_at,
      kind: "eq." + notice.kind
    });
    return Boolean(owner?.telegram_id && current);
  }));
  return reply({ sent: results.filter((result) => result.status === "fulfilled" && result.value).length });
}
export {
  deliverPresentationExpiry
};
