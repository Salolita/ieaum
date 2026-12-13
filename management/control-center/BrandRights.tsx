import {brandHubPermissions, brandManagePermission, sitePermissions} from '../../portal/admin-permissions';

export type BrandCatalog = {sections:Record<string,string>;parents?:Record<string,string>;enabled:boolean};

const kinds:Record<string,string> = {
  source:'سند',article:'مقاله',part:'عنوان',image:'تصویر',link:'پیوند',card:'کارت',color:'رنگ',
};
const fallback:Record<string,string> = {source:'documents',image:'gallery',card:'ecosystem',color:'palette',link:'links'};

export function BrandRights({catalog,permissions,change,busy}:{
  catalog:BrandCatalog;permissions:string[];change:(next:string[])=>void;busy:boolean;
}) {
  const labels:Record<string,string> = {...brandHubPermissions,...catalog.sections};
  const roots = new Set(Object.keys(brandHubPermissions));
  const children = new Map<string,string[]>();
  const kind = (key:string)=>key.slice(6).split('-')[0];
  for (const id of Object.keys(catalog.sections)) {
    if (roots.has(id)) continue;
    if (id.startsWith('brand.custom-')) {roots.add(id);continue;}
    const parent = catalog.parents?.[id] ?? 'brand.'+(fallback[kind(id)]??'other');
    children.set(parent,[...(children.get(parent)??[]),id]);
  }
  for (const [id,label] of [['brand.links','پیوندهای داشبورد'],['brand.other','سایر موارد']]) {
    if (children.has(id)) { roots.add(id);labels[id]=label; }
  }
  function below(id:string):string[] {
    return (children.get(id)??[]).flatMap(child=>[child,...below(child)]);
  }
  const editing = permissions.includes(brandManagePermission);
  function option(id:string,label:string,inherited=false) {
    return <label key={id}><input type="checkbox" checked={inherited||permissions.includes(id)} disabled={busy||inherited}
      onChange={event=>{
        const remove = new Set([id,...below(id)]);
        const rest = permissions.filter(right=>!remove.has(right));
        change(event.target.checked?[...rest,id]:rest);
      }}/><span>{label}</span></label>;
  }
  function branch(id:string,inherited=false) {
    const items = children.get(id)??[];
    const title = labels[id];
    const type = kinds[kind(id)];
    const label = type && !title.startsWith(type+' ') ? type+' · '+title : title;
    if (!items.length) return option(id,label,inherited);
    const all = inherited || permissions.includes(id);
    const count = below(id).filter(right=>permissions.includes(right)).length;
    const container = id==='brand.links'||id==='brand.other';
    return <details key={id} className="cc-brand-branch">
      <summary>{label} <small>{all?'کامل':count?count.toLocaleString('fa-IR')+' انتخاب‌شده':'انتخاب نشده'}</small></summary>
      <div className="cc-brand-subtree">
        {!container && option(id,'دسترسی کامل به «'+title+'»',inherited)}
        {items.map(item=>branch(item,all))}
      </div>
    </details>;
  }
  return <fieldset className="cc-admin-rights cc-brand-rights">
    <legend>برند‌هاب</legend>
    {catalog.enabled && option(brandManagePermission,sitePermissions[brandManagePermission])}
    <p>{editing?'مدیریت محتوا دسترسی کامل می‌دهد. برای محدود کردن دسترسی، ابتدا این مجوز را بردارید.':
      'برای انتخاب زیرمجموعه‌ها، عنوان بخش را باز کنید. دسترسی کامل شامل موارد آینده هم می‌شود. برای انتخاب تکی، ابتدا دسترسی کامل همان بخش را بردارید.'}</p>
    {[...roots].map(id=>branch(id,editing))}
  </fieldset>;
}
