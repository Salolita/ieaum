import { type ControlActivity, type ControlMetric, type ControlPage, type ControlRange, type ControlRow, type ControlUsage, type ControlServiceTime, type ControlUsageTime } from '../control-center.js';
import { availableRoom } from './erae-owner.js';
import { currentWeek } from './bot-services.js';
import { liveCodeUrl } from '../live-code.js';
import { managementOwner, presenceDay } from './presence.js';
import { digest, PortalError, query, rpc, setting, studentNumber, uuidPattern } from './portal-store.js';
import { usageServices } from './service-access-notices.js';

type Filters = Record<string, string>;
type Input = Record<string, unknown>;
const pageSize = 25;
const roles = { student:'دانشجو', teacher:'استاد' };
const services = { presentation:'ارائه‌طوری', quiz:'آزمون', livecode:'اجرای زنده کد' };
const states: Record<string, string> = {
  approved:'تأییدشده', pending:'در انتظار', rejected:'ردشده', public:'عمومی', private:'خصوصی',
  draft:'پیش‌نویس', sending:'در صف', sent:'ارسال‌شده', failed:'ناموفق', unavailable:'در دسترس نیست',
  uncertain:'نامشخص', open:'باز', matched:'تطبیق‌شده', cancelled:'لغوشده',
  waiting:'در انتظار بازیکن', playing:'در حال بازی', finished:'پایان‌یافته', closed:'بسته',
  ranked:'امتیازی', casual:'دورهمی', skill:'مهارت', course:'درس',
};
const label = (value: string) => states[value] ?? value;
const fullName = (record?: { first_name:string; last_name:string } | null) =>
  record ? [record.first_name, record.last_name].filter(Boolean).join(' ') : null;
const timestamp = new Intl.DateTimeFormat('fa-IR', { timeZone:'Asia/Tehran', dateStyle:'medium', timeStyle:'short' });
export const localStamp = (value?: string | null) => value && Number.isFinite(Date.parse(value)) ? timestamp.format(new Date(value)) : null;
const dayValid = (day: string) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) &&
  new Date(day).toISOString().slice(0, 10) === day;
function shift(day: string, delta: number) {
  const date = new Date(day + 'T00:00:00Z');
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
const rangeDays: Record<ControlRange, number> = { today:1, '7d':7, '30d':30, '90d':90 };
export async function serviceUsage(range: unknown): Promise<ControlUsage> {
  if (typeof range !== 'string' || !Object.hasOwn(rangeDays, range)) throw new PortalError(422,'بازهٔ گزارش معتبر نیست.');
  const {eligible,counts} = await rpc<{eligible:number;counts:Record<string,number>}>('portal_student_service_usage',{
    p_days:rangeDays[range as ControlRange],
  });
  return {eligible,services:usageServices.map(([service,label])=>({service,label,users:counts[service]??0}))};
}
export async function serviceTimeUsage(range: unknown): Promise<ControlUsageTime> {
  const days = range === 'all' ? null : typeof range === 'string' && Object.hasOwn(rangeDays, range)
    ? rangeDays[range as ControlRange] : undefined;
  if (days === undefined) throw new PortalError(422,'بازهٔ گزارش معتبر نیست.');
  const counts = await rpc<Record<string, ControlServiceTime>>('portal_service_time_summary', {p_days:days});
  const empty = {users:0,webSeconds:0,botSeconds:0,estimatedSeconds:0,attendances:0};
  return {services:usageServices.map(([service,label])=>({service,label,...(counts[service]??empty)}))};
}
function rangeFilter(value: unknown, column: string): Filters {
  const days = rangeDays[value as ControlRange];
  if (!Number.isInteger(days)) throw new PortalError(422, 'بازهٔ گزارش معتبر نیست.');
  const day = presenceDay();
  return { and:`(${column}.gte.${shift(day, 1-days)}T00:00:00+03:30,${column}.lt.${shift(day, 1)}T00:00:00+03:30)` };
}
function paginate(input: Input) {
  const page = input.page ?? 1;
  if (typeof page !== 'number' || !Number.isInteger(page) || page < 1 || page > 1000) {
    throw new PortalError(422, 'شمارهٔ صفحه معتبر نیست.');
  }
  return { size:pageSize, limit:String(pageSize + 1), offset:String((page - 1) * pageSize), page };
}

function search(input: Input, fields: string[]): Filters {
  if (input.search === undefined || input.search === '') return {};
  if (typeof input.search !== 'string' || input.search.length > 100) throw new PortalError(422, 'عبارت جست‌وجو معتبر نیست.');
  const term = studentNumber(input.search.normalize('NFKC')).trim().replace(/\s+/gu, ' ');
  if (!term) return {};
  if (!/^[\p{L}\p{M}\p{N}\s._\-\u200c]+$/u.test(term)) throw new PortalError(422, 'برای جست‌وجو نام یا شمارهٔ معتبر وارد کنید.');
  const pattern = (value:string) => JSON.stringify('%' + value.replaceAll('_', '\\_') + '%');
  const parts = term.split(' ');
  const combined = fields.includes('first_name') && parts.length <= 8 ? parts.slice(1).map((_,index) =>
    `and(first_name.ilike.${pattern(parts.slice(0,index+1).join(' '))},last_name.ilike.${pattern(parts.slice(index+1).join(' '))})`) : [];
  return { or:'(' + [...fields.map(key => `${key}.ilike.${pattern(term)}`),...combined].join(',') + ')' };
}

function choice(input: Input, key: string, allowed: readonly string[], column = key): Filters {
  const value = input[key];
  if (value === undefined || value === '') return {};
  if (typeof value !== 'string' || !allowed.includes(value)) throw new PortalError(422, 'فیلتر معتبر نیست.');
  return { [column]:'eq.' + value };
}

async function pageRows<T>(table: string, filters: Filters, input: Input, project: (row: T) => ControlRow): Promise<ControlPage> {
  const { size, limit, offset, page } = paginate(input);
  const rows = await query<T[]>(table, { ...filters, limit, offset });
  return { rows:rows.slice(0, size).map(project), more:rows.length > size && page < 1000 };
}

type ProfileRow = { id:string; username:string; first_name:string; last_name:string; student_number:string | null;
  active:boolean; role:keyof typeof roles; review_status:string; telegram_id:string | null; requested_at:string };

export async function jetonRecipients(term: unknown, id?: string, includeNumbers = true) {
  const searchable = ['username','first_name','last_name',...(includeNumbers ? ['student_number'] : [])];
  const rows = await query<Pick<ProfileRow,'id'|'username'|'first_name'|'last_name'|'student_number'>[]>('portal_profiles',{
    select:'id,' + searchable.join(','), active:'eq.true', review_status:'eq.approved',
    order:'last_name.asc,first_name.asc,id.asc', limit:id?'1':'13',
    ...(id ? {id:'eq.'+id} : search({search:term},searchable)),
  });
  return {rows:rows.slice(0,12).map(row=>({id:row.id,name:fullName(row)??row.username,username:row.username,studentNumber:includeNumbers ? row.student_number : null})),
    more:rows.length>12};
}

export async function accountRows(input: Input, pending: boolean, includeNumbers = true) {
  const ownerTelegram = managementOwner().telegram;
  const searchable = ['username','first_name','last_name',...(includeNumbers ? ['student_number'] : [])];
  return pageRows<ProfileRow>('portal_profiles', {
    select:'id,' + searchable.join(',') + ',active,role,review_status,telegram_id,requested_at',
    order:'requested_at.desc,id.desc', ...search(input,searchable),
    ...choice(input,'role',['student','teacher']),
    ...(pending ? { active:'eq.false', review_status:'eq.pending', ...(input.range ? rangeFilter(input.range,'requested_at') : {}) }
      : { ...choice(input,'active',['true','false']), ...choice(input,'review_status',['approved','pending','rejected']) }),
  }, input, row => ({
    id:row.id, cells:[fullName(row), row.username, includeNumbers ? row.student_number : null, roles[row.role], label(row.review_status),
      row.active ? 'فعال' : 'غیرفعال', row.telegram_id ? 'متصل' : 'جدا', localStamp(row.requested_at)],
    actions:pending ? ['approve','reject'] : row.review_status === 'approved' && row.telegram_id !== ownerTelegram
      ? [row.active ? 'disable' : 'enable'] : [],
  }));
}

export async function comments(input: Input) {
  return pageRows<{ id:string; author_name:string; visibility:string; message:string; admin_reply:string | null; created_at:string }>(
    'portal_site_comments', {
      select:'id,author_name,visibility,message,admin_reply,created_at', order:'created_at.desc,id.desc',
      ...search(input,['author_name','message']), ...choice(input,'visibility',['public','private']),
      ...(input.range ? rangeFilter(input.range,'created_at') : {}),
      ...(input.unanswered === true ? { admin_reply:'is.null' } : {}),
    }, input, row => ({ id:row.id, cells:[row.author_name,label(row.visibility),row.message,row.admin_reply,localStamp(row.created_at)],
      actions:['reply','delete'] }));
}

export function presentations(input: Input) {
  return pageRows<{ id:string; title:string; owner:ProfileRow | null; published:boolean; moderation_disabled:boolean;
    page_count:number; expires_at:string | null }>('erae_rooms', {
    ...availableRoom(), select:'id,title,owner:portal_profiles(first_name,last_name),published,moderation_disabled,page_count,expires_at',
    order:'created_at.desc,id.desc', ...(input.search ? { title:'ilike.' + textPattern(input.search) } : {}),
    ...choice(input,'published',['true','false']), ...choice(input,'moderation_disabled',['true','false']),
  }, input, row => ({ id:row.id, cells:[row.title,fullName(row.owner),row.published?'منتشرشده':'پیش‌نویس',
    row.moderation_disabled?'غیرفعال':'فعال',row.page_count,localStamp(row.expires_at)],
    actions:[...(row.published ? ['participants'] : []), row.moderation_disabled ? 'enable' : 'disable','delete'] }));
}

function textPattern(value: unknown) {
  if (typeof value !== 'string' || value.length > 100 || !/^[\p{L}\p{M}\p{N}\s._\-\u200c]+$/u.test(value)) {
    throw new PortalError(422, 'عبارت جست‌وجو معتبر نیست.');
  }
  return '%' + value.trim().replaceAll('_','\\_') + '%';
}

export function departures(input: Input) {
  const day = input.day ?? presenceDay();
  if (typeof day !== 'string' || !dayValid(day)) throw new PortalError(422,'تاریخ گزارش معتبر نیست.');
  return pageRows<{id:string; attendee_name:string; service:keyof typeof services; session_title:string; created_at:string}>(
    'portal_presence_events', { day:'eq.' + day, mode:'eq.report', select:'id,attendee_name,service,session_title,created_at',
      order:'created_at.desc,id.desc', ...choice(input,'service',['presentation','quiz','livecode']) }, input,
    row => ({ id:row.id, cells:[row.attendee_name,services[row.service],row.session_title,localStamp(row.created_at)] }));
}

export function talent(input: Input) {
  if (input.kind === 'delivery') return pageRows<{id:string; state:string; kind:string; attempts:number; created_at:string}>(
    'portal_talent_deliveries', { select:'id,state,kind,attempts,created_at', order:'created_at.desc,id.desc',
      ...(input.range ? rangeFilter(input.range,'created_at') : {}) },input,row => ({
      id:row.id,cells:[{offer:'پیشنهاد',matched:'تطبیق',relay:'ارسال پیام'}[row.kind] ?? row.kind,label(row.state),row.attempts,localStamp(row.created_at)],
    }));
  if (input.kind === 'skills') return pageRows<{ owner_id:string; topic_id:string; title:string; updated_at:string }>(
    'portal_talent_skills', { select:'owner_id,topic_id,title,updated_at', order:'updated_at.desc,owner_id.asc,topic_id.asc',
      ...(input.range ? rangeFilter(input.range,'updated_at') : {}) },
    input, row => ({ id:digest([row.owner_id,row.topic_id].join(':')), cells:[row.title,localStamp(row.updated_at)] }));
  return pageRows<{id:string; title:string; state:string; kind:string; created_at:string}>('portal_talent_requests',{
    select:'id,title,state,kind,created_at',order:'created_at.desc,id.desc',...search(input,['title']),
    ...choice(input,'state',['open','matched','cancelled']),...(input.range ? rangeFilter(input.range,'created_at') : {}),
  },input,row => ({ id:row.id, cells:[row.title,label(row.kind),label(row.state),localStamp(row.created_at)] }));
}

export function menchak(input: Input) {
  return pageRows<{id:string; title:string; status:string; mode:string; capacity:number; touched_at:string; player_count:number}>(
    'portal_control_center_menchak_rooms',{select:'id,title,status,mode,capacity,touched_at,player_count',
      order:'touched_at.desc,id.desc',...choice(input,'status',['waiting','playing','finished','closed']),
      ...choice(input,'mode',['casual','ranked']),...(input.range ? rangeFilter(input.range,'touched_at') : {})},input,row => ({
      id:row.id,cells:[row.title,label(row.mode),label(row.status),row.player_count,row.capacity,localStamp(row.touched_at)],
    }));
}

export function menchakResults(input: Input) {
  return pageRows<{room_id:string;title:string;points:number;completed_at:string}>(
    'portal_control_center_menchak_results',{
      select:'room_id,title,points,completed_at',order:'completed_at.desc,room_id.asc',
      ...(input.range ? rangeFilter(input.range,'completed_at') : {}),
    },input,row=>({id:row.room_id,cells:[row.title,row.points,localStamp(row.completed_at)]}));
}

export function channels(input: Input) {
  return pageRows<{ chat_id:string; title:string; enabled:boolean }>('portal_required_channels', {
    select:'chat_id,title,enabled',order:'chat_id.asc',
  },input,row => ({ id:digest(row.chat_id),cells:[row.title,row.enabled?'الزامی':'غیرفعال'] }));
}

async function count(table: string, filters: Filters) {
  const key = setting('SUPABASE_SECRET_KEY');
  const response = await fetch(setting('SUPABASE_URL').replace(/\/$/,'') + '/rest/v1/' + table + '?' + new URLSearchParams({ ...filters, limit:'1' }), {
    method:'HEAD', headers:{ apikey:key, Prefer:'count=exact', ...(key.startsWith('eyJ') ? { Authorization:'Bearer ' + key } : {}) },
    signal:AbortSignal.timeout(4200), redirect:'error', cache:'no-store',
  });
  const total = response.headers.get('Content-Range')?.match(/\/(\d+)$/)?.[1];
  if (!response.ok || total === undefined) throw new PortalError(503,'شمارش منبع در دسترس نیست.');
  return Number(total);
}

export async function overview(range: unknown) {
  const date = rangeFilter(range,'created_at');
  const definitions = [
    {key:'account-reviews',label:'درخواست عضویت در انتظار',window:'current', job:count('portal_profiles',{select:'id',review_status:'eq.pending',active:'eq.false'})},
    {key:'comments',label:'دیدگاه بی‌پاسخ در بازه',window:'range',job:count('portal_site_comments',{select:'id',...date,admin_reply:'is.null'})},
    {key:'quizzes',label:'آزمون منتشرشده با مهلت باز',window:'current',job:count('portal_quizzes',{select:'id',published:'eq.true',or:`(deadline_at.is.null,deadline_at.gt.${new Date().toISOString()})`})},
    {key:'talent',label:'درخواست استعدادتو ثبت‌شده در بازه',window:'range',job:count('portal_talent_requests',{select:'id',...date})},
    {key:'telegram',label:'تعداد مخاطبان فعال ربات',window:'current',job:count('portal_bot_contacts',{select:'chat_id',active:'eq.true'})},
    {key:'telegram-inactive',label:'تعداد مخاطبان غیرفعال ربات',window:'current',job:count('portal_bot_contacts',{select:'chat_id',active:'eq.false'})},
  ] as const;
  const results = await Promise.allSettled(definitions.map(item => item.job));
  const metrics: ControlMetric[] = definitions.map(({key,label,window},i) => ({
    key,label,window,value:results[i].status==='fulfilled' ? results[i].value : null,
  }));
  return { metrics, observedAt:new Date().toISOString() };
}

export async function recentActivities(range:unknown) {
  const limit='12';
  const date=rangeFilter(range,'created_at');
  const sourceResults=await Promise.allSettled([
    query<Pick<ProfileRow,'id'|'role'|'first_name'|'last_name'|'requested_at'>[]>('portal_profiles',{
      select:'id,role,first_name,last_name,requested_at',...rangeFilter(range,'requested_at'),order:'requested_at.desc,id.desc',limit,
    }).then(rows=>rows.map(row=>({id:'membership:'+row.id,section:'account-reviews',label:'درخواست‌های عضویت',
      message:'ثبت درخواست حساب '+roles[row.role], actor:fullName(row), at:row.requested_at}))),
    query<{id:string;visibility:string;author_name:string;created_at:string}[]>('portal_site_comments',{
      select:'id,visibility,author_name,created_at',...date,order:'created_at.desc,id.desc',limit,
    }).then(rows=>rows.map(row=>({id:'comment:'+row.id,section:'comments',label:'دیدگاه‌ها',
      message:row.visibility==='private'?'ثبت دیدگاه خصوصی':'ثبت دیدگاه عمومی', actor:row.author_name,at:row.created_at}))),
    query<{id:string;title:string;owner:Pick<ProfileRow,'first_name'|'last_name'>|null;created_at:string}[]>('portal_quizzes',{
      select:'id,title,owner:portal_profiles!portal_quizzes_owner_id_fkey(first_name,last_name),created_at',
      ...date,order:'created_at.desc,id.desc',limit,
    }).then(rows=>rows.map(row=>({id:'quiz:'+row.id,section:'quizzes',label:'مدیریت آزمون‌ها',
      message:'ساخت آزمون «'+row.title+'»',actor:fullName(row.owner),at:row.created_at}))),
    query<{id:string;title:string;created_at:string}[]>('portal_talent_requests',{
      select:'id,title,created_at',...date,order:'created_at.desc,id.desc',limit,
    }).then(rows=>rows.map(row=>({id:'talent:'+row.id,section:'talent',label:'استعدادتو',
      message:'ثبت درخواست یادگیری «'+row.title+'»',at:row.created_at}))),
    query<{chat_id:string;observed_at:string}[]>('portal_bot_contacts',{
      select:'chat_id,observed_at',...rangeFilter(range,'observed_at'),
      active:'eq.false',order:'observed_at.desc,chat_id.desc',limit,
    }).then(rows=>rows.map(row=>({id:'bot:'+digest(row.chat_id),section:'telegram',label:'ربات تلگرام',
      message:'غیرفعال‌شدن مخاطب ربات ثبت شد',at:row.observed_at}))),
  ]);
  const events:ControlActivity[]=sourceResults.flatMap(source=>source.status==='fulfilled'?source.value:[]);
  events.sort((left,right)=>Date.parse(right.at)-Date.parse(left.at)||left.id.localeCompare(right.id));
  return {events:events.slice(0,Number(limit)),partial:sourceResults.some(source=>source.status==='rejected')};
}

export async function telegramStatus() {
  const results = await Promise.allSettled([
    count('portal_profiles',{select:'id',active:'eq.true',telegram_id:'not.is.null'}),
    count('portal_bot_contacts',{select:'chat_id',active:'eq.true'}),
    query<{anchor:string;odd:boolean}[]>('portal_week_schedule',{select:'anchor,odd',id:'eq.1'}),
    query<{birthday_enabled:boolean}[]>('portal_bot_preferences',{select:'birthday_enabled',id:'eq.1'}),
  ]);
  const week = results[2].status==='fulfilled'?results[2].value[0]??null:null;
  return {
    linked:results[0].status==='fulfilled'?results[0].value:null,
    contacts:results[1].status==='fulfilled'?results[1].value:null,
    week,
    currentWeek:week ? currentWeek(week.anchor,week.odd,presenceDay()) : null,
    birthday:results[3].status==='fulfilled'?results[3].value[0]?.birthday_enabled??null:null,
  };
}

export async function announcements(input: Input) {
  const rows = await pageRows<{id:string;state:string;expires_at:string}>('portal_announcements',{
    admin_telegram_id:'eq.'+managementOwner().telegram,select:'id,state,expires_at',order:'expires_at.desc,id.desc',
    ...choice(input,'state',['draft','sending','sent','cancelled']),
  }, input, row => ({ id:row.id,cells:[label(row.state),localStamp(row.expires_at)],actions:['delivery'] }));
  return rows;
}

export function requireId(input: Input) {
  if (typeof input.id !== 'string' || !uuidPattern.test(input.id)) throw new PortalError(422,'شناسه معتبر نیست.');
  return input.id;
}

const serviceProbes = {
  site:'https://ieaum.ir/',
  numeralab:'https://numeralab.ieaum.ir/',
  'live-code':liveCodeUrl + '/',
  brand:'https://brand.ieaum.ir/',
} as const;
export async function serviceHealth(service: unknown) {
  if (typeof service !== 'string' || !Object.hasOwn(serviceProbes,service)) throw new PortalError(422,'این سرویس سیگنال قابل بررسی ندارد.');
  const id = service as keyof typeof serviceProbes;
  const checkedAt = new Date().toISOString();
  const probe = (url:string) => fetch(url,{signal:AbortSignal.timeout(3500),redirect:'manual',cache:'no-store',credentials:'omit'});
  const state = (response:Response) => response.ok ? 'reachable' : response.status >= 500 ? 'unavailable' : 'unknown';
  const frontend = probe(serviceProbes[id]).then(async response => {
    await response.body?.cancel();
    return state(response);
  }).catch(() => 'unknown');
  const backend = id === 'live-code' ? probe(liveCodeUrl+'/api/status').then(async response => {
    if (!response.ok) {
      await response.body?.cancel();
      return { backend:state(response),engine:null };
    }
    const data = await response.json() as { status?:string; engineReady?:boolean };
    return { backend:data.status==='online'?'reachable':data.status==='offline'?'unavailable':'unknown',
      engine:typeof data.engineReady==='boolean'?data.engineReady:data.status==='online'?true:null };
  }).catch(() => ({ backend:'unknown',engine:null })) : { backend:'unknown',engine:null };
  const [ui, status] = await Promise.all([frontend,backend]);
  return { ui,...status,checkedAt };
}
