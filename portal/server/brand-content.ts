import { createHash, randomUUID } from 'node:crypto';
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

// Before per-item grants, headings and colors had no IDs. Derive IDs only for
// that published revision. The CMS carries them forward on the next save, so
// reordering content does not transfer a grant to a different item.
function withAccessIds(record:Pick<Published,'revision'|'content'>) {
  const snapshot = record.content;
  if (!snapshot) return null;
  const key = (scope:string, index:number) => {
    const hash = createHash('sha256').update(JSON.stringify([record.revision,scope,index])).digest('hex');
    return 'custom-'+[hash.slice(0,8),hash.slice(8,12),hash.slice(12,16),hash.slice(16,20),hash.slice(20,32)].join('-');
  };
  if (Array.isArray(snapshot.colors)) {
    for (const [index,color] of snapshot.colors.entries()) color.accessId ??= key('palette',index);
  }
  if (Array.isArray(snapshot.articles)) {
    for (const article of snapshot.articles) {
      if (!Array.isArray(article.sections)) continue;
      for (const [index,part] of article.sections.entries()) part.accessId ??= key('article:'+article.id,index);
    }
  }
  return snapshot;
}

// Build the editor and its parent references from the same published revision.
export async function brandPermissionTree() {
  const parents: Catalog = {};
  if (!brandCmsEnabled()) return {sections:{},parents,enabled:false};
  const [record] = await query<Pick<Published,'content'|'catalog'|'revision'>[]>(contentTable, {
    ...published, select:'content,catalog,revision', limit:'1',
  });
  if (!record) throw new PortalError(503,'فهرست مجوزهای برند‌هاب در دسترس نیست.');
  const snapshot = withAccessIds(record);
  return {sections:snapshot ? catalogFor(snapshot, parents) : record.catalog, parents, enabled:true};
}

export async function brandCatalog(requested?: readonly string[]): Promise<Catalog> {
  if (!brandCmsEnabled()) return {};
  if (!requested) return (await brandPermissionTree()).sections;
  // Normal session checks only need the small published index. Older publications
  // have no entries for built-in files, so resolve missing items against the snapshot.
  const [record] = await query<Pick<Published,'catalog'>[]>(contentTable, { ...published, select:'catalog', limit:'1' });
  const catalog = record?.catalog ?? {};
  if (requested.some(id=>dynamicBrandPermission(id)&&!Object.hasOwn(catalog,id))) {
    return (await brandPermissionTree()).sections;
  }
  return catalog;
}

function catalogFor(snapshot: Record<string, unknown>, parents:Catalog = {}): Catalog {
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
  function add(kind:string, id:unknown, label:string, parent:string) {
    if (typeof id!=='string') return;
    const key = 'brand.'+kind+'-'+(id.startsWith('custom-') ? id : 'base-'+id);
    if (!dynamicBrandPermission(key)) return;
    pairs.push([key,label]);
    parents[key] = parent;
    return key;
  }
  for (const [key,kind,parent] of [['articles','article',''],['sources','source','documents'],['gallery','image','gallery'],
      ['dimensions','card','ecosystem'],['colors','color','palette'],['links','link','links']]) {
    const rows = key==='links'?display?.links:snapshot[key];
    if (!Array.isArray(rows)) continue;
    for (const item of rows) {
      const section = kind==='article' ? item.group :
        kind==='link' && item.section && item.section!=='individual' ? item.section : parent;
      const right = add(kind,item.id??item.accessId,item.title??item.label??item.name,'brand.'+section);
      if (right && kind==='article' && Array.isArray(item.sections)) {
        for (const part of item.sections) add('part',part.accessId,part.title,right);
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
    return {revision:record.revision,content:withAccessIds(record)};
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
    const priorSnapshot = withAccessIds({...previous,revision});
    const previousCatalog = priorSnapshot ? catalogFor(priorSnapshot) : previous.catalog;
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
