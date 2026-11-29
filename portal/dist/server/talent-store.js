import { knownTitle, normalizeTopic, talentTopicsById } from "../talent/catalog.js";
import { interestLevels, learningFocus, skillLevels } from "../talent/model.js";
import { currentProfile, field, limit, PortalError, reply, rpc, uuidPattern } from "./portal-store.js";
function text(input, name, label, max, required = false) {
  const value = field(input, name).trim();
  if (required && !value || [...value].length > max) {
    throw new PortalError(422, `\xAB${label}\xBB \u0631\u0627 \u062F\u0631\u0633\u062A \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F (\u062D\u062F\u0627\u06A9\u062B\u0631 ${max} \u0646\u0648\u06CC\u0633\u0647).`);
  }
  if (/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\r\n\t\u200c]/g, ""))) {
    throw new PortalError(422, `\xAB${label}\xBB \u0646\u0648\u06CC\u0633\u0647\u0654 \u0646\u0627\u0645\u0639\u062A\u0628\u0631 \u062F\u0627\u0631\u062F.`);
  }
  return value;
}
function url(input, name, label) {
  const value = text(input, name, label, 500);
  if (!value) return "";
  try {
    const parsed = new URL(value);
    if (["https:", "http:"].includes(parsed.protocol) && !parsed.username && !parsed.password && parsed.href.length <= 1200 && /^https?:\/\//i.test(value)) return parsed.href;
  } catch {
  }
  throw new PortalError(422, `\u0628\u0631\u0627\u06CC \xAB${label}\xBB \u0646\u0634\u0627\u0646\u06CC \u06A9\u0627\u0645\u0644 \u0628\u0627 http \u06CC\u0627 https \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.`);
}
function details(input, writingTalent) {
  const level = field(input, "level");
  if (!(writingTalent ? skillLevels : interestLevels).some((item) => item.id === level)) throw new PortalError(422, "\u0633\u0637\u062D \u0631\u0627 \u0627\u0632 \u0641\u0647\u0631\u0633\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
  if (!writingTalent) {
    const focus = field(input, "focus");
    if (!learningFocus.some((item) => item.id === focus)) throw new PortalError(422, "\u0646\u0648\u0639 \u06A9\u0645\u06A9 \u0631\u0627 \u0627\u0632 \u0641\u0647\u0631\u0633\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
    return {
      level,
      focus,
      goal: text(input, "goal", "\u0647\u062F\u0641 \u06CC\u0627\u062F\u06AF\u06CC\u0631\u06CC", 160, true),
      need: text(input, "need", "\u062A\u0648\u0636\u06CC\u062D \u0646\u06CC\u0627\u0632", 600, true),
      preference: text(input, "preference", "\u0632\u0645\u0627\u0646 \u06CC\u0627 \u0634\u06CC\u0648\u0647\u0654 \u0647\u0645\u0627\u0647\u0646\u06AF\u06CC", 220, true)
    };
  }
  const duration = input.duration;
  const unit = field(input, "unit");
  if (typeof duration !== "number" || !Number.isInteger(duration) || duration < 0 || (unit === "month" ? duration > 960 : unit === "year" ? duration > 80 : true)) throw new PortalError(422, "\u0645\u062F\u062A \u062A\u062C\u0631\u0628\u0647 \u0631\u0627 \u0628\u0647 \u0645\u0627\u0647 \u06CC\u0627 \u0633\u0627\u0644 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  return {
    level,
    duration,
    unit,
    experience: text(input, "experience", "\u062A\u0648\u0636\u06CC\u062D \u062A\u062C\u0631\u0628\u0647", 600, true),
    portfolio: url(input, "portfolio", "\u0646\u0645\u0648\u0646\u0647\u200C\u06A9\u0627\u0631"),
    resume: url(input, "resume", "\u0631\u0632\u0648\u0645\u0647")
  };
}
function validatedItems(items, writingTalent) {
  if (!Array.isArray(items) || !items.length || items.length > 12) throw new PortalError(422, "\u062F\u0631 \u0647\u0631 \u0646\u0648\u0628\u062A \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F2 \u0645\u0648\u0636\u0648\u0639 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
  const keys = /* @__PURE__ */ new Set();
  return items.flatMap((value) => {
    if (!value || typeof value !== "object" || Array.isArray(value)) throw new PortalError(422, "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u0648\u0636\u0648\u0639 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const item = value;
    const declared = field(item, "topic");
    let topic = talentTopicsById.get(declared);
    if (declared && !topic || writingTalent && !topic) throw new PortalError(422, "\u0645\u0648\u0636\u0648\u0639 \u0631\u0627 \u0627\u0632 \u0641\u0647\u0631\u0633\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
    const kind = topic?.kind ?? field(item, "kind");
    if (kind !== "course" && kind !== "skill") throw new PortalError(422, "\u062F\u0633\u062A\u0647\u0654 \u0645\u0648\u0636\u0648\u0639 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const original = topic?.title ?? text(item, "title", "\u0639\u0646\u0648\u0627\u0646 \u0645\u0648\u0636\u0648\u0639", 120, true);
    topic ??= knownTitle(original, kind);
    const normalized = normalizeTopic(original);
    if (!/[\p{L}\p{N}]/u.test(normalized)) throw new PortalError(422, "\u0639\u0646\u0648\u0627\u0646 \u0645\u0648\u0636\u0648\u0639 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const key = topic?.id ?? `manual:${kind}:${normalized}`;
    if ([...key].length > 180) throw new PortalError(422, "\u0639\u0646\u0648\u0627\u0646 \u0645\u0648\u0636\u0648\u0639 \u0631\u0627 \u06A9\u0648\u062A\u0627\u0647\u200C\u062A\u0631 \u06A9\u0646\u06CC\u062F.");
    if (keys.has(key)) return [];
    keys.add(key);
    return [{ key, topic: topic?.id ?? null, title: topic?.title ?? original, kind, details: details(item, writingTalent) }];
  });
}
async function talentAction(request, action, input) {
  const account = await currentProfile(request);
  if (!account) throw new PortalError(401, "\u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 IEAUM \u0634\u0648\u06CC\u062F.");
  if (account.role !== "student") throw new PortalError(403, "\u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.");
  const operation = action.slice("talent:".length);
  let result;
  if (operation !== "get") {
    const id = field(input, "id");
    const items = operation === "save" || operation === "interest" ? validatedItems(input.items, operation === "save") : operation === "cancel" && uuidPattern.test(id) || operation === "remove" && talentTopicsById.has(id) ? { id } : null;
    if (!items) throw new PortalError(422, "\u0639\u0645\u0644\u06CC\u0627\u062A \u06CC\u0627 \u0645\u0648\u0636\u0648\u0639 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    await limit("talent:write:" + account.id, 60);
    result = await rpc("portal_talent_change", { p_owner: account.id, p_action: operation, p_items: items });
    if (result === "limit") throw new PortalError(422, "\u0628\u0647 \u0633\u0642\u0641 \u062B\u0628\u062A \u0631\u0633\u06CC\u062F\u0647\u200C\u0627\u06CC\u062F. \u0645\u0648\u0627\u0631\u062F \u0628\u0644\u0627\u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0631\u0627 \u062D\u0630\u0641 \u06CC\u0627 \u0644\u063A\u0648 \u06A9\u0646\u06CC\u062F.");
    if (result === "missing") throw new PortalError(409, "\u0627\u06CC\u0646 \u0645\u0648\u0631\u062F \u062F\u06CC\u06AF\u0631 \u062F\u0631 \u0648\u0636\u0639\u06CC\u062A \u0642\u0627\u0628\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0646\u06CC\u0633\u062A.");
    if (result !== "ok" && result !== "existing") throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0645\u0648\u0631\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const data = await rpc("portal_talent_dashboard", { p_owner: account.id });
  if (!data) throw new PortalError(403, "\u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0641\u0639\u0627\u0644 \u0627\u0633\u062A.");
  return reply({ data, existing: result === "existing" });
}
export {
  talentAction
};
