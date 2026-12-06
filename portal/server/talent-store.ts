import {normalizeTopic, talentTopics, talentTopicsById, topicGroups, type Topic, type TopicKind} from '../talent/catalog.js';
import {interestLevels, learningFocus, skillLevels, type TalentDashboard} from '../talent/model.js';
import {currentProfile, digest, field, limit, MissingRelationError, PortalError, query, reply, rpc, uuidPattern} from './portal-store.js';

const customTopicPattern = /^(course|skill):custom-[a-f0-9]{48}$/;
const customTopicId = (kind:TopicKind, normalized:string) => kind+':custom-'+digest(normalized).slice(0,48);
const customTopicKey = (kind:TopicKind, normalized:string) => 'manual:'+kind+':'+normalized;

export async function publishedTalentTopics() {
  const all: Topic[] = [];
  for (let offset=0;;offset+=500) {
    const batch=await query<Topic[]>('portal_talent_custom_topics',{
      select:'id,title,kind,category',order:'id.asc',limit:'500',offset:String(offset),
    }).catch(error=>{
      if (error instanceof MissingRelationError) return [];
      throw error;
    });
    all.push(...batch);
    if (batch.length<500) return all;
  }
}

export async function addTalentTopic(input:Record<string,unknown>) {
  const kind=field(input,'kind');
  if (kind!=='course' && kind!=='skill') throw new PortalError(422,'نوع موضوع را انتخاب کنید.');
  const category=field(input,'category');
  if (!topicGroups[kind].some(group=>group.id===category)) throw new PortalError(422,'دستهٔ موضوع معتبر نیست.');
  const title=text(input,'title','عنوان موضوع',120,true);
  const normalized=normalizeTopic(title);
  if (!/[\p{L}\p{N}]/u.test(normalized)) throw new PortalError(422,'عنوان موضوع معتبر نیست.');
  if (talentTopics.some(topic=>topic.kind===kind && normalizeTopic(topic.title)===normalized)) {
    throw new PortalError(409,'این موضوع در فهرست وجود دارد.');
  }
  const added=await rpc<boolean>('portal_add_talent_topic',{
    p_id:customTopicId(kind,normalized),p_title:title,p_kind:kind,p_category:category,p_key:customTopicKey(kind,normalized),
  });
  if (!added) throw new PortalError(409,'این موضوع در فهرست وجود دارد.');
}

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
      need:text(input,'need','توضیح نیاز',600), preference:text(input,'preference','زمان یا شیوهٔ هماهنگی',220,true)};
  }
  const duration = input.duration;
  const unit = field(input,'unit');
  if (typeof duration !== 'number' || !Number.isInteger(duration) || duration<0 ||
    (unit==='month' ? duration>960 : unit==='year' ? duration>80 : true)) throw new PortalError(422,'مدت تجربه را به ماه یا سال وارد کنید.');
  return {level, duration,unit,experience:text(input,'experience','توضیح تجربه',600,true),
    portfolio:url(input,'portfolio','نمونه‌کار'), resume:url(input,'resume','رزومه')};
}

function validatedItems(items:unknown, writingTalent:boolean, customTopics:Topic[]) {
  if (!Array.isArray(items) || !items.length || items.length>12) throw new PortalError(422,'در هر نوبت بین ۱ تا ۱۲ موضوع انتخاب کنید.');
  const keys = new Set<string>();
  return items.flatMap((value:unknown)=>{
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new PortalError(422,'اطلاعات موضوع معتبر نیست.');
    const item=value as Record<string,unknown>;
    const declared=field(item,'topic');
    let topic=talentTopicsById.get(declared)??customTopics.find(option=>option.id===declared);
    if (declared && !topic) throw new PortalError(422,'موضوع را از فهرست انتخاب کنید.');
    const kind=topic?.kind ?? field(item,'kind');
    if (kind!=='course' && kind!=='skill') throw new PortalError(422,'دستهٔ موضوع معتبر نیست.');
    const original=topic?.title ?? text(item,'title','عنوان موضوع',120,true);
    const normalized=normalizeTopic(original);
    if (!/[\p{L}\p{N}]/u.test(normalized)) throw new PortalError(422,'عنوان موضوع معتبر نیست.');
    if (!topic) {
      const matches=talentTopics.filter(option=>option.kind===kind && normalizeTopic(option.title)===normalized);
      topic=matches.length===1 ? matches[0] : customTopics.find(option=>option.id===customTopicId(kind,normalized));
    }
    const key=topic && !customTopicPattern.test(topic.id) ? topic.id : customTopicKey(kind,normalized);
    if ([...key].length>180) throw new PortalError(422,'عنوان موضوع را کوتاه‌تر کنید.');
    if (keys.has(key)) return [];
    keys.add(key);
    return [{key,topic:topic?.id ?? (writingTalent ? customTopicId(kind,normalized) : null),
      title:topic?.title ?? original,kind,details:details(item,writingTalent)}];
  });
}

export async function talentAction(request: Request, action: string, input: Record<string,unknown>) {
  const account=await currentProfile(request);
  if (!account) throw new PortalError(401,'ابتدا وارد حساب IEAUM شوید.');
  if (account.role!=='student') throw new PortalError(403,'استعدادتو برای حساب دانشجویی فعال است.');
  const operation=action.slice('talent:'.length);
  const customTopics=await publishedTalentTopics();
  let result: string | undefined;
  if (operation!=='get') {
    const id=field(input,'id');
    const items=operation==='save' || operation==='interest'
      ? validatedItems(input.items,operation==='save',customTopics)
      : (operation==='cancel' && uuidPattern.test(id) || operation==='remove' && (talentTopicsById.has(id)||customTopicPattern.test(id))) ? {id} : null;
    if (!items) throw new PortalError(422,'عملیات یا موضوع معتبر نیست.');
    await limit('talent:write:'+account.id,60);
    result=await rpc<string>('portal_talent_change',{p_owner:account.id,p_action:operation,p_items:items});
    if (result==='limit') throw new PortalError(422,'به سقف ثبت رسیده‌اید. موارد بلااستفاده را حذف یا لغو کنید.');
    if (result==='missing') throw new PortalError(409,'این مورد دیگر در وضعیت قابل تغییر نیست.');
    if (result!=='ok' && result!=='existing') throw new PortalError(403,'دسترسی به این مورد معتبر نیست.');
  }
  const data=await rpc<TalentDashboard|null>('portal_talent_dashboard',{p_owner:account.id});
  if (!data) throw new PortalError(403,'استعدادتو برای حساب دانشجویی فعال است.');
  return reply({data, topics:customTopics, existing:result==='existing'});
}
