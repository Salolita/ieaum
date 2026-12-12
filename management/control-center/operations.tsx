import { StudentAccountOverlay } from './student-account';
import { useEffect, useRef, useState } from 'react';
import type { ControlRow } from '../../portal/control-center';
import { attendanceAccountStatus, attendanceDuration, attendanceStatus, type ManagedAttendee } from '../../portal/client/utils/erae-attendance';
import { api, downloadCsv, errorMessage } from './api';
import { ActionBox, LoadState, Notice, PagedTable, Rows, rangeOptions, useData, type Filter } from './widgets';

const userFields = ['نام و نام خانوادگی','نام کاربری','شمارهٔ دانشجویی','نوع حساب','وضعیت بررسی','وضعیت حساب','تلگرام','زمان درخواست'];
const roleFilter:Filter = {key:'role',label:'نوع حساب',options:[['student','دانشجو'],['teacher','استاد']]};
const accountSearch:Filter = {key:'search',label:'نام، نام کاربری یا شمارهٔ دانشجویی',type:'search'};
const operations:Record<string,string> = {enable:'فعال‌سازی',disable:'غیرفعال‌سازی',delete:'حذف دائمی',
  approve:'تأیید درخواست',reject:'لغو و حذف درخواست',reply:'پاسخ',participants:'شرکت‌کنندگان'};
type FormAction = {row:ControlRow;command:string};
const deliveryText = (delivery?:string) => delivery==='sent'?' اعلان تلگرام ارسال شد.' : delivery==='failed'?' تغییر ثبت شد و ارسال اعلان ناموفق بود.'
  : delivery==='unlinked'?' حساب به تلگرام متصل نیست.':'';

export function AccountPage({review,editable=true,owner=false}: {review:boolean;editable?:boolean;owner?:boolean}) {
  const [revision,setRevision] = useState(0);
  const [student,setStudent] = useState<ControlRow>();
  const [selected,setSelected] = useState<FormAction>();
  const [reason,setReason] = useState('');
  const [message,setMessage] = useState('');
  return <div className="cc-stack">
    {message&&<Notice>{message}</Notice>}
    {selected&&<ActionBox title={operations[selected.command] + ' «' + selected.row.cells[0] + '»'} danger={selected.command==='reject'}
      label={operations[selected.command]} onCancel={()=>setSelected(undefined)} onConfirm={async()=>{
        const result = await api<{status?:string;outcome?:string;delivery?:string}>({
          action:(review?'review:':'account:')+selected.command,id:selected.row.id,reason,
        });
        setMessage(result.status ?? ((result.outcome==='unchanged'?'حساب همین وضعیت را دارد.':'وضعیت حساب ثبت شد.') + deliveryText(result.delivery)));
        setSelected(undefined);setRevision(value=>value+1);
      }}>
      {selected.command==='reject'&&<p>پروندهٔ ثبت‌نام، حساب ورود و داده‌های وابستهٔ این درخواست پاک می‌شوند.</p>}
      {selected.command==='disable'&&<label>علت غیرفعال‌سازی<textarea required maxLength={600} value={reason} onChange={event=>setReason(event.target.value)}/></label>}
    </ActionBox>}
    <PagedTable action={review?'account-reviews':'accounts'} columns={userFields} revision={revision}
      filters={[accountSearch,roleFilter,...(review?[{key:'range',label:'زمان درخواست',options:rangeOptions}]
        :[{key:'active',label:'وضعیت حساب',options:[['true','فعال'],['false','غیرفعال']] as const}])]}
      actions={row=><>
        {!review && row.cells[3]==='دانشجو' && <button className="cc-button" type="button" onClick={()=>setStudent(row)}>اطلاعات دانشجو</button>}
        {editable && row.actions?.map(command=><button type="button" key={command} className="cc-button"
          onClick={()=>{setReason('');setSelected({row,command});}}>{operations[command]}</button>)}
      </>}/>
    {student&&<StudentAccountOverlay id={student.id} owner={owner} editable={editable} close={()=>setStudent(undefined)}
      onChange={notice=>{setMessage(notice);setRevision(value=>value+1);}}/>}
  </div>;
}

export function CommentsPage({query,editable=true}: {query:URLSearchParams;editable?:boolean}) {
  const [revision,setRevision] = useState(0);
  const [selected,setSelected] = useState<FormAction>();
  const [message,setMessage] = useState('');
  return <div className="cc-stack">
    {selected&&<ActionBox title={operations[selected.command]+' دیدگاه «'+selected.row.cells[0]+'»'} danger={selected.command==='delete'}
      onCancel={()=>setSelected(undefined)} onConfirm={async()=>{
        await api({action:'comment:'+selected.command,id:selected.row.id,message});
        setSelected(undefined);setRevision(value=>value+1);
      }}>
      {selected.command==='reply'?<label>متن پاسخ<textarea required maxLength={1200} value={message} onChange={event=>setMessage(event.target.value)}/></label>
        :<p>دیدگاه انتخاب‌شده برای همیشه پاک می‌شود.</p>}
    </ActionBox>}
    <PagedTable action="comments" columns={['نام','شیوهٔ ارسال','متن','پاسخ مدیر','زمان']} revision={revision}
      initial={{range:query.get('range')??''}} fixed={query.get('unanswered')==='true'?{unanswered:true}:{}}
      filters={[{key:'search',label:'جست‌وجو در نام یا متن'},{key:'visibility',label:'شیوهٔ ارسال',options:[['public','عمومی'],['private','خصوصی']]},{key:'range',label:'بازه',options:rangeOptions}]}
      actions={row=>row.actions?.filter(command=>editable||command==='participants').map(command=><button key={command} className="cc-button" onClick={()=>{setMessage(String(row.cells[3]??''));setSelected({row,command});}}>{operations[command]}</button>)}/>
  </div>;
}

export function PresentationsPage({initialId,editable=true}: {initialId?:string;editable?:boolean}) {
  const [revision,setRevision] = useState(0);
  const [selected,setSelected] = useState<FormAction>();
  const [roster,setRoster] = useState<{id:string;title:string;canRemove:boolean}|undefined>(initialId
    ? {id:initialId,title:'حضور ارائه',canRemove:editable} : undefined);
  return <div className="cc-stack">
    {selected&&<ActionBox title={operations[selected.command]+' «'+selected.row.cells[0]+'»'} danger={selected.command==='delete'}
      onCancel={()=>setSelected(undefined)} onConfirm={async()=>{
        await api({action:'presentation:'+selected.command,id:selected.row.id});
        if(roster?.id===selected.row.id)setRoster(undefined);
        setSelected(undefined);setRevision(value=>value+1);
      }}>
      {selected.command==='delete'&&<p>ارائه و داده‌های وابسته برای همیشه پاک می‌شوند.</p>}
      {selected.command==='disable'&&<p>دسترسی شرکت‌کنندگان این ارائه غیرفعال می‌شود.</p>}
    </ActionBox>}
    <PagedTable tableClass="cc-presentation-table" action="presentations" columns={['عنوان','سازنده','انتشار','دسترسی','تعداد اسلاید','انقضا']} revision={revision}
      filters={[{key:'search',label:'عنوان ارائه'},{key:'published',label:'انتشار',options:[['true','منتشرشده'],['false','پیش‌نویس']]},
        {key:'moderation_disabled',label:'دسترسی',options:[['false','فعال'],['true','غیرفعال']]}]}
      actions={row=>row.actions?.filter(command=>editable||command==='participants').map(command=><button className="cc-button" key={command} onClick={()=>{
        if(command==='participants')setRoster({id:row.id,title:String(row.cells[0]),canRemove:editable && (row.actions?.includes('disable')??false)});
        else setSelected({row,command});
      }}>{operations[command]}</button>)}/>
    {roster&&<Participants key={roster.id} {...roster} close={()=>setRoster(undefined)}/>}
  </div>;
}

function Participants({id,title,close,canRemove}: {id:string;title:string;close:()=>void;canRemove:boolean}) {
  const [revision,setRevision] = useState(0);
  const [target,setTarget] = useState<ManagedAttendee>();
  const [notice,setNotice] = useState('');
  const [busy,setBusy] = useState(false);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const result = useData<{runId:string;participants:ManagedAttendee[]}>({action:'presentation:participants',id},revision);
  return <div className="cc-card cc-stack">
    <h2 ref={heading} tabIndex={-1}>شرکت‌کنندگان · {title}</h2>
    <div className="cc-actions">
      <button className="cc-button" onClick={close}>بستن فهرست</button>
      <button className="cc-button" disabled={busy||!result.value} onClick={async()=>{
        setBusy(true);setNotice('');
        try {await downloadCsv({action:'presentation:attendance',id},'erae-tori-attendance.csv');setNotice('فایل CSV آماده شد.');}
        catch(error){setNotice(errorMessage(error));}finally{setBusy(false);}
      }}>دانلود CSV حضور</button>
      <button className="cc-button" onClick={()=>{setTarget(undefined);setRevision(value=>value+1);}}>تازه‌سازی</button>
    </div>
    {notice&&<Notice>{notice}</Notice>}
    {target&&result.value&&<ActionBox title={'حذف «'+target.name+'» از این اجرا'} onCancel={()=>setTarget(undefined)} onConfirm={async()=>{
      await api({action:'presentation:remove',id,participantId:target.id,runId:result.value!.runId});
      setTarget(undefined);setRevision(value=>value+1);
    }}/>}
    {result.value?<Rows tableClass="cc-attendance-table" columns={['نام','شمارهٔ دانشجویی','وضعیت حساب در پلتفرم','مدت حضور','حضور فعال']}
      rows={result.value.participants.map((p,index)=>({id:p.id??'past-'+index,cells:[p.name,p.studentNumber,p.accountStatus ? attendanceAccountStatus(p.accountStatus) : 'در دسترس نیست',attendanceDuration(p.seconds),attendanceStatus(p.active)]}))}
      actions={canRemove?row=>{
        const person = result.value?.participants.find(item=>item.id===row.id);
        return person&&<button className="cc-button" onClick={()=>setTarget(person)}>حذف از این اجرا</button>;
      }:undefined}/>:<LoadState error={result.error} retry={result.retry}/>}
  </div>;
}
