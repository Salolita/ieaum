import {useEffect, useState, type FormEvent} from 'react';
import {reportServiceAccess, trackServiceTime} from '../portal/service-access';
import {createRoot} from 'react-dom/client';
import {redeemSiteTicket, takeSiteTicket} from '../portal/client/utils/site-session';
import {normalizeTopic, talentChatPrefix, talentLoginPath, talentTitle, talentTopics, topicGroups, type Topic, type TopicKind} from '../portal/talent/catalog';
import {interestLevels, learningFocus, skillLevels, type Talent, type TalentDashboard, type InterestStatus} from '../portal/talent/model';
import './style.css';

const ticket=takeSiteTicket();
const bot='https://t.me/ieaumbot?start=talent';
const botChat=(id:string)=>'https://t.me/ieaumbot?start='+talentChatPrefix+id;
const numberFormat=new Intl.NumberFormat('fa-IR');
const statuses:Record<InterestStatus,string>={
  waiting:'در انتظار دانشجوی منطبق', unlisted:'در صف انتظار · موضوع خارج از فهرست',
  telegram:'در انتظار دسترسی تلگرام', notified:'پیشنهاد ارسال شد · در انتظار پاسخ',
  matched:'پذیرفته شد · گفت‌وگو در ربات', cancelled:'لغو شد',
};
type Mode='save'|'interest';
type Selection={key:string; title:string; kind:TopicKind; topic?:string};
type Fields={level:string; duration:string; unit:string; experience:string; portfolio:string; resume:string; focus:string; goal:string; need:string; preference:string};
const empty:Fields={level:'', duration:'', unit:'month', experience:'', portfolio:'', resume:'',focus:'basics',goal:'',need:'',preference:''};

class TalentError extends Error {
  constructor(message:string,readonly status:number) { super(message); }
}
async function request(action:string, input:object={}) {
  const response=await fetch('/api/account?talent=1',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({action:'talent:'+action,...input}),cache:'no-store',signal:AbortSignal.timeout(15000)})
    .catch(()=>{throw new TalentError('ارتباط با استعدادتو برقرار نشد. دوباره تلاش کنید.',503);});
  const result=await response.json().catch(()=>null);
  if (!response.ok || !result?.data) throw new TalentError(result?.error ?? 'استعدادتو در دسترس نیست.',response.status);
  return result as {data:TalentDashboard;topics?:Topic[];existing:boolean};
}
const errorText=(error:unknown)=> error instanceof Error ? error.message : 'انجام نشد. دوباره تلاش کنید.';
const levelLabel=(level:string)=>interestLevels.find(item=>item.id===level)?.label ?? level;

function TopicEditor({mode, talent, topics, busy, onSave, onClose}:{
  mode:Mode; talent?:Talent; topics:Topic[]; busy:boolean; onSave:(items:object[])=>void; onClose:()=>void;
}) {
  const known=talent && topics.find(topic=>topic.id===talent.topic_id);
  const existing:Selection|undefined=talent ? {key:talent.topic_id,title:talent.title,
    kind:known?.kind??(talent.topic_id.startsWith('skill:')?'skill':'course'),topic:known?.id} : undefined;
  const [kind,setKind]=useState<TopicKind>(existing?.kind ?? 'course');
  const [category,setCategory]=useState('');
  const [filter,setFilter]=useState('');
  const [manual,setManual]=useState(false);
  const [title,setTitle]=useState('');
  const [error,setError]=useState('');
  const [selection,select]=useState<Selection[]>(existing ? [existing] : []);
  const [details,setDetails]=useState<Record<string,Fields>>(talent ? {[talent.topic_id]:{...empty,...talent.details,duration:String(talent.details.duration)}} : {});
  const [editing,setEditing]=useState(Boolean(existing));
  const search=normalizeTopic(filter);
  const visible=topics.filter(topic=>topic.kind===kind && (!category || topic.category===category)
    && (!search || normalizeTopic(topic.title).includes(search)));
  const heading=talent ? 'ویرایش استعداد' : mode==='save' ? 'ثبت استعداد' : 'ثبت علاقه';

  function add(item:Selection) {
    if (selection.some(selected=>selected.key===item.key)) {setError('این موضوع قبلاً در انتخاب‌های شماست.');return false;}
    if (selection.length>=12) {setError('در هر نوبت می‌توانید تا ۱۲ موضوع انتخاب کنید.');return false;}
    select(previous=>[...previous,item]);setError('');
    return true;
  }

  function submit(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const items=selection.map(item=>{
      const fields=details[item.key] ?? empty;
      const duration=normalizeTopic(fields.duration);
      return {...fields,topic:item.topic,kind:item.kind,title:item.title,duration:/^[0-9]+$/.test(duration)?Number(duration):null};
    });
    if (mode==='save' && items.some(item=>item.duration===null)) {
      setError('مدت تجربه را به‌صورت عدد وارد کنید.');
      return;
    }
    onSave(items);
  }

  return <section className="talent-card talent-editor" aria-label={heading}>
    <h2>{heading}</h2>
    {error && <p role="alert" className="talent-error">{error}</p>}
    {!editing ? <>
      <div className="talent-actions" aria-label="نوع موضوع">
        {(['course','skill'] as const).map(value=><button key={value} type="button" className="button secondary" aria-pressed={kind===value}
          onClick={()=>{setKind(value);setCategory('');}}>{value==='course'?'درسی':'مهارتی'}</button>)}
      </div>
      <div className="talent-grid">
        <label>دسته<select value={category} onChange={event=>setCategory(event.target.value)}>
          <option value="">همهٔ دسته‌ها</option>
          {topicGroups[kind].map(group=><option key={group.id} value={group.id}>{group.title}</option>)}
        </select></label>
        <label>جست‌وجوی موضوع<input type="search" value={filter} onChange={event=>setFilter(event.target.value)} /></label>
      </div>
      {visible.length ? <ul className="talent-topics" aria-label="موضوع‌های فهرست">{visible.map(topic=>{
        const selected=selection.some(item=>item.key===topic.id);
        return <li key={topic.id}><label><input type="checkbox" checked={selected} onChange={event=>{
          if (event.target.checked) add({key:topic.id,title:topic.title,kind:topic.kind,topic:topic.id});
          else select(previous=>previous.filter(item=>item.key!==topic.id));
        }} /> {topic.title}</label></li>;
      })}</ul> : <p>موضوعی با این جست‌وجو پیدا نشد.</p>}
      <>
        <button type="button" className="button secondary" aria-expanded={manual} onClick={()=>setManual(!manual)}>موضوعم در فهرست نیست</button>
        {manual && <form className="talent-manual" onSubmit={event=>{
          event.preventDefault();
          const custom=title.trim();
          const key=normalizeTopic(custom);
          if (!/[\p{L}\p{N}]/u.test(key)) {setError('عنوان درس یا مهارت را وارد کنید.');return;}
          const matches=topics.filter(topic=>topic.kind===kind && normalizeTopic(topic.title)===key);
          const known=matches.length===1 ? matches[0] : undefined;
          if (add(known ? {key:known.id,title:known.title,kind,topic:known.id} : {key:'manual:'+kind+':'+key,title:custom,kind})) setTitle('');
        }}>
          <label>عنوان {kind==='course'?'درس یا موضوع درسی':'مهارت یا موضوع دیگر'}<input value={title} required maxLength={120} onChange={event=>setTitle(event.target.value)} /></label>
          <button type="submit" className="button secondary">افزودن به انتخاب‌ها</button>
        </form>}
      </>
      <h3>موضوع‌های انتخاب‌شده</h3>
      {selection.length ? <ul className="talent-selected">{selection.map(item=><li key={item.key}>
        <button type="button" className="button secondary" aria-label={'حذف '+item.title} onClick={()=>select(previous=>previous.filter(pick=>pick.key!==item.key))}>{item.title} ×</button>
      </li>)}</ul> : <p>هنوز موضوعی انتخاب نکرده‌اید.</p>}
      <div className="talent-actions">
        <button type="button" className="button primary" disabled={!selection.length} onClick={()=>{setError('');setEditing(true);}}>ادامه و ثبت جزئیات</button>
        <button type="button" className="button secondary" onClick={onClose}>انصراف</button>
      </div>
    </> : <form onSubmit={submit} className="talent-fields">
      {selection.map(item=>{
        const fields=details[item.key] ?? empty;
        function set(name:keyof Fields,value:string) {
          setDetails(previous=>({...previous,[item.key]:{...(previous[item.key] ?? empty),[name]:value}}));
        }
        return <fieldset key={item.key}>
          <legend>{item.title}</legend>
          <label>{mode==='save'?'سطح تسلط':'سطح فعلی'}<select required value={fields.level} onChange={event=>set('level',event.target.value)}>
            <option value="">انتخاب کنید</option>
            {(mode==='save'?skillLevels:interestLevels).map(level=><option value={level.id} key={level.id}>{level.label}</option>)}
          </select></label>
          {mode==='save' ? <>
            <div className="talent-grid">
              <label>مدت تجربه<input required value={fields.duration} inputMode="numeric" maxLength={3} onChange={event=>set('duration',event.target.value)} /></label>
              <label>واحد مدت تجربه<select value={fields.unit} onChange={event=>set('unit',event.target.value)}><option value="month">ماه</option><option value="year">سال</option></select></label>
            </div>
            <label>توضیح تجربه یا تخصص<textarea rows={3} required maxLength={600} value={fields.experience} onChange={event=>set('experience',event.target.value)} /></label>
            <div className="talent-grid">
              <label>لینک نمونه‌کار (اختیاری)<input dir="ltr" type="url" maxLength={500} value={fields.portfolio} onChange={event=>set('portfolio',event.target.value)} /></label>
              <label>لینک رزومه (اختیاری)<input dir="ltr" type="url" maxLength={500} value={fields.resume} onChange={event=>set('resume',event.target.value)} /></label>
            </div>
          </> : <>
            <label>نوع کمک (در اعلان دیده می‌شود)<select value={fields.focus} onChange={event=>set('focus',event.target.value)}>
              {learningFocus.map(focus=><option key={focus.id} value={focus.id}>{focus.label}</option>)}
            </select></label>
            <label>هدف یادگیری<input required maxLength={160} value={fields.goal} onChange={event=>set('goal',event.target.value)} /></label>
            <label>توضیح نیاز (اختیاری)<textarea rows={3} maxLength={600} value={fields.need} onChange={event=>set('need',event.target.value)} /></label>
            <label>زمان یا شیوهٔ هماهنگی ترجیحی<input required maxLength={220} value={fields.preference} onChange={event=>set('preference',event.target.value)} /></label>
          </>}
        </fieldset>;
      })}
      <div className="talent-actions">
        <button type="submit" className="button primary" disabled={busy}>{busy?'در حال ذخیره…':'ذخیره'}</button>
        {!talent && <button type="button" className="button secondary" disabled={busy} onClick={()=>setEditing(false)}>بازگشت به انتخاب موضوع</button>}
        <button type="button" className="button secondary" disabled={busy} onClick={onClose}>انصراف</button>
      </div>
    </form>}
  </section>;
}

function App() {
  const [data,setData]=useState<TalentDashboard>();
  const [customTopics,setCustomTopics]=useState<Topic[]>([]);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState('');
  const [status,setStatus]=useState('');
  const [http,setHttp]=useState<number>();
  const [editor,setEditor]=useState<{mode:Mode;talent?:Talent}>();
  async function load(initialize=false) {
    setBusy(true);setError('');setHttp(undefined);
    let ticketError:unknown;
    if (initialize && ticket) try {await redeemSiteTicket(ticket);} catch (failure) {ticketError=failure;}
    try {
      const result=await request('get');
      setData(result.data);
      setCustomTopics(result.topics??[]);
      if (initialize) reportServiceAccess('talent');
    }
    catch (failure) {
      const code=(failure as TalentError).status;
      setHttp(code);
      setError(errorText(code===401 && ticketError ? ticketError : failure));
    } finally {setBusy(false);}
  }
  useEffect(()=>{void load(true);},[]);
  const hasAccess = Boolean(data) && http !== 401 && http !== 403;
  useEffect(() => { if (hasAccess) return trackServiceTime('talent'); }, [hasAccess]);

  async function change(action:string,input:object,notice:string) {
    if (busy) return;
    setBusy(true);setError('');setStatus('');setHttp(undefined);
    try {
      const result=await request(action,input);
      setData(result.data);
      setCustomTopics(result.topics??[]);
      setEditor(undefined);
      setStatus(result.existing?'برای این موضوع از قبل درخواست ثبت کرده‌اید.':notice);
    } catch (failure) {
      setError(errorText(failure));setHttp((failure as TalentError).status);
    } finally {setBusy(false);}
  }
  function show(mode:Mode,talent?:Talent) {setStatus('');setError('');setEditor({mode,talent});}

  return <main className="talent-main">
    <section className="talent-card">
      <h1 className="service-page-title">{talentTitle}</h1>
      <p>درس‌ها و مهارت‌هایی را که بلدید ثبت کنید، یا برای یادگیری یک موضوع درخواست بدهید.</p>
      {data && <div className="talent-actions">
        <button className="button primary" type="button" disabled={busy} onClick={()=>show('save')}>ثبت استعداد</button>
        <button className="button secondary" type="button" disabled={busy} onClick={()=>show('interest')}>ثبت علاقه</button>
      </div>}
      {!data && busy && <p role="status">در حال بررسی حساب…</p>}
      {http===401 && <a className="button primary" href={talentLoginPath}>ورود به حساب IEAUM</a>}
      {!data && error && http!==401 && http!==403 && <button type="button" className="button secondary" onClick={()=>void load()}>تلاش دوباره</button>}
      {data && !data.telegramConnected && <p className="talent-note">ذخیره و ویرایش در وب فعال است. برای دریافت پیشنهاد و گفت‌وگو، <a href={bot}>حساب تلگرام را متصل کنید.</a></p>}
    </section>
    {error && <p role="alert" className="talent-card talent-error">{error}</p>}
    {status && <p role="status" className="talent-card">{status}</p>}
    {data && (editor ? <TopicEditor key={editor.mode+':'+(editor.talent?.topic_id ?? 'new')} {...editor} topics={[...talentTopics,...customTopics]} busy={busy}
      onClose={()=>{setEditor(undefined);setError('');}}
      onSave={items=>void change(editor.mode,{items},editor.mode==='save'?'استعدادها در سابقهٔ خصوصی شما ذخیره شدند.':'درخواست یادگیری ثبت شد. وضعیت آن را در این صفحه پیگیری کنید.')} /> : <>
      <section className="talent-card">
        <h2>سابقهٔ مهارتی من</h2>
        <p>این فهرست خصوصی است و فقط در این بخش برای شما نمایش داده می‌شود.</p>
        {data.talents.length ? <ul className="talent-records">{data.talents.map(talent=><li key={talent.topic_id}>
          <h3>{talent.title}</h3><p>{levelLabel(talent.details.level)} · {numberFormat.format(talent.details.duration)} {talent.details.unit==='year'?'سال':'ماه'} تجربه</p>
          <p className="talent-note">{talent.details.experience}</p>
          <div className="talent-actions">
            {talent.details.portfolio && <a href={talent.details.portfolio} target="_blank" rel="noopener noreferrer">نمونه‌کار</a>}
            {talent.details.resume && <a href={talent.details.resume} target="_blank" rel="noopener noreferrer">رزومه</a>}
            <button className="button secondary" type="button" disabled={busy} onClick={()=>show('save',talent)}>ویرایش</button>
            <button className="button secondary" type="button" disabled={busy} onClick={()=>{
              if (confirm('این استعداد از سابقهٔ خصوصی شما حذف شود؟')) void change('remove',{id:talent.topic_id},'استعداد حذف شد.');
            }}>حذف</button>
          </div>
        </li>)}</ul> : <p>هنوز درس یا مهارتی ثبت نکرده‌اید.</p>}
      </section>
      <section className="talent-card">
        <div className="talent-heading"><h2>درخواست‌های یادگیری من</h2>
          <button type="button" className="button secondary" disabled={busy} onClick={()=>{setStatus('');void load();}}>تازه‌سازی وضعیت</button>
        </div>
        {data.interests.length ? <ul className="talent-records">{data.interests.map(interest=><li key={interest.id}>
          <h3>{interest.title}</h3><p className="talent-state" data-status={interest.status}>{statuses[interest.status]}</p>
          <details><summary>جزئیات درخواست</summary><p>{interest.details.goal}</p><p className="talent-note">{interest.details.need}</p>
            <p>{interest.details.preference}</p></details>
          {interest.status==='matched' ? <a className="button secondary" href={botChat(interest.id)}>گفت‌وگو در ربات</a>
            : interest.status!=='cancelled' && <button type="button" className="button secondary" disabled={busy}
              onClick={()=>void change('cancel',{id:interest.id},'درخواست لغو شد.')}>لغو درخواست</button>}
        </li>)}</ul> : <p>هنوز درخواست یادگیری ثبت نکرده‌اید.</p>}
      </section>
      {data.connections.length>0 && <section className="talent-card"><h2>درخواست‌هایی که پذیرفته‌ام</h2>
        <ul className="talent-records">{data.connections.map(item=><li key={item.id}>
          <h3>{item.title}</h3><a className="button secondary" href={botChat(item.id)}>گفت‌وگو در ربات</a>
        </li>)}</ul>
      </section>}
    </>)}
  </main>;
}
createRoot(document.getElementById('root')!).render(<App />);
