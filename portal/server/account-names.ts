import { PortalError } from './portal-store.js';

export function persianName(value: string, label: string, name: string) {
  const cleaned = value.trim();
  if (!cleaned) throw new PortalError(422, `${label} را وارد کنید.`, name);
  if (cleaned.length > 80) throw new PortalError(422, `${label} باید حداکثر ۸۰ نویسه باشد.`, name);
  if (!/^[آاأإبپتثجچحخدذرزژسشصضطظعغفقکكگلمنوهۀیيىؤئءـ\u064B-\u0655]+(?:[ \u200c]+[آاأإبپتثجچحخدذرزژسشصضطظعغفقکكگلمنوهۀیيىؤئءـ\u064B-\u0655]+)*$/u.test(cleaned)
    || !/\p{L}/u.test(cleaned.replaceAll('ـ', ''))) throw new PortalError(422, `${label} را با حروف فارسی وارد کنید.`, name);
  return cleaned;
}
