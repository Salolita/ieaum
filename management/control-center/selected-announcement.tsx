import { useEffect, useRef, useState } from 'react';
import { QuizStudentPicker, type QuizStudent } from '../../portal/client/components/QuizStudentPicker';
import { QuizFeedback } from '../../portal/client/components/QuizReview';
import { api, errorMessage } from './api';

type Group = {id:string;name:string};
type Status = {state:'sending'|'sent';delivered:number|null;failed:number|null;remaining:number};
const directory: typeof api = (body,signal) => api({...body,action:'announcement:students'},signal);

export function SelectedAnnouncement() {
  const [selected,setSelected] = useState<string[]>([]);
  const [text,setText] = useState('');
  const [groups,setGroups] = useState<Group[]>([]);
  const [group,setGroup] = useState('');
  const [status,setStatus] = useState<Status>();
  const [sentId,setSentId] = useState('');
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState<{message:string;error?:boolean}>();
  const pending = useRef<{key:string;id:string}|undefined>(undefined);
  useEffect(()=>{void api<{groups:Group[]}>({action:'announcement:groups'}).then(data=>setGroups(data.groups),error=>
    setFeedback({message:errorMessage(error),error:true}));},[]);

  async function perform(action:()=>Promise<void>) {
    setBusy(true);setFeedback(undefined);
    try {await action();} catch(error){setFeedback({message:errorMessage(error),error:true});}
    finally {setBusy(false);}
  }

  return <section className="cc-card account-ui quiz-form">
    <h2>اطلاع‌رسانی به دانشجویان انتخابی</h2>
    <label className="quiz-field">متن پیام<textarea rows={5} maxLength={3800} value={text} onChange={event=>setText(event.target.value)}/></label>
    {groups.length > 0 && <div className="quiz-picker-search">
      <label className="quiz-field">گروه‌های ذخیره‌شده<select value={group} onChange={event=>setGroup(event.target.value)}>
        <option value="">انتخاب گروه</option>{groups.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      <button className="cc-button" disabled={busy||!group} onClick={()=>void perform(async()=>{
        const {group:result} = await api<{group:{students:QuizStudent[]}}>({action:'announcement:group-members',id:group});
        const merged = [...new Set([...selected,...result.students.map(student=>student.username)])];
        if (merged.length>100) throw Error('حداکثر ۱۰۰ دانشجو برای هر پیام انتخاب کنید.');
        if (!result.students.length) throw Error('این گروه دانشجوی فعالی ندارد.');
        setSelected(merged);
      })}>افزودن اعضای گروه</button>
    </div>}
    <QuizStudentPicker label="گیرندگان" management selected={selected} onChange={setSelected} request={directory}/>
    <button className="cc-button" disabled={busy||!selected.length||!text.trim()} onClick={()=>{
      if (!window.confirm(`پیام برای ${selected.length.toLocaleString('fa-IR')} دانشجوی انتخابی در صف تلگرام قرار گیرد؟`)) return;
      const audience = selected.join(',');
      const key = JSON.stringify([text.trim(),audience]);
      if (pending.current?.key!==key) pending.current={key,id:crypto.randomUUID()};
      const {id} = pending.current;
      void perform(async()=>{
        const result = await api<{id:string;queued?:number;unlinked?:number;status?:Status}>({action:'announcement:queue',id,text,audience});
        pending.current=undefined; setSentId(result.id);setStatus(result.status);setText('');
        setFeedback({message:result.queued===undefined?'درخواست قبلاً ثبت شده است.' :
          `${result.queued.toLocaleString('fa-IR')} پیام در صف ارسال · ${(result.unlinked ?? 0).toLocaleString('fa-IR')} حساب فاقد مقصد تلگرام.`});
      });
    }}>تأیید و ارسال در تلگرام</button>
    {sentId && <div className="quiz-review-heading"><button className="cc-button" disabled={busy} onClick={()=>void perform(async()=>{
      const data = await api<{status:Status}>({action:'announcement:status',id:sentId});setStatus(data.status);
    })}>تازه‌سازی وضعیت ارسال</button>
      {status && <p>{status.delivered ?? 0} موفق · {status.failed ?? 0} ناموفق · {status.remaining} در انتظار</p>}</div>}
    <QuizFeedback value={feedback}/>
  </section>;
}
