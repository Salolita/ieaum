import { type AdminAccess } from '../../portal/admin-permissions';
import { useState } from 'react';
import type { ControlActivity, ControlMetric, ControlRange, ControlUsageTime } from '../../portal/control-center';
import { QuizPanel } from '../../portal/client/components/QuizPanel';
import { SelectedAnnouncement } from './selected-announcement';
import { api, errorMessage } from './api';
import { ContentPage } from './content';
import { AccountPage, CommentsPage, PresentationsPage } from './operations';
import { catalog, path, subprofiles, type Section } from './registry';
import { AndazPage, MenchakPage, NotesPage, TalentPage } from './students';
import { LoadState, LongText, Notice, numbers, PagedTable, rangeOptions, times, today, useData } from './widgets';

type Navigate = (section:Section, params?:Record<string,string>)=>void;
type Export = {filename:string;createdAt:string};

function RangePicker({range,onChange,onRefresh}: {range:ControlRange;onChange:(value:ControlRange)=>void;onRefresh:()=>void}) {
  return <div className="cc-range">
    <div className="cc-range-options" role="group" aria-label="بازهٔ گزارش به وقت تهران">
      {rangeOptions.map(([value,label])=><button type="button" className="cc-button" aria-pressed={range===value}
        key={value} onClick={()=>onChange(value)}>{label}</button>)}
    </div>
    <button type="button" className="cc-button" onClick={onRefresh}>↻ تازه‌سازی</button>
  </div>;
}

function Usage() {
  const [range,setRange] = useState<ControlRange | 'all'>('all');
  const result = useData<ControlUsageTime>({action:'usage:time',range});
  const data = result.value;
  const total = data?.services.reduce((sum,row) => sum + row.webSeconds + row.botSeconds + row.estimatedSeconds, 0) ?? 0;
  const percent = new Intl.NumberFormat('fa-IR',{style:'percent',maximumFractionDigits:1});
  const duration = (seconds:number) => {
    const hours = Math.floor(seconds/3600);
    const minutes = Math.floor(seconds/60)%60;
    const remainder = seconds%60;
    return [
      hours && `${numbers.format(hours)} ساعت`,
      minutes && `${numbers.format(minutes)} دقیقه`,
      (remainder || !seconds) && `${numbers.format(remainder)} ثانیه`,
    ].filter(Boolean).join(' و ');
  };
  return <div className="cc-stack">
    <p>سهم هر سرویس از مجموع زمان ثبت‌شده و برآوردشدهٔ استفاده از سرویس‌ها در سایت و ربات محاسبه می‌شود.</p>
    <div className="cc-range">
      <div className="cc-range-options" role="group" aria-label="بازهٔ گزارش به وقت تهران">
        {([['all','همهٔ سوابق موجود'],...rangeOptions] as const).map(([value,label]) =>
          <button type="button" className="cc-button" aria-pressed={range===value} key={value} onClick={()=>setRange(value)}>{label}</button>)}
      </div>
      <button type="button" className="cc-button" onClick={result.retry}>↻ تازه‌سازی</button>
    </div>
    {data ? <section className="cc-card cc-stack" aria-label="نرخ استفاده از سرویس‌ها">
      <p>مجموع زمان مبنای گزارش <strong>{duration(total)}</strong></p>
      <ul className="cc-usage">{data.services.map(({service,label,users,webSeconds,botSeconds,estimatedSeconds,attendances})=>{
        const ratio = total ? (webSeconds + botSeconds + estimatedSeconds)/total : 0;
        return <li key={service}><strong>{label}</strong>
          <span>{numbers.format(users)} حساب · {total ? percent.format(ratio) : '—'}</span>
          <meter aria-label={label} min={0} max={1} value={ratio}/>
          <small>سایت و مینی‌اپ {duration(webSeconds)} · فاصلهٔ تعامل‌های ربات {duration(botSeconds)} · برآورد فعالیت {duration(estimatedSeconds)}
            {service==='presentation' && ` · ${numbers.format(attendances)} حضور ثبت‌شده`}</small>
        </li>;
      })}</ul>
      <details>
        <summary>روش محاسبه و پوشش داده‌ها</summary>
        <p>زمان سایت از نمونه‌های صفحهٔ فعال و زمان ربات از فاصلهٔ تعامل‌های نزدیک به هم به دست می‌آید. مدت حضور ارائه در داده‌های فعلی به تاریخ آخرین ثبت حضور تعلق دارد.</p>
        <p>برای هر ارائهٔ ساخته‌شده ۵ دقیقه و برای هر حضور بدون زمان ثبت‌شده و سایر رویدادهای موجود ۱ دقیقه در نظر گرفته می‌شود. سوابق بدون تاریخ انداز برانداز در بازهٔ همهٔ سوابق محاسبه می‌شوند.</p>
        <p>بازدیدهای قدیمی بدون سابقه، داده‌های پاک‌شده و زمان حضور در گروه خارجی تلگرام قابل بازیابی نیستند. حاضران مهمان ارائه در تعداد حساب‌ها شمرده نمی‌شوند.</p>
      </details>
    </section>:<LoadState error={result.error} retry={result.retry}/>}
  </div>;
}

function Overview({navigate}: {navigate:Navigate}) {
  const [range,setRange] = useState<ControlRange>('7d');
  const result = useData<{metrics:ControlMetric[];observedAt:string}>({action:'overview',range});
  return <div className="cc-stack">
    <p>وضعیت درخواست‌ها، دیدگاه‌ها، آزمون‌ها و سرویس‌های IEAUM را مرور کنید.</p>
    {result.value&&<p className="cc-state">آخرین دریافت: {times.format(new Date(result.value.observedAt))}</p>}
    <RangePicker range={range} onChange={setRange} onRefresh={result.retry}/>
    {result.value ? <div className="cc-overview-grid">{result.value.metrics.map(metric=><button className="cc-card cc-stat" key={metric.key}
      onClick={()=>navigate((metric.key==='telegram-inactive'?'telegram':metric.key) as Section,metric.window==='range'?{range,...(metric.key==='comments'?{unanswered:'true'}:{})}:{})}>
      <span>{metric.label}</span><strong>{metric.value===null?'در دسترس نیست':numbers.format(metric.value)}</strong>
      <small>{metric.window==='current'?'وضعیت فعلی':'بازهٔ انتخاب‌شده'}</small></button>)}</div>
      : <LoadState error={result.error} retry={result.retry}/>}
    <div className="cc-card cc-stack"><h2>دسترسی سریع</h2><div className="cc-actions">
      <button className="cc-button" onClick={()=>navigate('account-reviews')}>صف بررسی عضویت</button>
      <button className="cc-button" onClick={()=>navigate('reports')}>گزارش‌ها و خروجی‌ها</button>
      <button className="cc-button" onClick={()=>navigate('health')}>بررسی سلامت سرویس‌ها</button></div>
    </div>
    <RecentActivities range={range}/>
  </div>;
}

function RecentActivities({range}:{range:ControlRange}) {
  const result=useData<{events:ControlActivity[];partial:boolean}>({action:'overview:activities',range});
  const data=result.value;
  return <section className="cc-card cc-activity" aria-labelledby="cc-activity-heading">
    <header>
      <div><h2 id="cc-activity-heading">آخرین فعالیت‌های مرتبط در بازه</h2><small>مطابق بازهٔ انتخابی، به وقت تهران</small></div>
      {data&&<small>{numbers.format(data.events.length)} رویداد</small>}
    </header>
    {!data?<LoadState error={result.error} retry={result.retry}/>:<>
      {data.events.length>0?<ul>
        {data.events.map(event=><li key={event.id}>
          <div className="cc-activity-entry">
            <a href={path(event.section as Section,{range})}>{event.label}</a>
            <div><LongText title={event.label} text={event.message}/></div>
            {event.actor&&<small>عامل: {event.actor}</small>}
          </div>
          <time dateTime={event.at}>{times.format(new Date(event.at))}</time>
        </li>)}
      </ul>:<p className="cc-notice">رویدادی برای نمایش در این بازه ثبت نشده است.</p>}
      {data.partial&&<Notice>بخشی از منابع گزارش در دسترس نبود.</Notice>}
    </>}
  </section>;
}

function Services({detail,navigate}: {detail:string|null;navigate:Navigate}) {
  const [search,setSearch] = useState('');
  const [channel,setChannel] = useState('');
  const sub = subprofiles.find(item=>item.id===detail);
  if(sub)return <div className="cc-stack">
    <div className="cc-card cc-stack"><h2>{sub.name}</h2><LongText title={sub.name} text={sub.detail+'\n\n'+sub.source}/>
      <div className="cc-actions"><a className="cc-button" href={sub.href} target="_blank" rel="noopener noreferrer">باز کردن ↗</a>
        <button className="cc-button" onClick={()=>navigate('services')}>بازگشت به سرویس‌ها</button></div></div>
    {sub.id==='brand'&&<ServiceProbe service="brand"/>}
  </div>;
  const match=search.trim().toLowerCase();
  const visible = catalog.filter(service=>(!channel||service.channel===channel)&&(
    service.name.toLowerCase().includes(match)||service.section.includes(match)));
  const other = subprofiles.filter(item=>item.name.toLowerCase().includes(match)||item.id.includes(match));
  return <div className="cc-stack">
    <div className="cc-card cc-filters"><label>نام سرویس<input value={search} onChange={event=>setSearch(event.target.value)} type="search"/></label>
      <label>کانال دسترسی<select value={channel} onChange={event=>setChannel(event.target.value)}><option value="">همه</option>
        {[...new Set(catalog.map(service=>service.channel))].map(item=><option key={item}>{item}</option>)}</select></label></div>
    {visible.length?<div className="cc-grid">{visible.map(service=><article className="cc-card cc-stack" key={service.section}>
      <small>{service.channel}</small><h2>{service.name}</h2><p>{service.detail}</p>
      <div className="cc-actions"><button className="cc-button" onClick={()=>navigate(service.section)}>جزئیات مدیریت</button>
        <a className="cc-link" href={service.href} target="_blank" rel="noopener noreferrer">باز کردن ↗</a></div>
    </article>)}</div>:<Notice>سرویسی با این فیلتر پیدا نشد.</Notice>}
    {other.length>0&&<div className="cc-card cc-stack"><h2>پیوندهای مرتبط</h2><div className="cc-actions">
      {other.map(item=><button className="cc-button" key={item.id} onClick={()=>navigate('services',{detail:item.id})}>{item.name}</button>)}
    </div></div>}
  </div>;
}

type Signal = { ui:string;backend:string;engine:boolean|null;checkedAt:string };
const signalLabel:Record<string,string> = {reachable:'پاسخ‌گو',unavailable:'در دسترس نیست',unknown:'نامعلوم'};
function ServiceProbe({service}: {service:string}) {
  const [state,setState] = useState<Signal>();
  const [error,setError] = useState('');
  const [busy,setBusy] = useState(false);
  const fresh = state && Date.now()-Date.parse(state.checkedAt)<5*60_000;
  return <div className="cc-card cc-stack">
    <h2>وضعیت دسترسی</h2>
    {state ? <>
      <dl className="cc-details"><div><dt>رابط</dt><dd>{signalLabel[state.ui]}</dd></div>
        <div><dt>بک‌اند</dt><dd>{service==='live-code' ? signalLabel[state.backend] : 'بررسی نمی‌شود'}</dd></div>
        {service==='live-code'&&<div><dt>موتور اجرا</dt><dd>{state.engine===null?'نامعلوم':state.engine?'آماده':'آماده نیست'}</dd></div>}
        <div><dt>زمان بررسی</dt><dd>{times.format(new Date(state.checkedAt))}{fresh?'':' · نتیجهٔ قدیمی'}</dd></div></dl>
      {state.backend==='unknown'&&<small>{service==='live-code'
        ? 'در این بررسی، وضعیت بک‌اند از مسیر سلامت سرویس مشخص نشد.'
        : 'این بررسی دسترسی به صفحهٔ سرویس را می‌سنجد. بک‌اند مسیر سلامت جداگانه‌ای در داشبورد ندارد.'}</small>}
    </>:<p>هنوز در این نشست بررسی نشده است.</p>}
    {error&&<p role="alert" className="cc-error">{error}</p>}
    <button className="cc-button" disabled={busy} onClick={async()=>{
      setBusy(true);setError('');try {setState(await api<Signal>({action:'health',service}));}
      catch(failure){setError(errorMessage(failure));}finally{setBusy(false);}
    }}>{busy?'در حال بررسی…':'بررسی وضعیت'}</button>
  </div>;
}

function NumeralabPage({navigate}: {navigate:Navigate}) {
  return <div className="cc-stack"><div className="cc-card cc-stack">
    <h2>محاسبات عددی</h2>
    <ul className="cc-list"><li>تنصیف</li><li>نیوتون–رافسون</li><li>وتری</li><li>موقعیت کاذب</li><li>درون‌یابی</li></ul>
    <Notice>حل‌ها در مرورگر انجام می‌شوند. تاریخچهٔ سراسری تلاش‌ها و نتیجهٔ محاسبات ثبت نمی‌شود.</Notice>
    <div className="cc-actions"><a className="cc-button" href="https://numeralab.ieaum.ir/" target="_blank" rel="noopener noreferrer">باز کردن نامرالب ↗</a>
      <button className="cc-button" onClick={()=>navigate('services',{detail:'matlab'})}>MATLAB نامرالب</button></div>
  </div><ServiceProbe service="numeralab"/></div>;
}

function TelegramPage() {
  const [selected,setSelected] = useState<string>();
  const data = useData<{linked:number|null;contacts:number|null;week:{anchor:string;odd:boolean}|null;
    currentWeek:{date:string;odd:boolean}|null;birthday:boolean|null}>({action:'telegram'});
  const number = (value:number|null) => value===null?'در دسترس نیست':numbers.format(value);
  return <div className="cc-stack">
    {data.value?<dl className="cc-card cc-details">
      <div><dt>حساب فعال متصل به تلگرام</dt><dd>{number(data.value.linked)}</dd></div>
      <div><dt>مخاطب فعال ربات</dt><dd>{number(data.value.contacts)}</dd></div>
      <div><dt>مبنای هفتهٔ زوج و فرد</dt><dd>{data.value.week?
        <><time dir="ltr">{data.value.week.anchor}</time> · {data.value.week.odd?'فرد':'زوج'}</>:'در دسترس نیست'}</dd></div>
      <div><dt>هفتهٔ جاری</dt><dd>{data.value.currentWeek?(data.value.currentWeek.odd?'فرد':'زوج'):'در دسترس نیست'}</dd></div>
      <div><dt>اعلان تولد</dt><dd>{data.value.birthday===null?'در دسترس نیست':data.value.birthday?'فعال':'غیرفعال'}</dd></div>
    </dl>:<LoadState error={data.error} retry={data.retry}/>}
    <div className="cc-card cc-stack">
      <h2>اطلاع‌رسانی</h2><p>پیش‌نمایش، انتخاب مخاطب، تأیید ارسال و تنظیم کانال اجباری در منوی مدیریتی ربات انجام می‌شود.</p>
      <a className="cc-button" href="https://t.me/ieaumbot" target="_blank" rel="noopener noreferrer">باز کردن ربات ↗</a>
    </div>
    {selected&&<Delivery key={selected} id={selected} close={()=>setSelected(undefined)}/>}
    <PagedTable action="telegram:announcements" columns={['وضعیت اعلان','اعتبار ثبت']}
      filters={[{key:'state',label:'وضعیت اعلان',options:[['draft','پیش‌نویس'],['sending','در صف'],['sent','پایان‌یافته'],['cancelled','لغوشده']]}]}
      actions={row=><button className="cc-button" onClick={()=>setSelected(row.id)}>وضعیت تحویل</button>}/>
    <h2>کانال‌های عضویت اجباری</h2>
    <PagedTable action="telegram:channels" columns={['کانال','وضعیت']}/>
  </div>;
}

function Delivery({id,close}: {id:string;close:()=>void}) {
  const result = useData<{delivery:{delivered:number|null;failed:number|null;remaining:number}|null}>({action:'telegram:delivery',id});
  return <div className="cc-card cc-stack"><h2>تحویل اعلان</h2>
    {result.value?result.value.delivery?<dl className="cc-details">
      <div><dt>موفق</dt><dd>{result.value.delivery.delivered??'ثبت نشده'}</dd></div>
      <div><dt>ناموفق</dt><dd>{result.value.delivery.failed??'ثبت نشده'}</dd></div>
      <div><dt>در انتظار</dt><dd>{result.value.delivery.remaining}</dd></div></dl>
      :<p>جزئیات تحویل برای این وضعیت موجود نیست.</p>:<LoadState error={result.error}/>}
    <div className="cc-actions"><button className="cc-button" onClick={result.retry}>تازه‌سازی</button><button className="cc-button" onClick={close}>بستن</button></div>
  </div>;
}

export function DashboardPage({section,query,navigate,exports,rights}: {section:Section;query:URLSearchParams;navigate:Navigate;exports:Export[];rights:AdminAccess}) {
  const owner=rights.owner!==false;
  const allowed=(permission:string)=>owner || rights.permissions?.some(right=>right===permission)===true;
  switch(section) {
    case 'overview':return <Overview navigate={navigate}/>;
    case 'usage':return <Usage/>;
    case 'services':return <Services detail={query.get('detail')} navigate={navigate}/>;
    case 'site-content':return <ContentPage editable={allowed('site-content.edit')}/>;
    case 'comments':return <CommentsPage query={query} editable={allowed('comments.edit')}/>;
    case 'accounts':return <AccountPage review={false} owner={owner} editable={allowed('accounts.edit')}/>;
    case 'account-reviews':return <AccountPage review editable={allowed('account-reviews.edit')}/>;
    case 'numeralab':return <NumeralabPage navigate={navigate}/>;
    case 'presentations':return <PresentationsPage editable={allowed('presentations.edit')}/>;
    case 'live-code':return <div className="cc-stack"><ServiceProbe service="live-code"/>
      <div className="cc-card cc-stack"><p>تاریخچهٔ اجرای کد و وضعیت نشست در این داشبورد ثبت نمی‌شود.</p>
        <a className="cc-button" href="https://livecode.ieaum.ir/" target="_blank" rel="noopener noreferrer">باز کردن Live Code ↗</a></div></div>;
    case 'quizzes':return <div className="cc-card account-ui"><QuizPanel role="teacher" management showSamples={owner} request={api} canCreate={allowed('quizzes.create')} canEdit={allowed('quizzes.edit')}/></div>;
    case 'departures':return <div className="cc-stack"><p>این گزارش خروج‌های موقت ثبت‌شده در حالت گزارش سایت را نشان می‌دهد.</p>
      <PagedTable action="departures" columns={['نام','سرویس','جلسه','زمان تهران']} initial={{day:query.get('day')??today()}}
        filters={[{key:'day',label:'روز گزارش به‌وقت تهران',type:'date'},
          {key:'service',label:'سرویس',options:[['presentation','ارائه‌طوری'],['quiz','آزمون'],['livecode','اجرای زنده کد']]}]}/></div>;
    case 'andaz':return <AndazPage/>;
    case 'talent':return <TalentPage initialRange={query.get('range')??''} editable={allowed('talent.edit')}/>;
    case 'notes':return <NotesPage editable={allowed('notes.edit')}/>;
    case 'menchak':return <MenchakPage/>;
    case 'telegram':return <TelegramPage/>;
    case 'telegram.broadcast':return <SelectedAnnouncement/>;
    case 'reports':return <div className="cc-stack">
      <div className="cc-grid">
        <article className="cc-card cc-stack"><h2>CSV حضور در ارائه</h2><p>ارائه را انتخاب کنید و خروجی فهرست شرکت‌کنندگان را بگیرید.</p><a className="cc-button" href={path('presentations')}>ارائه‌طوری</a></article>
        <article className="cc-card cc-stack"><h2>CSV انداز برانداز</h2><p>گزارش درس‌های گذرانده یا درس‌های واجد شرایط را دانلود کنید.</p><a className="cc-button" href={path('andaz')}>انداز برانداز</a></article>
      </div>
      <div className="cc-card cc-stack"><h2>خروجی‌های همین نشست</h2>
        {exports.length?<ul className="cc-list">{exports.map((item,index)=><li key={index}><bdi>{item.filename}</bdi> · {times.format(new Date(item.createdAt))}</li>)}</ul>
          :<p>هنوز فایلی در این نشست آماده نشده است.</p>}</div>
    </div>;
    case 'health':return <div className="cc-stack">
      <p>دسترسی به صفحهٔ سرویس بررسی می‌شود. در اجرای زنده کد، وضعیت بک‌اند و موتور اجرا هم جداگانه نشان داده می‌شود.</p>
      {([['site','سایت IEAUM'],['numeralab','نامرالب'],['live-code','اجرای زنده کد'],['brand','Brand Hub']] as const).map(([id,title])=>
        <section key={id} className="cc-stack"><h2>{title}</h2><ServiceProbe service={id}/></section>)}
      <div className="cc-card"><h2>ربات و پردازشگرهای زمان‌بندی</h2><p>سیگنال مستقل سلامت پردازشگرها در این داشبورد ثبت نشده است.</p>
        <button className="cc-button" onClick={()=>navigate('telegram')}>وضعیت ارسال‌های ثبت‌شده</button></div>
    </div>;
  }
}
