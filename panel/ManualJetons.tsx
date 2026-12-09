import { useEffect, useRef, useState } from 'react';
import { controlCenterEndpoint } from '../portal/control-center';
import { jetonAmountError, jetonGrantLabel, jetonOperations, jetonStep, maxJetonGrant, validJetonAmount, type JetonOperation } from '../portal/jetons';

type Recipient = {id:string;name:string;username:string;studentNumber:string|null};
const numbers = new Intl.NumberFormat('fa-IR');

async function request<T>(body:Record<string,unknown>, signal:AbortSignal): Promise<T> {
  const response=await fetch(controlCenterEndpoint,{method:'POST',credentials:'same-origin',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify(body),signal});
  const data=await response.json();
  if (!response.ok) throw new Error(data.error??'عملیات انجام نشد.');
  return data as T;
}

export function ManualJetons({onClose,operations=['add','remove']}: {onClose:()=>void;operations?:readonly JetonOperation[]}) {
  const dialog=useRef<HTMLDialogElement>(null);
  const active=useRef<AbortController|null>(null);
  const [operation,setOperation]=useState<JetonOperation>();
  const [term,setTerm]=useState('');
  const [results,setResults]=useState<{rows:Recipient[];more:boolean}>();
  const [selected,setSelected]=useState<Recipient>();
  const [amount,setAmount]=useState('');
  const [confirmation,setConfirmation]=useState<{amount:number;requestId:string}>();
  const [done,setDone]=useState('');
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const remove=operation==='remove';
  const operationLabel=operation ? jetonOperations[operation] : jetonGrantLabel;
  useEffect(()=>{
    const element=dialog.current!;
    element.showModal();
    return ()=>{active.current?.abort();element.close();};
  },[]);

  async function run<T>(body:Record<string,unknown>, receive:(value:T)=>void) {
    if (active.current) return;
    const controller=new AbortController();
    active.current=controller;
    setBusy(true);setError('');
    try { receive(await request<T>(body,controller.signal)); }
    catch(failure) {
      if (!controller.signal.aborted) setError(failure instanceof TypeError ? 'ارتباط با سامانه برقرار نشد.' : (failure as Error).message);
    } finally {
      active.current=null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  return <dialog ref={dialog} className="panel-jetons" aria-labelledby="jeton-heading" onCancel={event=>{
    event.preventDefault(); if (!busy) onClose();
  }}>
    <div className="panel-jeton-content">
      <h2 id="jeton-heading">{jetonGrantLabel}</h2>
      {!operation?<div className="panel-jeton-actions">
        {Object.entries(jetonOperations).filter(([key])=>operations.some(op=>op===key)).map(([key,label])=><button type="button" className="button" key={key}
          onClick={()=>setOperation(key as JetonOperation)}>{label}</button>)}
      </div>:done?<p role="status">{done}</p>:selected ? confirmation
        ?<form onSubmit={event=>{
          event.preventDefault();
          void run<{amount:number}>({action:remove?'jetons:debit':'jetons:grant',id:selected.id,...confirmation},
            value=>setDone(`${numbers.format(value.amount)} ژتون ${remove?'از':'به'} حساب ${selected.name} ${remove?'کم':'اضافه'} شد.`));
        }}>
          <p>{remove?'کاهش':'افزایش'} {numbers.format(confirmation.amount)} ژتون حساب {selected.name} (<bdi>{selected.username}</bdi>) را تأیید می‌کنید؟</p>
          <div className="panel-jeton-actions">
            <button type="submit" className="button primary" disabled={busy}>{busy?'در حال ثبت…':'تأیید '+operationLabel}</button>
            <button type="button" className="button" disabled={busy} onClick={()=>{setConfirmation(undefined);setError('');}}>ویرایش مقدار</button>
          </div>
        </form>
        :<form onSubmit={event=>{
          event.preventDefault();
          const value=Number(amount);
          if (!validJetonAmount(value)) {setError(jetonAmountError);return;}
          setError('');setConfirmation({amount:value,requestId:crypto.randomUUID()});
        }}>
          <p>{selected.name} · <bdi>{selected.username}</bdi></p>
          <label>تعداد ژتون (مضرب ۵)<input type="number" inputMode="numeric" min={jetonStep} step={jetonStep}
            max={maxJetonGrant} required value={amount} onChange={event=>setAmount(event.target.value)}/></label>
          <div className="panel-jeton-actions"><button type="submit" className="button primary">بررسی و تأیید</button>
            <button type="button" className="button" onClick={()=>{setSelected(undefined);setError('');}}>تغییر حساب</button></div>
        </form>
        :<>
          <h3>{operationLabel}</h3>
          <form onSubmit={event=>{
            event.preventDefault();setResults(undefined);
            void run<{rows:Recipient[];more:boolean}>({action:'jetons:recipients',search:term.trim()},setResults);
          }}>
            <label>جست‌وجو در حساب‌های فعال<input type="search" maxLength={100}
              placeholder="نام، نام کاربری یا شمارهٔ دانشجویی" value={term} onChange={event=>setTerm(event.target.value)}/></label>
            <button type="submit" className="button" disabled={busy}>{busy?'در حال جست‌وجو…':'جست‌وجو'}</button>
          </form>
          {results&&(results.rows.length?<ul>{results.rows.map(row=><li key={row.id}><button className="button" type="button"
            onClick={()=>{setSelected(row);setAmount('');setError('');}}>{row.name} · <bdi>{row.username}</bdi>
            {row.studentNumber&&<> · <bdi>{row.studentNumber}</bdi></>}</button></li>)}</ul>:<p>حساب فعالی پیدا نشد.</p>)}
          {results?.more&&<p>برای پیدا کردن حساب مورد نظر، عبارت دقیق‌تری وارد کنید.</p>}
        </>}
      {error&&<p role="alert">{error}</p>}
      <div className="panel-jeton-actions">
        {operation&&<button type="button" className="button" disabled={busy} onClick={()=>{
          setOperation(undefined);setSelected(undefined);setConfirmation(undefined);setDone('');setError('');
        }}>انتخاب عملیات دیگر</button>}
        <button type="button" className="button" onClick={onClose} disabled={busy}>بستن</button>
      </div>
    </div>
  </dialog>;
}
