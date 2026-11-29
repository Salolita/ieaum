import {andazCategories, courses} from '../andaz-courses.js';

export const talentTitle = 'استعدادتو';
export const talentPath = '/talent/';
export const talentLoginPath = '/panel/?next=talent';
export const talentChatPrefix = 'talchat_';
export type TopicKind = 'course' | 'skill';
export type Topic = {id: string; title: string; category: string; kind: TopicKind};
const skillGroups = [
  ['art','موسیقی و هنر',[['guitar','گیتار'],['piano','پیانو'],['audio-edit','تدوین صدا'],['painting','نقاشی'],['photography','عکاسی']]],
  ['health','سلامت و پزشکی',[['first-aid','کمک‌های اولیه'],['health-basics','مبانی سلامت'],['nutrition','اصول تغذیه'],['medical-terms','اصطلاحات پزشکی']]],
  ['language','زبان',[['english','زبان انگلیسی'],['german','زبان آلمانی'],['french','زبان فرانسوی'],['arabic','زبان عربی'],['translation','ترجمه']]],
  ['software','برنامه‌نویسی',[['python','پایتون'],['javascript','جاوااسکریپت'],['web','توسعهٔ وب'],['sql','پایگاه داده و SQL'],['git','گیت و گیت‌هاب']]],
  ['data','تحلیل داده',[['excel','اکسل'],['visualization','مصورسازی داده'],['power-bi','پاور بی‌آی'],['statistics','تحلیل آماری'],['data-cleaning','پاک‌سازی داده']]],
  ['design','طراحی',[['figma','فیگما'],['ui-ux','طراحی رابط و تجربهٔ کاربری'],['graphic','طراحی گرافیک'],['cad','نقشه‌کشی CAD']]],
  ['content','تولید محتوا',[['copywriting','نویسندگی محتوا'],['video','تدوین ویدئو'],['podcast','تولید پادکست'],['social-media','مدیریت محتوای شبکه‌های اجتماعی']]],
  ['engineering','مهندسی و صنعت',[['quality','کنترل کیفیت آماری'],['lean','تولید ناب'],['simulation','شبیه‌سازی فرایند'],['maintenance','نگهداری و تعمیرات'],['supply-chain','زنجیرهٔ تأمین']]],
  ['management','مدیریت',[['project','مدیریت پروژه'],['planning','برنامه‌ریزی پروژه با MSP'],['team','مدیریت تیم'],['process','مدیریت فرایند']]],
  ['business','کسب‌وکار',[['marketing','بازاریابی'],['market-research','تحقیقات بازار'],['finance','مدیریت مالی کسب‌وکار'],['business-model','بوم مدل کسب‌وکار']]],
  ['personal','مهارت‌های فردی',[['public-speaking','فن بیان و سخنرانی'],['negotiation','مذاکره'],['time','مدیریت زمان'],['study','روش‌های مطالعه'],['resume','رزومه‌نویسی']]],
] as const;

export const topicGroups = {
  course: andazCategories.map(({id,title}) => ({id,title})),
  skill: skillGroups.map(([id,title]) => ({id,title})),
};
export const talentTopics: Topic[] = [
  ...courses.map(({id,title,category}): Topic => ({id:'course:'+id,title,category,kind:'course'})),
  ...skillGroups.flatMap(([category,,topics]) => topics.map(([id,title]): Topic => ({id:'skill:'+id,title,category,kind:'skill'}))),
];
export const talentTopicsById = new Map(talentTopics.map(topic => [topic.id,topic]));
export function normalizeTopic(value: string) {
  return value.normalize('NFKC').toLowerCase().replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[۰-۹٠-٩]/g, digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660)))
    .replace(/[\s\u200c\u200d\u0640\u064b-\u065f]+/g,'');
}
export function knownTitle(value: string, kind: TopicKind) {
  const normalized = normalizeTopic(value);
  const matches = talentTopics.filter(topic => topic.kind === kind && normalizeTopic(topic.title) === normalized);
  return matches.length === 1 ? matches[0] : undefined;
}
