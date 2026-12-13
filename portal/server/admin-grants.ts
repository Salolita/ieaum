import { randomUUID } from 'node:crypto';
import { botPermissions, sitePermissions, dynamicBrandPermission, brandPath, isBrandPath, brandManagePermission, hasSitePermission, type AdminChannel, type AdminGrant, type BotPermission, type SitePermission } from '../admin-permissions.js';
import { field, limit, PortalError, query, studentNumber, supabase, uuidPattern, write, type Profile } from './portal-store.js';
import { managementOwner } from './presence.js';

import { telegram } from './telegram-delivery.js';
import { brandCmsEnabled, brandPermissionTree } from './brand-content.js';

const table = 'portal_admin_grants';
const fields = 'subject,channel,permissions,revision';
const chatPattern = /^[1-9][0-9]{0,15}$/;

async function getGrant(channel: AdminChannel, subject: string, timeout?:number) {
  const filters = new URLSearchParams({channel:'eq.'+channel,subject:'eq.'+subject,select:fields,limit:'1'});
  const [grant] = await supabase<AdminGrant[]>('/rest/v1/'+table+'?'+filters,'GET',undefined,false,undefined,undefined,timeout);
  return grant;
}

const legacyBot = (chat:string) => (process.env.TELEGRAM_ADMIN_IDS ?? '').split(',').some(id => id.trim() === chat);
export async function grantsForSite(profile: Profile | null): Promise<SitePermission[]> {
  if (!profile?.active) return [];
  const row = await getGrant('site',profile.id).catch(() => undefined);
  return (row?.permissions ?? []).filter((id):id is SitePermission=>Object.hasOwn(sitePermissions,id) || brandCmsEnabled() && (dynamicBrandPermission(id) || isBrandPath(id)));
}
export async function siteAllowed(profile: Profile | null, right: SitePermission, legacy = false) {
  return legacy || hasSitePermission(await grantsForSite(profile),right);
}
export async function botGrants(chat: string): Promise<string[]> {
  if (!chatPattern.test(chat)) return [];
  const row = await getGrant('bot',chat,650).catch(() => undefined);
  return row?.permissions ?? [];
}
export async function botAllowed(chat: string, right: BotPermission, legacy = false) {
  return legacy || (await botGrants(chat)).includes(right);
}

const identityFields = 'id,first_name,last_name,username,student_number,telegram_id';
type Identity = { id:string; first_name:string; last_name:string; username:string; student_number:string|null; telegram_id:string|null };
const identity = (p:Identity) => ({id:p.id,name:[p.first_name,p.last_name].join(' '),username:p.username,studentNumber:p.student_number});
export async function searchAdminStudents(term: string) {
  const number = studentNumber(term);
  if (!/^[0-9]{3,20}$/.test(number)) throw new PortalError(422,'حداقل ۳ رقم از شمارهٔ دانشجویی را وارد کنید.');
  const rows = await query<Identity[]>('portal_profiles',{role:'eq.student',active:'eq.true',student_number:'like.'+number+'*',select:identityFields,order:'student_number.asc',limit:'20'});
  return rows.filter(p=>p.telegram_id!==managementOwner().telegram).map(identity);
}
export async function botAdminNames(subjects:string[]) {
  const ids = [...new Set(subjects.filter(id=>chatPattern.test(id)))];
  const names = new Map<string,string>();
  if (!ids.length) return names;
  const accounts = await query<Pick<Identity,'telegram_id'|'first_name'|'last_name'>[]>('portal_profiles',{
    telegram_id:'in.('+ids.join(',')+')',select:'telegram_id,first_name,last_name',
  }).catch(()=>[]);
  for (const p of accounts) if (p.telegram_id) names.set(String(p.telegram_id),[p.first_name,p.last_name].join(' ').trim());
  await Promise.all(ids.filter(id=>!names.get(id)).map(async id=>{
    const chat = await telegram<{id:number;type:string;first_name?:string;last_name?:string}>('getChat',{chat_id:id}).catch(()=>null);
    if (chat?.type==='private' && String(chat.id)===id) names.set(id,[chat.first_name,chat.last_name].join(' ').trim());
  }));
  return names;
}

export async function listAdminGrants(channel: AdminChannel, page = 0) {
  const rows = await query<AdminGrant[]>(table,{channel:'eq.'+channel,select:fields,order:'subject.asc',limit:'21',offset:String(page*20)});
  const items = rows.slice(0,20);
  if (channel === 'site' && items.length) {
    const accounts = await query<Identity[]>('portal_profiles',{id:'in.('+items.map(x=>x.subject).join(',')+')',select:identityFields});
    const names = new Map(accounts.map(p=>[p.id,identity(p).name+' · '+p.student_number]));
    for (const row of items) row.name = names.get(row.subject);
  }
  if (channel==='bot' && items.length) {
    const names = await botAdminNames(items.map(row=>row.subject));
    for (const row of items) row.name = names.get(row.subject) || undefined;
  }
  return {rows:items,more:rows.length>20};
}

export async function saveAdminGrant(channel: AdminChannel, subject: string, permissions: unknown, revision: unknown) {
  if (channel==='bot' ? !chatPattern.test(subject) || subject===managementOwner().telegram || legacyBot(subject)
      : !uuidPattern.test(subject)) throw new PortalError(422,'این شناسه برای تعریف ادمین قابل استفاده نیست.');
  const catalog: Record<string,string> = channel==='site' ? {...sitePermissions} : botPermissions;
  if (channel==='site' && Array.isArray(permissions) && permissions.some(right=>
    typeof right==='string' && (dynamicBrandPermission(right) || isBrandPath(right)))) {
    const tree = await brandPermissionTree();
    for (const [id,label] of Object.entries(tree.sections)) {
      const path = brandPath(id,tree);
      if (path) catalog[path] = label;
    }
  }
  if (!Array.isArray(permissions) || permissions.length>64 ||
      permissions.some(right=>typeof right!=='string'||!Object.hasOwn(catalog,right)||right===brandManagePermission&&!brandCmsEnabled()) ||
      (revision!==null && (typeof revision!=='string'||!uuidPattern.test(revision)))) {
    throw new PortalError(422,'فهرست مجوزها یا نسخهٔ دسترسی معتبر نیست.');
  }
  const filter = {channel:'eq.'+channel,subject:'eq.'+subject,select:fields};
  if (!permissions.length) {
    if (revision===null) return null;
    const [removed] = await write<AdminGrant[]>(table,'DELETE',undefined,{...filter,revision:'eq.'+revision});
    if (removed) return null;
  } else {
    if (channel==='site') {
      const [person] = await query<Identity[]>('portal_profiles',{id:'eq.'+subject,active:'eq.true',role:'eq.student',select:identityFields,limit:'1'});
      if (!person || person.telegram_id===managementOwner().telegram) throw new PortalError(422,'حساب دانشجویی فعال پیدا نشد.');
    }
    const values = {permissions:[...new Set(permissions)],revision:randomUUID()};
    const [row] = revision===null
      ? await write<AdminGrant[]>(table,'POST',{channel,subject,profile_id:channel==='site'?subject:null,...values},{select:fields})
      : await write<AdminGrant[]>(table,'PATCH',values,{...filter,revision:'eq.'+revision});
    if (row) return row;
  }
  throw new PortalError(409,'مجوزها هم‌زمان تغییر کردند. فهرست را دوباره باز کنید.');
}

export async function manageAdminGrants(profile:Profile, body:Record<string,unknown>) {
  await limit('delegation:'+profile.id,80);
  const channel=field(body,'channel');
  const action=field(body,'action');
  if (action==='admins:brand-catalog') return brandPermissionTree();
  if (action==='admins:search') return {rows:await searchAdminStudents(field(body,'search'))};
  if (channel!=='site'&&channel!=='bot') throw new PortalError(422,'نوع دسترسی را انتخاب کنید.');
  if (action==='admins:get') {
    const subject=field(body,'subject');
    if (!(channel==='site'?uuidPattern.test(subject):chatPattern.test(subject)&&!legacyBot(subject)&&subject!==managementOwner().telegram)) {
      throw new PortalError(422,'شناسه معتبر نیست یا دسترسی آن از تنظیمات فعلی ربات می‌آید.');
    }
    const grant = await getGrant(channel,subject)??null;
    if (channel==='bot') return {grant,name:(await botAdminNames([subject])).get(subject)};
    return {grant};
  }
  if (action==='admins:save') return {grant:await saveAdminGrant(channel,field(body,'subject'),body.permissions,body.revision)};
  const page=body.page??0;
  if (typeof page!=='number'||!Number.isInteger(page)||page<0||page>1000) throw new PortalError(422,'شمارهٔ صفحه معتبر نیست.');
  return listAdminGrants(channel,page);
}
export { getGrant };
