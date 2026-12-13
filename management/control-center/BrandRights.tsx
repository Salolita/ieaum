import {useState} from 'react';
import {brandHubPermissions, brandManagePermission, brandPath, sitePermissions, type BrandTree} from '../../portal/admin-permissions';

export type BrandCatalog = BrandTree & {enabled:boolean};

const kinds:Record<string,string> = {
  source:'سند',article:'مقاله',part:'عنوان',image:'تصویر',link:'پیوند',card:'کارت',color:'رنگ',
};
const within = (value:string,path:string)=>value===path || value.startsWith(path+'>');

export function BrandRights({catalog,permissions,branches,change,busy}:{
  catalog:BrandCatalog; permissions:string[]; branches:string[];
  change:(permissions:string[],branches:string[])=>void; busy:boolean;
}) {
  // Saved grants start compact. Checking a new branch opens it immediately.
  const [closed,setClosed] = useState<string[]>(()=>[...new Set(permissions
    .filter(id=>id.startsWith('brand.'))
    .flatMap(id=>{
      const parts = id.split('>');
      return parts.map((_,index)=>parts.slice(0,index+1).join('>'));
    }))]);
  const labels:Record<string,string> = {...brandHubPermissions,...catalog.sections,'brand.links':'پیوندهای داشبورد'};
  const roots = new Set(Object.keys(brandHubPermissions));
  const children = new Map<string,string[]>();
  for (const id of Object.keys(catalog.sections)) {
    if (roots.has(id) || !brandPath(id,catalog)) continue;
    const parent = catalog.parents[id];
    if (!parent) roots.add(id);
    else {
      if (parent==='brand.links') roots.add(parent);
      children.set(parent,[...(children.get(parent)??[]),id]);
    }
  }

  const editing = permissions.includes(brandManagePermission);
  // A checked branch enables selection only. An explicit grant at the same
  // path means full access. Clear both kinds of state when disabling a branch.
  function toggle(path:string, checked:boolean, gate=false) {
    const next = permissions.filter(right=>!within(right,path));
    const enabled = new Set(branches.filter(right=>!within(right,path)));
    const parts = path.split('>');
    for (let i=1;i<parts.length;i++) enabled.add(parts.slice(0,i).join('>'));
    if (checked && gate) enabled.add(path);
    else if (checked) next.push(path);
    setClosed(previous=>previous.filter(right=>!within(right,path)));
    change(next,[...enabled]);
  }

  function branch(id:string,path:string,root=false) {
    const items = children.get(id)??[];
    const title = labels[id];
    const type = kinds[id.slice(6).split('-')[0]];
    const label = type && !title.startsWith(type+' ') ? type+' · '+title : title;
    const full = editing || permissions.includes(path);
    const count = permissions.filter(right=>right.startsWith(path+'>')).length;
    const active = full || count>0 || branches.includes(path);
    const expanded = active && !editing && !closed.includes(path);
    const canGrantAll = id!=='brand.links';
    const checkbox = <label>
      <input type="checkbox" checked={active} disabled={busy||editing}
        onChange={event=>toggle(path,event.target.checked,items.length>0)}/>
      <span>{label}</span>
    </label>;
    if (!root && !items.length) return <div key={id} className="cc-brand-item">{checkbox}</div>;
    return <div key={id} className="cc-brand-box" data-active={active} data-open={expanded && !!items.length}>
      <div className="cc-brand-heading">
        {checkbox}
        {full ? <small>کامل</small> : count>0 ? <small>{count.toLocaleString('fa-IR')} انتخاب</small> :
          active ? <small>انتخاب کنید</small> : null}
        {active && !editing && items.length>0 && <button type="button" aria-expanded={expanded}
          aria-label={(expanded?'بستن':'نمایش')+' زیرمجموعه‌های '+title}
          onClick={()=>setClosed(expanded?[...closed,path]:closed.filter(right=>right!==path))}>
          <svg width="18" height="18" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
            <path d="m5 8 5 5 5-5"/>
          </svg>
        </button>}
      </div>
      {expanded && items.length>0 && <div className="cc-brand-body">
        {canGrantAll && <label className="cc-brand-all">
          <input type="checkbox" checked={full} disabled={busy}
            onChange={event=>toggle(path,true,!event.target.checked)}/>
          <span>دسترسی کامل به «{title}»</span>
        </label>}
        {full ? <p>همهٔ موارد فعلی و آیندهٔ این بخش در دسترس خواهند بود.</p> :
          <div className="cc-brand-list">{items.map(item=>branch(item,path+'>'+item))}</div>}
      </div>}
    </div>;
  }
  return <fieldset className="cc-brand-rights">
    <legend>برند‌هاب</legend>
    {catalog.enabled && <label className="cc-brand-manager">
      <input type="checkbox" checked={editing} disabled={busy}
        onChange={event=>toggle(brandManagePermission,event.target.checked)}/>
      <span>{sitePermissions[brandManagePermission]}</span>
    </label>}
    <p>{editing?'مدیریت محتوا دسترسی کامل می‌دهد. برای انتخاب موردی، این مجوز را بردارید.':
      'ابتدا بخش را تیک بزنید و سپس موارد مجاز را انتخاب کنید. برداشتن تیک بخش، انتخاب‌های زیر آن را پاک می‌کند.'}</p>
    <div className="cc-brand-list">{[...roots].map(id=>branch(id,id,true))}</div>
  </fieldset>;
}
