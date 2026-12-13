import { useState } from 'react';
import { BrandRights, type BrandCatalog } from './BrandRights';
import { botPermissions, currentBrandGrant, brandManagePermission, sitePermissions, type AdminChannel, type AdminGrant } from '../../portal/admin-permissions';
import { navigation } from './registry';
import { api, errorMessage } from './api';
import { LoadState, useData } from './widgets';

type Student = {id:string;name:string;username:string;studentNumber:string};
type Draft = {subject:string; name?:string; revision:string|null; permissions:string[]; branches?:string[]};

const labels = {site:'ادمین‌های سایت',bot:'ادمین‌های ربات'} as const;

export function AdminsPage() {
  const [channel,setChannel]=useState<AdminChannel>('site');
  return <div className="cc-stack">
    <div className="cc-actions">{(['site','bot'] as const).map(item=><button type="button" className="cc-button" key={item}
      aria-pressed={channel===item} onClick={()=>setChannel(item)}>{labels[item]}</button>)}</div>
    <GrantList key={channel} channel={channel}/>
  </div>;
}

function GrantList({channel}:{channel:AdminChannel}) {
  const [page,setPage]=useState(0);
  const [version,setVersion]=useState(0);
  const [draft,setDraft]=useState<Draft>();
  const [term,setTerm]=useState('');
  const [students,setStudents]=useState<Student[]>();
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [error,setError]=useState('');
  const records=useData<{rows:AdminGrant[];more:boolean}>({action:'admins:list',channel,page},version);
  const brandCatalog=useData<BrandCatalog>({action:'admins:brand-catalog',channel},version,channel==='site');
  const catalog=Object.entries(channel==='site'?sitePermissions:botPermissions);
  const groups=channel==='site' ? [
    ...navigation.map(group=>[group.label,catalog.filter(([id])=>group.routes.some(([route])=>id===route||id.startsWith(route+'.')))] as const),
    ['مدیریت IEAUM',catalog.filter(([id])=>id.startsWith('legacy.'))],
    ['مدیریت ژتون‌ها',catalog.filter(([id])=>id.startsWith('jetons.'))],
  ] as const : [['عملیات ربات',catalog]] as const;
  const select=(value:Draft)=>{setDraft(value);setError('');setNotice('');};
  const tree = channel==='site' && brandCatalog.value?.parents ? brandCatalog.value : undefined;
  const rights = (draft?.permissions??[]).map(id=>tree ? currentBrandGrant(id,tree)||id : id);
  const incomplete = !rights.includes(brandManagePermission) && draft?.branches?.some(path=>
    !rights.some(id=>id===path || id.startsWith(path+'>')));
  async function save(permissions:string[]) {
    if (!draft || busy) return;
    if (!permissions.length && !confirm('همهٔ مجوزهای این ادمین لغو شوند؟')) return;
    setBusy(true);setError('');setNotice('');
    try {
      const valid=tree?.enabled ? permissions.map(right=>currentBrandGrant(right,tree)).filter(Boolean) : permissions;
      if (valid.length>64) throw new Error('حداکثر ۶۴ مجوز قابل ذخیره است. تعداد انتخاب‌ها را کاهش دهید.');
      if (permissions.length && !valid.length) throw new Error('موارد انتخاب‌شده حذف شده‌اند. مجوزها را دوباره بررسی کنید.');
      if (valid.length !== permissions.length && !confirm('برخی از موارد قبلی دیگر در فهرست منتشرشده نیستند. مجوزهای باقی‌مانده ذخیره شوند؟')) return;
      await api({action:'admins:save',channel,subject:draft.subject,revision:draft.revision,permissions:valid});
      setNotice(permissions.length?'مجوزها ذخیره شدند.':'دسترسی لغو شد.');
      setDraft(undefined);setVersion(v=>v+1);
    } catch (failure) {setError(errorMessage(failure));}
    finally {setBusy(false);}
  }
  return <div className="cc-stack">
    <form className="cc-card cc-filters" onSubmit={async event=>{
      event.preventDefault();
      setBusy(true);setError('');setNotice('');
      try {
        if(channel==='site') setStudents((await api<{rows:Student[]}>({action:'admins:search',search:term})).rows);
        else {
          const subject=term.trim().replace(/[۰-۹٠-٩]/g,d=>String(d.charCodeAt(0)-(d>='۰'?0x6f0:0x660)));
          const previous=await api<{grant:AdminGrant|null;name?:string}>({action:'admins:get',channel,subject});
          select({...previous.grant,subject,name:previous.name,revision:previous.grant?.revision??null,permissions:previous.grant?.permissions??[]});
        }
      } catch(failure){setError(errorMessage(failure));}
      finally {setBusy(false);}
    }}>
      <label>{channel==='site'?'جست‌وجو با شمارهٔ دانشجویی':'آیدی عددی تلگرام'}<input value={term} onChange={event=>setTerm(event.target.value)} dir="ltr" inputMode="numeric" required maxLength={20}/></label>
      <button className="cc-button" disabled={busy}>{channel==='site'?'جست‌وجو':'انتخاب ادمین'}</button>
    </form>
    {students&&<div className="cc-card cc-actions">{students.length?students.map(person=><button type="button" className="cc-button" key={person.id} disabled={busy}
      onClick={async()=>{
        setBusy(true);setError('');
        try {
          const {grant}=await api<{grant:AdminGrant|null}>({action:'admins:get',channel,subject:person.id});
          select({...grant,subject:person.id,name:person.name,revision:grant?.revision??null,permissions:grant?.permissions??[]});
        } catch(failure){setError(errorMessage(failure));}
        finally {setBusy(false);}
      }}>{person.name} · <bdi>{person.studentNumber}</bdi></button>):'حساب دانشجویی فعالی پیدا نشد.'}</div>}
    {error&&<p role="alert" className="cc-error">{error}</p>}
    {notice&&<p role="status">{notice}</p>}
    {records.value?<section className="cc-card cc-stack"><h2>{labels[channel]}</h2>
      {records.value.rows.length?records.value.rows.map(row=><div className="cc-actions" key={row.subject}>
        <bdi>{row.name??row.subject}</bdi>{channel==='bot' && row.name && <bdi>{row.subject}</bdi>}
        <button type="button" className="cc-button" disabled={busy} onClick={()=>select(row)}>ویرایش مجوزها</button>
      </div>):<p>ادمینی برای این بخش تعریف نشده است.</p>}
      <div className="cc-actions"><button type="button" className="cc-button" disabled={!page||busy} onClick={()=>setPage(v=>v-1)}>قبلی</button>
        <button type="button" className="cc-button" disabled={!records.value.more||busy} onClick={()=>setPage(v=>v+1)}>بعدی</button></div>
    </section>:<LoadState error={records.error} retry={records.retry}/>}
    {draft&&<div className="cc-card cc-stack">
      <h2>مجوزهای <bdi>{draft.name??draft.subject}</bdi>{channel==='bot' && draft.name && <> · <bdi>{draft.subject}</bdi></>}</h2>
      <p>مجوزهای ویرایش، دسترسی به اطلاعات همان بخش را هم فعال می‌کنند.</p>
      {groups.map(([group,options])=><fieldset className="cc-admin-rights" key={group}><legend>{group}</legend>
        {options.map(([id,label])=><label key={id}><input type="checkbox" checked={draft.permissions.includes(id)} disabled={busy}
          onChange={event=>setDraft({...draft,permissions:event.target.checked?[...draft.permissions,id]:draft.permissions.filter(right=>right!==id)})}/>{label}</label>)}
      </fieldset>)}
      {channel==='site' && <>
        <button type="button" className="cc-button" disabled={busy} onClick={()=>{
          // Only selections survive a catalog refresh. Empty branches may no longer exist.
          setDraft({...draft,permissions:rights,branches:[]});
          brandCatalog.retry();
        }}>به‌روزرسانی فهرست مجوزهای برند‌هاب</button>
        {tree ? <BrandRights key={draft.subject} catalog={tree} permissions={rights} branches={draft.branches??[]}
          change={(permissions,branches)=>setDraft({...draft,permissions,branches})} busy={busy}/> :
          brandCatalog.value ? <p role="alert">فهرست بخش‌ها ناقص است. آن را به‌روزرسانی کنید.</p> :
          <LoadState error={brandCatalog.error} retry={brandCatalog.retry}/>}
        {incomplete && <p role="status">برای هر بخش فعال، دست‌کم یک مورد یا دسترسی کامل را انتخاب کنید.</p>}
      </>}
      <div className="cc-actions"><button type="button" className="cc-button cc-primary" disabled={busy||!draft.permissions.length||incomplete||(channel==='site'&&!tree)} onClick={()=>void save(draft.permissions)}>ذخیرهٔ مجوزها</button>
        {draft.revision&&<button type="button" className="cc-button" disabled={busy} onClick={()=>void save([])}>لغو دسترسی</button>}
        <button type="button" className="cc-button" disabled={busy} onClick={()=>setDraft(undefined)}>انصراف</button></div>
    </div>}
  </div>;
}
