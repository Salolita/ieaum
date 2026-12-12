import { controlCenterPath } from '../../portal/control-center';

export const navigation = [
  {label:'شروع', routes:[['admins','مدیریت ادمین‌ها'],['overview','نمای کلی مدیریت'],['services','فهرست سرویس‌ها'],['usage','نرخ استفاده از سرویس‌ها']]},
  {label:'سایت و کاربران', routes:[['site-content','محتوای سایت و ارتباط با ما'],['comments','دیدگاه‌های عمومی و خصوصی'],
    ['accounts','کاربران و حساب‌ها'],['account-reviews','درخواست‌های عضویت']]},
  {label:'آموزش و کلاس', routes:[['numeralab','نامرالب'],['presentations','ارائه‌طوری'],['live-code','اجرای زنده کد'],
    ['quizzes','مدیریت آزمون‌ها'],['departures','گزارش خروج از جلسه']]},
  {label:'خدمات دانشجویی', routes:[['andaz','انداز برانداز'],['talent','استعدادتو'],['notes','جزوه‌خونه'],['menchak','منچک']]},
  {label:'ارتباط و عملیات', routes:[['telegram','ربات تلگرام و اطلاع‌رسانی'],['telegram.broadcast','اطلاع‌رسانی انتخابی'],['reports','گزارش‌ها و خروجی‌ها'],['health','سلامت سرویس‌ها']]},
] as const;
export type Section = typeof navigation[number]['routes'][number][0];
export const titles = new Map<string,string>(navigation.flatMap(group => group.routes.map(([key,title]) => [key,title])));

export function path(section: Section, filters: Record<string, string> = {}) {
  return controlCenterPath + '?' + new URLSearchParams({ ...filters, section });
}

export const catalog = [
  { name:'سایت و نمایه IEAUM', section:'site-content', href:'/', channel:'وب', detail:'محتوای سایت و تماس‌ها از تنظیمات پلتفرم می‌آیند.' },
  { name:'نامرالب', section:'numeralab', href:'https://numeralab.ieaum.ir/', channel:'وب', detail:'ابزار تمرین محاسبات عددی و درون‌یابی.' },
  { name:'ارائه‌طوری', section:'presentations', href:'/erae-tori/', channel:'وب', detail:'مدیریت ارائه‌ها و گزارش حضور.' },
  { name:'اجرای زنده کد', section:'live-code', href:'https://livecode.ieaum.ir/', channel:'وب', detail:'پایش دسترس‌پذیری رابط و موتور اجرا.' },
  { name:'آزمون‌ها', section:'quizzes', href:'/panel/', channel:'وب', detail:'مدیریت آزمون‌ها، گروه‌ها و دانشجویان.' },
  { name:'انداز برانداز', section:'andaz', href:'/andaz/', channel:'وب', detail:'دروس گذرانده و گزارش واجد شرایط‌ها.' },
  { name:'استعدادتو', section:'talent', href:'/talent/', channel:'وب', detail:'درخواست، مهارت و وضعیت تحویل اعلان.' },
  { name:'جزوه‌خونه', section:'notes', href:'/notes/', channel:'وب و تلگرام', detail:'تنظیم لینک گروه منابع درسی.' },
  { name:'مِنچَک!', section:'menchak', href:'/uni-ludo/', channel:'مینی‌اپ تلگرام', detail:'اتاق‌ها، نتایج و رنکینگ.' },
  { name:'ربات تلگرام', section:'telegram', href:'https://t.me/ieaumbot', channel:'تلگرام', detail:'مخاطبان، اعلان‌ها و عضویت اجباری.' },
] as const;
export const subprofiles = [
  { id:'brand', name:'برند‌هاب', href:'https://brand.ieaum.ir/', detail:'مرجع داخلی هویت بصری با ورود از حساب IEAUM.', source:'دانشنامه و دارایی‌های خصوصی در برند‌هاب هستند.' },
  { id:'club', name:'IEAUM Club', href:'https://t.me/ieaum_club', detail:'کانال اجتماعی و اطلاع‌رسانی IEAUM.', source:'منبع آمار عضویت و حضور برای داشبورد موجود نیست.' },
  { id:'matlab', name:'MATLAB نامرالب', href:'https://numeralab.ieaum.ir/', detail:'نمونه‌کدهای MATLAB در راه‌حل روش‌های عددی نامرالب.', source:'نمونه‌کدها داخل راه‌حل همان روش نمایش داده می‌شوند. سابقهٔ اجرای محاسبه ثبت نمی‌شود.' },
  { id:'economics', name:'ارائهٔ قدیمی اقتصاد کلان', href:'/egtesadkalan/', detail:'مسیر ارائهٔ قدیمی اقتصاد کلان.', source:'گزارش آن از ارائه‌های فعال ارائه‌طوری مستقل است.' },
] as const;
