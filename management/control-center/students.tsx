import { useState } from 'react';
import type { ControlCell } from '../../portal/control-center';
import { topicGroups, type Topic, type TopicKind } from '../../portal/talent/catalog';
import { api, downloadCsv, errorMessage } from './api';
import { LoadState, Notice, numbers, PagedTable, rangeOptions, Rows, useData } from './widgets';

type AndazRow = { name:string; username:string; studentNumber:string|null; courses:{title:string;credits:number}[] };
export function AndazPage() {
  const [draft,setDraft] = useState('');
  const [search,setSearch] = useState('');
  const [pages,setPages] = useState(['']);
  const [format,setFormat] = useState<'passed'|'eligible'>('passed');
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const result = useData<{rows:AndazRow[];next:string;columns?:string[];cohort?:number}>({
    action:'andaz:report',format:format==='passed'?'preview':'eligible-preview',search,cursor:pages.at(-1),
  });
  return <div className="cc-stack">
    <form className="cc-card cc-filters" onSubmit={event=>{event.preventDefault();setPages(['']);setSearch(draft.trim());setStatus('');}}>
      <label>نام، نام کاربری یا شمارهٔ دانشجویی<input type="search" maxLength={100} value={draft} onChange={event=>setDraft(event.target.value)}/></label>
      <button className="cc-button" type="submit">جست‌وجو</button>
    </form>
    <div className="cc-andaz-export">
      <label>نوع خروجی<select value={format} onChange={event=>{setFormat(event.target.value as typeof format);setPages(['']);}}>
        <option value="passed">درس‌های گذرانده</option><option value="eligible">دروس واجد شرایط ترم آینده</option></select></label>
      <button className="cc-button" disabled={busy} onClick={async()=>{
        setBusy(true);setStatus('');
        try {await downloadCsv({action:'andaz:report',format,search},'andaz-'+format+'.csv');setStatus('فایل CSV آماده شد.');}
        catch(error){setStatus(errorMessage(error));}finally{setBusy(false);}
      }}>دانلود CSV</button>
    </div>
    <Notice>{status||'خروجی شامل همهٔ نتیجه‌های آخرین جست‌وجوی اعمال‌شده است.'}</Notice>
    {result.value ? format==='passed'?
      <><Rows columns={['نام و نام خانوادگی','نام کاربری','شمارهٔ دانشجویی','تعداد درس','دروس گذرانده']} inlinePreviewColumn={4}
        rows={result.value.rows.map(row=>({id:row.username,cells:[row.name,row.username,row.studentNumber,row.courses.length,
          row.courses.map(course=>course.title+' ('+numbers.format(course.credits)+' واحد)').join('، ')]}))}/>
        <div className="cc-actions"><button className="cc-button" disabled={pages.length<2} onClick={()=>setPages(pages.slice(0,-1))}>صفحهٔ قبل</button>
          <span>صفحهٔ {numbers.format(pages.length)}</span>
          <button className="cc-button" disabled={!result.value.next} onClick={()=>setPages([...pages,result.value!.next])}>صفحهٔ بعد</button></div></>
      : <><Notice>دانشجویان بررسی‌شده: {numbers.format(result.value.cohort??0)}. واجد شرایط بودن از دروس ثبت‌شده محاسبه می‌شود.</Notice>
        <Rows columns={result.value.columns??[]} rows={(result.value.rows as unknown as ControlCell[][]).map((row,index)=>({id:String(index),cells:row}))}/></>
      : <LoadState error={result.error} retry={result.retry}/>}
  </div>;
}

export function TalentPage({initialRange,editable=true}: {initialRange:string;editable?:boolean}) {
  const [tab,setTab] = useState<'request'|'skills'|'delivery'|'topics'>('request');
  const columns = tab==='request'?['موضوع','نوع','وضعیت','زمان ثبت']:
    tab==='skills'?['مهارت','تازه‌سازی']:['نوع پیام','وضعیت','تعداد تلاش','زمان ثبت'];
  return <div className="cc-stack">
    <div className="cc-actions">
      {([['request','درخواست‌های یادگیری'],['skills','مهارت‌ها'],['delivery','وضعیت تحویل اعلان'],['topics','مدیریت موضوعات']] as const).map(([key,label])=>
        <button className="cc-button" key={key} aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}
    </div>
    {tab==='topics'?<TalentTopics editable={editable}/>:<PagedTable key={tab} action="talent" fixed={{kind:tab}} columns={columns} initial={{range:initialRange}}
      filters={[{key:'range',label:'بازه',options:rangeOptions},...(tab==='request'?[{key:'search',label:'موضوع'},
        {key:'state',label:'وضعیت',options:[['open','باز'],['matched','تطبیق‌شده'],['cancelled','لغوشده']] as const}]:[])]}/>}
  </div>;
}

function TalentTopics({editable}:{editable:boolean}) {
  const [kind,setKind]=useState<TopicKind>('skill');
  const [category,setCategory]=useState('');
  const [title,setTitle]=useState('');
  const [status,setStatus]=useState('');
  const [busy,setBusy]=useState(false);
  const topics=useData<{topics:Topic[]}>({action:'talent:topics'});
  return <div className="cc-stack">
    {editable&&<form className="cc-card cc-stack" onSubmit={async event=>{
      event.preventDefault();
      if(busy)return;
      setBusy(true);setStatus('');
      try {await api({action:'talent:topic-add',kind,category,title});setTitle('');setStatus('موضوع به هر دو فهرست اضافه شد.');topics.retry();}
      catch(error){setStatus(errorMessage(error));}finally{setBusy(false);}
    }}>
      <h2>افزودن موضوع به استعداد و علاقه</h2>
      <div className="cc-form-grid">
        <label>نوع موضوع<select value={kind} onChange={event=>{setKind(event.target.value as TopicKind);setCategory('');}}>
          <option value="skill">مهارت</option><option value="course">درس</option>
        </select></label>
        <label>دسته<select required value={category} onChange={event=>setCategory(event.target.value)}>
          <option value="">انتخاب دسته</option>
          {topicGroups[kind].map(group=><option key={group.id} value={group.id}>{group.title}</option>)}
        </select></label>
        <label>عنوان<input value={title} required maxLength={120} onChange={event=>setTitle(event.target.value)}/></label>
      </div>
      <button className="cc-button cc-primary" type="submit" disabled={busy||!editable}>{busy?'در حال ثبت…':'افزودن موضوع'}</button>
      {status&&<Notice>{status}</Notice>}
    </form>}
    {topics.value?<Rows columns={['موضوع','نوع','دسته']} rows={topics.value.topics.map(topic=>({id:topic.id,
      cells:[topic.title,topic.kind==='skill'?'مهارت':'درس',topicGroups[topic.kind].find(group=>group.id===topic.category)?.title??topic.category]}))}/>
      :<LoadState error={topics.error} retry={topics.retry}/>}
  </div>;
}

export function NotesPage({editable=true}:{editable?:boolean}) {
  const [url,setUrl] = useState('');
  const [revision,setRevision] = useState(0);
  const [status,setStatus] = useState('');
  const [busy,setBusy] = useState(false);
  const current = useData<{configured:boolean;privateInvite:boolean}>({action:'notes:read'},revision);
  async function save(next:string|null) {
    if (!editable) return;
    setBusy(true);setStatus('');
    try {await api({action:'notes:save',url:next});setUrl('');setRevision(value=>value+1);setStatus('تنظیمات ذخیره شد.');}
    catch(error){setStatus(errorMessage(error));}finally{setBusy(false);}
  }
  if(!current.value)return <LoadState error={current.error} retry={current.retry}/>;
  return <form className="cc-card cc-stack" onSubmit={event=>{event.preventDefault();void save(url.trim());}}>
    <p>{current.value.configured ? current.value.privateInvite?'لینک خصوصی گروه تنظیم شده است.':'لینک گروه تنظیم شده است.'
      :'لینک گروه هنوز تنظیم نشده است.'}</p>
    {editable&&<><label>لینک جدید گروه<input maxLength={240} value={url} onChange={event=>setUrl(event.target.value)} dir="ltr" placeholder="https://t.me/…" type="url" required/></label>
    <div className="cc-actions"><button className="cc-button cc-primary" disabled={busy||!editable}>ذخیرهٔ لینک گروه</button>
      <button className="cc-button" type="button" disabled={busy||!current.value.configured} onClick={()=>{if(window.confirm('لینک گروه برداشته شود؟'))void save(null);}}>حذف لینک</button></div></>}
      <a className="cc-button" href="/notes/">باز کردن جزوه‌خونه</a>
    {status&&<Notice>{status}</Notice>}
  </form>;
}

export function MenchakPage() {
  const [tab,setTab] = useState<'rooms'|'results'|'ranking'>('rooms');
  return <div className="cc-stack">
    <div className="cc-actions">{([['rooms','اتاق‌ها'],['results','نتایج ثبت‌شده'],['ranking','رنکینگ']] as const).map(([key,label])=>
      <button key={key} className="cc-button" aria-pressed={tab===key} onClick={()=>setTab(key)}>{label}</button>)}</div>
    {tab==='ranking'?<Ranking/>:tab==='results'?<PagedTable key={tab} action="menchak:results" columns={['اتاق','ژتون جایگاه اول','پایان رقابت']}
      filters={[{key:'range',label:'بازه',options:rangeOptions}]}/>:<PagedTable key={tab} action="menchak"
      columns={['اتاق','نوع بازی','وضعیت','بازیکن ثبت‌شده','ظرفیت','آخرین فعالیت']}
      filters={[{key:'mode',label:'نوع بازی',options:[['ranked','امتیازی'],['casual','دورهمی']]},
        {key:'status',label:'وضعیت',options:[['waiting','در انتظار'],['playing','در حال بازی'],['finished','پایان‌یافته'],['closed','بسته']]},
        {key:'range',label:'بازهٔ آخرین فعالیت',options:rangeOptions}]}/>}
  </div>;
}

function Ranking() {
  const [sort,setSort] = useState('points');
  const data = useData<{ranking:{rank:number;name:string;points:number;games:number}[]}>({action:'menchak:ranking',sort});
  return <div className="cc-stack">
    <label>رتبه‌بندی بر اساس<select value={sort} onChange={event=>setSort(event.target.value)}><option value="points">ژتون</option><option value="games">تعداد بازی</option></select></label>
    {data.value?<Rows columns={['رتبه','بازیکن','ژتون','بازی']} rows={data.value.ranking.map((row,index)=>({id:String(index),cells:[row.rank,row.name,row.points,row.games]}))}/>
      :<LoadState error={data.error} retry={data.retry}/>}
  </div>;
}
