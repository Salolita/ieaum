import {knownTitle, normalizeTopic, talentTopicsById} from '../talent/catalog.js';
import {interestLevels, learningFocus, skillLevels, type TalentDashboard} from '../talent/model.js';
import {currentProfile, field, limit, PortalError, reply, rpc, uuidPattern} from './portal-store.js';

function text(input: Record<string,unknown>, name: string, label: string, max: number, required = false) {
  const value = field(input,name).trim();
  if ((required && !value) || [...value].length>max) {
    throw new PortalError(422,`«${label}» را درست وارد کنید (حداکثر ${max} نویسه).`);
  }
  if (/[\p{Cc}\p{Cf}]/u.test(value.replace(/[\r\n\t\u200c]/g,''))) {
    throw new PortalError(422,`«${label}» نویسهٔ نامعتبر دارد.`);
  }
  return value;
}

function url(input: Record<string,unknown>, name: string, label: string) {
  const value = text(input,name,label,500);
  if (!value) return '';
  try {
    const parsed = new URL(value);
    if (['https:','http:'].includes(parsed.protocol) && !parsed.username && !parsed.password
      && parsed.href.length<=1200 && /^https?:\/\//i.test(value)) return parsed.href;
  } catch { /* The same validation message applies to invalid URLs. */ }
  throw new PortalError(422,`برای «${label}» نشانی کامل با http یا https وارد کنید.`);
}

function details(input:Record<string,unknown>, writingTalent:boolean) {
  const level = field(input,'level');
  if (!(writingTalent ? skillLevels : interestLevels).some(item=>item.id===level)) throw new PortalError(422,'سطح را از فهرست انتخاب کنید.');
  if (!writingTalent) {
    const focus=field(input,'focus');
    if (!learningFocus.some(item=>item.id===focus)) throw new PortalError(422,'نوع کمک را از فهرست انتخاب کنید.');
    return {level,focus,goal:text(input,'goal','هدف یادگیری',160,true),
      need:text(input,'need','توضیح نیاز',600,true), preference:text(input,'preference','زمان یا شیوهٔ هماهنگی',220,true)};
  }
  const duration = input.duration;
  const unit = field(input,'unit');
  if (typeof duration !== 'number' || !Number.isInteger(duration) || duration<0 ||
    (unit==='month' ? duration>960 : unit==='year' ? duration>80 : true)) throw new PortalError(422,'مدت تجربه را به ماه یا سال وارد کنید.');
  return {level, duration,unit,experience:text(input,'experience','توضیح تجربه',600,true),
    portfolio:url(input,'portfolio','نمونه‌کار'), resume:url(input,'resume','رزومه')};
}

function validatedItems(items:unknown, writingTalent:boolean) {
  if (!Array.isArray(items) || !items.length || items.length>12) throw new PortalError(422,'در هر نوبت بین ۱ تا ۱۲ موضوع انتخاب کنید.');
  const keys = new Set<string>();
  return items.flatMap((value:unknown)=>{
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PortalError(422,'اطلاعات موضوع معتبر نیست.');
    const item=value as Record<string,unknown>;
    const declared=field(item,'topic');
    let topic=talentTopicsById.get(declared);
    if ((declared && !topic) || (writingTalent && !topic)) throw new PortalError(422,'موضوع را از فهرست انتخاب کنید.');
    const kind=topic?.kind ?? field(item,'kind');
    if (kind!=='course' && kind!=='skill') throw new PortalError(422,'دستهٔ موضوع معتبر نیست.');
    const original=topic?.title ?? text(item,'title','عنوان موضوع',120,true);
    topic ??= knownTitle(original,kind);
    const normalized=normalizeTopic(original);
    if (!/[\p{L}\p{N}]/u.test(normalized)) throw new PortalError(422,'عنوان موضوع معتبر نیست.');
    const key=topic?.id ?? `manual:${kind}:${normalized}`;
    if ([...key].length>180) throw new PortalError(422,'عنوان موضوع را کوتاه‌تر کنید.');
    if (keys.has(key)) return [];
    keys.add(key);
    return [{key,topic:topic?.id ?? null,title:topic?.title ?? original,kind,details:details(item,writingTalent)}];
  });
}

export async function talentAction(request: Request, action: string, input: Record<string,unknown>) {
  const account=await currentProfile(request);
  if (!account) throw new PortalError(401,'ابتدا وارد حساب IEAUM شوید.');
  if (account.role!=='student') throw new PortalError(403,'استعدادتو برای حساب دانشجویی فعال است.');
  const operation=action.slice('talent:'.length);
  let result: string | undefined;
  if (operation!=='get') {
    const id=field(input,'id');
    const items=operation==='save' || operation==='interest'
      ? validatedItems(input.items,operation==='save')
      : (operation==='cancel' && uuidPattern.test(id) || operation==='remove' && talentTopicsById.has(id)) ? {id} : null;
    if (!items) throw new PortalError(422,'عملیات یا موضوع معتبر نیست.');
    await limit('talent:write:'+account.id,60);
    result=await rpc<string>('portal_talent_change',{p_owner:account.id,p_action:operation,p_items:items});
    if (result==='limit') throw new PortalError(422,'به سقف ثبت رسیده‌اید. موارد بلااستفاده را حذف یا لغو کنید.');
    if (result==='missing') throw new PortalError(409,'این مورد دیگر در وضعیت قابل تغییر نیست.');
    if (result!=='ok' && result!=='existing') throw new PortalError(403,'دسترسی به این مورد معتبر نیست.');
  }
  const data=await rpc<TalentDashboard|null>('portal_talent_dashboard',{p_owner:account.id});
  if (!data) throw new PortalError(403,'استعدادتو برای حساب دانشجویی فعال است.');
  return reply({data, existing:result==='existing'});
}
