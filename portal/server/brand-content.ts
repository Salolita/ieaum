import { randomUUID } from 'node:crypto';
import {brandHubPermissions, dynamicBrandPermission} from '../admin-permissions.js';
import { field, limit, PortalError, query, uuidPattern, write, type Profile } from './portal-store.js';

const contentTable = 'portal_brand_hub_content';
const assetsTable = 'portal_brand_hub_assets';
const published = { key: 'eq.published' };
export const brandCmsEnabled = () => process.env.BRAND_HUB_CMS_ENABLED === 'true';
const customId = /^custom-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
type Catalog = Record<string, string>;
type Published = { revision: string; catalog: Catalog; retired: string[]; content: Record<string, unknown> | null };
type Asset = { id: string; filename: string; type: string; bytes: string };

export async function brandCatalog(includeLegacyItems=true): Promise<Catalog> {
  if (!brandCmsEnabled()) return {};
  const [record] = await query<Pick<Published,'catalog'|'revision'>[]>(contentTable, { ...published, select:'catalog,revision', limit:'1' });
  if (!includeLegacyItems || !record || Object.hasOwn(record.catalog,'brand.gallery')) return record?.catalog ?? {};
  // Derive permissions for content published before item-level grants existed.
  const [legacy] = await query<Pick<Published,'content'>[]>(contentTable,{...published,select:'content',revision:'eq.'+record.revision,limit:'1'});
  if (!legacy) throw new PortalError(409,'محتوا هم‌زمان تغییر کرد. فهرست مجوزها را دوباره دریافت کنید.');
  return legacy.content ? catalogFor(legacy.content) : record.catalog;
}

function catalogFor(snapshot: Record<string, unknown>): Catalog {
  if (!Array.isArray(snapshot.groups) || snapshot.groups.length > 32) {
    throw new PortalError(422, 'تعداد بخش‌های برندهاب بیش از ظرفیت است.');
  }
  const pairs: [string, string][] = [];
  for (const group of snapshot.groups) {
    if (!group || typeof group.id !== 'string' || typeof group.title !== 'string' || !group.title.trim() || group.title.length > 100) {
      throw new PortalError(422, 'شناسه یا عنوان یکی از بخش‌ها معتبر نیست.');
    }
    if (customId.test(group.id)) pairs.push(['brand.' + group.id, group.title.trim()]);
  }
  const titles = new Map(snapshot.groups.map(group=>[group.id,group.title]));
  const display = snapshot.display as Record<string,unknown> | undefined;
  for (const right of Object.keys(brandHubPermissions)) {
    const id = right.slice(6);
    const label = display?.[id] ?? titles.get(id);
    if (typeof label==='string' && label.trim()) pairs.push([right,label.trim()]);
  }
  function add(kind:string, id:unknown, label:string) {
    const key = 'brand.'+kind+'-'+id;
    if (dynamicBrandPermission(key)) pairs.push([key,label]);
  }
  for (const [key,kind,label] of [['articles','article','مقاله'],['sources','source','سند'],['gallery','image','تصویر'],
    ['dimensions','card','کارت'],['colors','color','رنگ'],['links','link','پیوند']]) {
    const rows = key==='links'?display?.links:snapshot[key];
    if (!Array.isArray(rows)) continue;
    for (const item of rows) {
      const prefix = kind==='article' ? (titles.get(item.group) ?? label) : label;
      add(kind,item.id??item.accessId,prefix+' · '+(item.title??item.label??item.name));
      if (kind==='article' && Array.isArray(item.sections)) {
        for (const part of item.sections) add('part',part.accessId,item.title+' · '+part.title);
      }
    }
  }
  const catalog = Object.fromEntries(pairs);
  if (Object.keys(catalog).length !== pairs.length) throw new PortalError(422, 'شناسهٔ بخش تکراری است.');
  return catalog;
}

const fileTypes = {
  png: { type:'image/png', signature:(bytes:Buffer) => bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) },
  jpg: { type:'image/jpeg', signature:(bytes:Buffer) => bytes.subarray(0,3).equals(Buffer.from('ffd8ff','hex')) },
  webp: { type:'image/webp', signature:(bytes:Buffer) => bytes.toString('ascii',0,4)==='RIFF' && bytes.toString('ascii',8,12)==='WEBP' },
  pdf: { type:'application/pdf', signature:(bytes:Buffer) => bytes.toString('ascii',0,5)==='%PDF-' },
  docx: { type:'application/vnd.openxmlformats-officedocument.wordprocessingml.document', signature:(bytes:Buffer) => bytes.subarray(0,4).equals(Buffer.from('504b0304','hex')) },
};

export async function brandCmsAction(action: string, body: Record<string, unknown>, profile: Profile, manage: boolean) {
  if (!brandCmsEnabled()) throw new PortalError(404,'مدیریت محتوا فعال نیست.');
  if (['cms:save','cms:upload'].includes(action) && !manage) throw new PortalError(403,'مجوز مدیریت محتوای برندهاب را ندارید.');
  if (action === 'cms:read') {
    const [record] = await query<Published[]>(contentTable, { ...published, select:'revision,content', limit:'1' });
    if (!record) throw new PortalError(503,'مخزن محتوای برندهاب در دسترس نیست.');
    return {revision:record.revision,content:record.content};
  }
  if (action === 'cms:save') {
    await limit('brand-hub-cms:save:' + profile.id,40);
    const revision = field(body,'revision');
    const snapshot = body.content;
    if (!uuidPattern.test(revision) || !snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)
        || Buffer.byteLength(JSON.stringify(snapshot)) > 1_000_000) {
      throw new PortalError(422,'نسخه یا اندازهٔ محتوای برندهاب معتبر نیست.');
    }
    const content = snapshot as Record<string, unknown>;
    const catalog = catalogFor(content);
    const [previous] = await query<Published[]>(contentTable,{...published,select:'catalog,retired,content',revision:'eq.'+revision,limit:'1'});
    if (!previous) throw new PortalError(409,'محتوا هم‌زمان تغییر کرد. نسخهٔ تازه را دوباره باز کنید.');
    if (previous.retired.some(id=>Object.hasOwn(catalog,id))) throw new PortalError(422,'شناسهٔ یک بخش حذف‌شده دوباره قابل استفاده نیست.');
    const previousCatalog = previous.content ? catalogFor(previous.content) : previous.catalog;
    const retired = [...previous.retired,...Object.keys(previousCatalog).filter(id=>dynamicBrandPermission(id)&&!Object.hasOwn(catalog,id))];
    const [saved] = await write<Pick<Published,'revision'>[]>(contentTable,'PATCH',{
      revision:randomUUID(), content, catalog, retired,
    }, { ...published, revision:'eq.'+revision, select:'revision' });
    if (!saved) throw new PortalError(409,'محتوا هم‌زمان تغییر کرد. نسخهٔ تازه را دوباره باز کنید.');
    return {revision:saved.revision};
  }
  if (action === 'cms:upload') {
    await limit('brand-hub-cms:upload:' + profile.id,24);
    const filename = field(body,'filename').replace(/[/\\\u0000-\u001f\u007f]/g,'').slice(0,150);
    const extension = filename.split('.').pop()?.toLowerCase().replace(/^jpeg$/,'jpg') ?? '';
    const data = field(body,'bytes');
    const format = Object.hasOwn(fileTypes,extension) ? fileTypes[extension as keyof typeof fileTypes] : undefined;
    if (!format || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > 2_796_204) {
      throw new PortalError(422,'یک تصویر PNG، JPG، WebP یا سند PDF، DOCX تا ۲ مگابایت انتخاب کنید.');
    }
    const bytes=Buffer.from(data,'base64');
    if (bytes.length > 2_097_152 || !format.signature(bytes)) throw new PortalError(422,'محتوای فایل با پسوند آن سازگار نیست.');
    const [asset] = await write<Pick<Asset,'id'|'type'>[]>(assetsTable,'POST',{
      filename, type:format.type, bytes:data,
    },{select:'id,type'});
    return asset;
  }
  if (action === 'cms:asset') {
    // The authenticated Brand Hub server checks the published references and the viewer's section permissions.
    const id = field(body,'id');
    if (!uuidPattern.test(id)) throw new PortalError(404,'فایل پیدا نشد.');
    const [asset] = await query<Asset[]>(assetsTable,{id:'eq.'+id,select:'id,type,filename,bytes',limit:'1'});
    if (!asset) throw new PortalError(404,'فایل پیدا نشد.');
    return asset;
  }
  throw new PortalError(400,'درخواست مدیریت محتوا معتبر نیست.');
}
