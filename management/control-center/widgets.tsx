import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { ControlCell, ControlPage, ControlRow } from '../../portal/control-center';
import { api, errorMessage } from './api';

export const numbers = new Intl.NumberFormat('fa-IR');
export const times = new Intl.DateTimeFormat('fa-IR',{timeZone:'Asia/Tehran',dateStyle:'medium',timeStyle:'short'});
export type Query = Record<string, unknown> & {action:string};
export const rangeOptions = [['today','امروز'],['7d','۷ روز اخیر'],['30d','۳۰ روز اخیر'],['90d','۹۰ روز اخیر']] as const;
export const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Tehran',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());

export function useData<T>(payload: Query, revision = 0, enabled = true) {
  const key = JSON.stringify(payload);
  const [snapshot,setSnapshot] = useState<{key:string; revision:number; value?:T; error?:string}>();
  const [retry,setRetry] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api<T>(JSON.parse(key),controller.signal).then(
      value=>{if(!controller.signal.aborted)setSnapshot({key, revision, value});},
      failure=>{if(!controller.signal.aborted)setSnapshot({key, revision, error:errorMessage(failure)});},
    );
    return () => controller.abort();
  },[enabled,key,revision,retry]);
  const current = enabled && snapshot?.key===key && snapshot.revision===revision ? snapshot : undefined;
  return {value:current?.value,error:current?.error,retry:()=>{setSnapshot(undefined);setRetry(count=>count+1);}};
}

export function LoadState({error,retry}: {error?:string;retry?:()=>void}) {
  return <div className="cc-card cc-state" role="status">{error??'در حال دریافت اطلاعات…'}
    {error && retry && <button className="cc-button" type="button" onClick={retry}>تلاش دوباره</button>}</div>;
}

export const displayCell = (value:ControlCell) =>
  value===null ? 'ثبت نشده' : typeof value==='number' ? numbers.format(value) : typeof value==='boolean' ? value?'بله':'خیر' : value;

export function Overlay({title,label,drawer=false,children,onClose}: {
  title:ReactNode;label:string;drawer?:boolean;children:ReactNode;onClose:()=>void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => { if (element.open) element.close(); };
  },[]);
  return <dialog ref={dialog} className={drawer?'cc-dialog cc-drawer':'cc-dialog'} aria-label={label}
    onCancel={event=>{event.preventDefault();onClose();}}
    onClick={event=>{if(event.target===event.currentTarget) onClose();}}>
    <div className="cc-dialog-box">
      <header className="cc-dialog-header">
        <h2>{title}</h2><button className="cc-icon-button" type="button" aria-label="بستن" onClick={onClose}>×</button>
      </header>
      <div className="cc-dialog-body">{children}</div>
    </div>
  </dialog>;
}

export function LongText({title,text,inline=false}: {title:string;text:string;inline?:boolean}) {
  const [open,setOpen]=useState(false);
  const [clipped,setClipped]=useState(false);
  const preview=useRef<HTMLElement>(null);
  useEffect(()=>{
    const node=preview.current;
    if (!node) return;
    let active=true;
    const measure=()=>{if(active)setClipped(node.scrollHeight>node.clientHeight+1);};
    const observer=new ResizeObserver(measure);
    observer.observe(node);
    void document.fonts.ready.then(measure);
    measure();
    return ()=>{active=false;observer.disconnect();};
  },[inline,text]);
  const button=<button className="cc-button cc-more" type="button" onClick={()=>setOpen(true)}>مشاهده بیشتر</button>;
  const overlay=open&&<Overlay title={title} label={title} onClose={()=>setOpen(false)}>
    <p className="cc-long-text" dir="auto">{text}</p>
  </Overlay>;
  if (inline) return <div className="cc-inline-preview">
    <bdi ref={preview} className="cc-text-preview">{text}</bdi>
    {clipped&&button}
    {overlay}
  </div>;
  if ([...text].length<=120 && (text.match(/\n/g)?.length??0)<3) return <bdi>{text}</bdi>;
  return <>
    <bdi className="cc-text-preview">{text}</bdi>
    {button}
    {overlay}
  </>;
}

export function Rows({columns,rows,actions,tableClass,inlinePreviewColumn}: {tableClass?:string;columns:readonly string[];rows:ControlRow[];actions?:(row:ControlRow)=>ReactNode;inlinePreviewColumn?:number}) {
  if (!rows.length) return <div className="cc-card cc-state" role="status">رکوردی برای نمایش پیدا نشد.</div>;
  return <div className="cc-card cc-table-wrap" tabIndex={0} role="region" aria-label="جدول نتایج">
    <table className={tableClass}><thead><tr>{columns.map(column=><th key={column} scope="col">{column}</th>)}{actions&&<th scope="col">عملیات</th>}</tr></thead>
      <tbody>{rows.map(row=><tr key={row.id}>{row.cells.map((cell,index)=><td key={index}>{typeof cell==='string'
        ?<LongText title={columns[index]??'جزئیات'} text={cell} inline={index===inlinePreviewColumn}/>:<bdi>{displayCell(cell)}</bdi>}</td>)}
        {actions&&<td className="cc-row-actions"><div className="cc-actions">{actions(row)}</div></td>}</tr>)}</tbody></table>
  </div>;
}

export type Filter = {key:string;label:string;options?:readonly (readonly [string,string])[];type?:'search'|'date'};
export function PagedTable({action,columns,filters=[],initial={},fixed={},revision=0,actions,tableClass}: {
  tableClass?:string;action:string;columns:readonly string[];filters?:Filter[];initial?:Record<string,string>;fixed?:Record<string,unknown>;revision?:number;
  actions?:(row:ControlRow)=>ReactNode;
}) {
  const [form,setForm] = useState(initial);
  const [applied,setApplied] = useState(initial);
  const [page,setPage] = useState(1);
  const request = useData<ControlPage>({action,...fixed,...applied,page},revision);
  return <div className="cc-stack">
    {filters.length>0&&<form className="cc-card cc-filters" onSubmit={event=>{event.preventDefault();setPage(1);setApplied(form);}}>
      {filters.map(filter=><label key={filter.key}>{filter.label}{filter.options
        ?<select value={form[filter.key]??''} onChange={event=>setForm({...form,[filter.key]:event.target.value})}>
          <option value="">همه</option>{filter.options.map(([value,label])=><option key={value} value={value}>{label}</option>)}</select>
        :<input type={filter.type??'search'} value={form[filter.key]??''} maxLength={100} onChange={event=>setForm({...form,[filter.key]:event.target.value})}/>}</label>)}
      <button className="cc-button" type="submit">اعمال فیلتر</button>
    </form>}
    {request.value ? <Rows columns={columns} rows={request.value.rows} actions={actions} tableClass={tableClass}/> : <LoadState error={request.error} retry={request.retry}/>}
    <div className="cc-actions">
      <button className="cc-button" disabled={page<=1} onClick={()=>setPage(value=>value-1)}>صفحهٔ قبل</button>
      <span>صفحهٔ {numbers.format(page)}</span>
      <button className="cc-button" disabled={!request.value?.more} onClick={()=>setPage(value=>value+1)}>صفحهٔ بعد</button>
    </div>
  </div>;
}

export function ActionBox({title,children,onCancel,onConfirm,danger=false,label='تأیید'}: {
  title:string;children?:ReactNode;onCancel:()=>void;onConfirm:()=>Promise<void>;danger?:boolean;label?:string;
}) {
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  return <form className="cc-card cc-stack" aria-label={title} onSubmit={async event=>{
    event.preventDefault();
    if(busy)return;
    setBusy(true);setError('');
    try {await onConfirm();} catch(failure){setError(errorMessage(failure));} finally{setBusy(false);}
  }}>
    <h2>{title}</h2>{children}{error&&<p role="alert" className="cc-error">{error}</p>}
    <div className="cc-actions"><button className={'cc-button '+(danger?'cc-danger':'cc-primary')} type="submit" disabled={busy}>{busy?'در حال ثبت…':label}</button>
      <button className="cc-button" type="button" onClick={onCancel} disabled={busy}>انصراف</button></div>
  </form>;
}

export function Notice({children}: {children:ReactNode}) { return <p className="cc-notice" role="status">{children}</p>; }
