import { PortalError } from "./portal-store.js";
function persianName(value, label, name) {
  const cleaned = value.trim();
  if (!cleaned) throw new PortalError(422, `${label} \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.`, name);
  if (cleaned.length > 80) throw new PortalError(422, `${label} \u0628\u0627\u06CC\u062F \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F8\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0627\u0634\u062F.`, name);
  if (!/^[آاأإبپتثجچحخدذرزژسشصضطظعغفقکكگلمنوهۀیيىؤئءـ\u064B-\u0655]+(?:[ \u200c]+[آاأإبپتثجچحخدذرزژسشصضطظعغفقکكگلمنوهۀیيىؤئءـ\u064B-\u0655]+)*$/u.test(cleaned) || !/\p{L}/u.test(cleaned.replaceAll("\u0640", ""))) throw new PortalError(422, `${label} \u0631\u0627 \u0628\u0627 \u062D\u0631\u0648\u0641 \u0641\u0627\u0631\u0633\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.`, name);
  return cleaned;
}
export {
  persianName
};
