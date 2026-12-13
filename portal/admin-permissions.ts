export const brandManagePermission = 'brand.content' as const;
type BrandGrant = `brand.${'article'|'source'|'image'|'card'}-base-${string}` | `brand.custom-${string}` | `brand.${'article'|'source'|'image'|'card'|'color'|'part'|'link'}-custom-${string}`;
export const dynamicBrandPermission = (id: string): id is BrandGrant =>
  /^brand\.(?:article|source|image|card)-base-(?!custom-)[a-z0-9][a-z0-9-]{0,62}$/.test(id) ||
  /^brand\.(?:(?:article|source|image|card|color|part|link)-)?custom-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(id);

export const brandHubPermissions = {
  'brand.essence':'هستهٔ هویت', 'brand.ecosystem':'معماری اکوسیستم', 'brand.expression':'بیان برند',
  'brand.products':'محصولات و خدمات', 'brand.strategy':'راهبرد و توسعه', 'brand.documents':'آرشیو اسناد',
  'brand.gallery':'گالری آیوم', 'brand.palette':'پالت رنگ',
} as const;
// A scoped grant carries the checked ancestors, without granting their siblings.
// One path occupies one slot in the existing permissions array.
type BrandPath = `brand.${string}>brand.${string}`;
export const isBrandPath = (id:string): id is BrandPath => id.startsWith('brand.') && id.includes('>brand.');
export type BrandTree = {sections:Record<string,string>;parents:Record<string,string>};
export function brandPath(id:string, tree:BrandTree):string {
  const path = [id];
  while (dynamicBrandPermission(id) && Object.hasOwn(tree.sections,id)) {
    if (id.startsWith('brand.custom-')) return path.join('>');
    const parent = tree.parents[id];
    if (!parent || path.includes(parent)) return '';
    path.unshift(parent);
    if (Object.hasOwn(brandHubPermissions,parent) || parent==='brand.links') return path.join('>');
    id = parent;
  }
  return '';
}

// Legacy individual grants are shown under their parent and upgraded on next save.
// An already scoped grant must never silently follow an item to another section.
export function currentBrandGrant(grant:string, tree:BrandTree):string {
  if (!isBrandPath(grant)) return dynamicBrandPermission(grant) ? brandPath(grant,tree) : grant;
  const leaf = grant.slice(grant.lastIndexOf('>')+1);
  return grant===brandPath(leaf,tree) ? grant : '';
}

export const brandHubSections = (grants: readonly string[]) =>
  Object.keys(brandHubPermissions).filter(right=>grants.includes(right)).map(right=>right.slice('brand.'.length));

export const sitePermissions = {
  ...brandHubPermissions,
  [brandManagePermission]:'مدیریت همهٔ محتوای برندهاب',
  overview:'نمای کلی و آخرین فعالیت‌ها', services:'فهرست سرویس‌ها', usage:'نرخ استفادهٔ سرویس‌ها',
  'site-content':'مشاهدهٔ محتوای سایت', 'site-content.edit':'ویرایش محتوای سایت و تماس‌ها',
  comments:'خواندن دیدگاه‌ها', 'comments.edit':'پاسخ و حذف دیدگاه‌ها',
  accounts:'فهرست کاربران و حساب‌ها', 'accounts.edit':'فعال و غیرفعال‌کردن حساب‌ها',
  'account-reviews':'فهرست درخواست‌های عضویت', 'account-reviews.edit':'تأیید یا رد درخواست‌های عضویت',
  numeralab:'نامرالب', presentations:'ارائه‌ها و فهرست حاضران', 'presentations.edit':'مدیریت ارائه‌ها و حاضران',
  'live-code':'وضعیت اجرای زنده کد', quizzes:'مشاهدهٔ آزمون‌ها', 'quizzes.create':'تعریف پیش‌نویس آزمون',
  'quizzes.edit':'ویرایش، انتشار، حذف و بازنشانی آزمون‌ها', departures:'گزارش خروج از جلسه',
  andaz:'گزارش انداز برانداز', talent:'مشاهدهٔ استعدادتو', 'talent.edit':'افزودن موضوع استعداد و علاقه',
  notes:'مشاهدهٔ تنظیمات جزوه‌خونه', 'notes.edit':'ویرایش لینک جزوه‌خونه', menchak:'جلسات، نتایج و رنکینگ منچک',
  telegram:'وضعیت ربات و ارسال‌ها', reports:'گزارش‌ها و خروجی‌ها', health:'سلامت سرویس‌ها',
  'telegram.broadcast':'ارسال اطلاع‌رسانی به دانشجویان انتخابی',
  'legacy.rooms':'مدیریت IEAUM · ارائه‌ها', 'legacy.rooms.edit':'مدیریت IEAUM · تغییر و حذف ارائه‌ها',
  'legacy.report':'مدیریت IEAUM · گزارش خروج', 'legacy.andaz':'مدیریت IEAUM · انداز برانداز',
  'legacy.quizzes':'مدیریت IEAUM · آزمون‌ها',
  'jetons.add':'افزایش ژتون', 'jetons.remove':'کاهش ژتون',
} as const;
export type SitePermission = keyof typeof sitePermissions | BrandGrant | BrandPath;
export const botPermissions = {
  broadcast:'ارسال اطلاع‌رسانی', delivery:'وضعیت اطلاع‌رسانی', accounts:'فهرست حساب‌ها',
  accountsCsv:'خروجی CSV اعضا', accountEdit:'تغییر و حذف حساب‌ها', reviews:'مدیریت درخواست‌های عضویت',
  channels:'تنظیم عضویت اجباری', birthday:'تنظیم تبریک تولد', week:'تنظیم هفتهٔ زوج و فرد',
  presence:'تنظیم اعلان خروج از جلسه', notes:'تنظیم پیام، عنوان و لینک جزوه‌خونه',
  jetonsAdd:'افزایش ژتون', jetonsRemove:'کاهش ژتون',
} as const;
export type BotPermission = keyof typeof botPermissions;
export type AdminChannel = 'site' | 'bot';

export function hasSitePermission(grants: readonly string[], right: SitePermission) {
  return grants.includes(right) || (!right.endsWith('.edit') && !right.endsWith('.create') &&
    (grants.includes(right + '.edit') || right === 'quizzes' && grants.includes('quizzes.create')));
}

export function canOpenDashboard(grants: readonly string[]) {
  return grants.some(right => !right.startsWith('legacy.') && !right.startsWith('jetons.') && !right.startsWith('brand.'));
}

export type AdminAccess = { authorized: true; owner?: false; permissions?: SitePermission[]; brandHub?: string };
export type AdminGrant = { subject:string; channel:AdminChannel; permissions:string[]; revision:string; name?:string };
