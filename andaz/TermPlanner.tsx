import {useMemo, useState} from 'react';
import {andazCategories, andazDigits, type Course, type PassedCourses} from '../portal/andaz-courses';
import {availabilityLabels, comparePlans, courseImpact, evaluatePlan, interdisciplinaryCredits, loadPlans,
  nextTermCourses, planStorageKey, type Availability, type Plans} from './planner';

const planTitles = {a:'برنامه الف', b:'برنامه ب'} as const;
type PlanName = keyof typeof planTitles;
const planNames = ['a','b'] as const;
const pageSize = 8;

function searchText(value: string) {
  return value.normalize('NFKC').replace(/[يى]/g,'ی').replace(/ك/g,'ک')
    .replace(/[۰-۹٠-٩]/g,digit => String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660)))
    .replace(/[\s\u200c\u200d\u0640\u064b-\u065f]+/g,'').toLowerCase();
}

function Reasons({reasons}: {reasons:{key:string; text:string}[]}) {
  if (!reasons.length) return null;
  return <ul className="andaz-reasons">{reasons.map(reason => <li key={reason.key}>{reason.text}</li>)}</ul>;
}

function Impact({course,passed}: {course:Course; passed:PassedCourses}) {
  const rows = courseImpact(course,passed);
  return <section className="andaz-impact" aria-label={`اثر ${course.title}`}>
    <h3>کدوم درس راه رو باز می‌کنه؟</h3>
    {!rows.length && <p>در چارت، درس دیگری به این درس به‌عنوان پیش‌نیاز وابسته نیست.</p>}
    {[true,false].map(direct => {
      const group = rows.filter(row => row.direct === direct);
      if (!group.length) return null;
      return <div key={String(direct)}>
        <h4>{direct ? 'وابستگی مستقیم' : 'زنجیره‌های چندمرحله‌ای'}</h4>
        <ul className="andaz-impact-list">{group.map(row => <li key={row.course.id}>
          <strong>{row.course.title}</strong>
          {!direct && <p>{row.path.join(' ← ')}</p>}
          <p>{row.reasons.some(reason => reason.key === 'passed') ? 'ردیف این درس قبلاً پاس شده است.'
            : row.complete ? row.alreadyReady ? 'شرایط این درس از قبل کامل است.' : 'با پاس‌کردن درس انتخابی، همهٔ شرایط این درس کامل می‌شود.'
            : direct ? 'پاس‌کردن درس انتخابی یکی از شرط‌ها را برطرف می‌کند.' : 'این درس در ادامهٔ زنجیره است و شرط‌های زیر باقی می‌مانند.'}</p>
          <Reasons reasons={row.reasons} />
        </li>)}</ul>
      </div>;
    })}
  </section>;
}

function PlanCard({name,result,remove,setCredits}: {
  name:PlanName; result:ReturnType<typeof evaluatePlan>; remove:(id:string)=>void; setCredits:(credits:number)=>void;
}) {
  const problems = result.rows.filter(row => !row.valid).length;
  return <section className="andaz-plan" aria-label={planTitles[name]}>
    <h3>{planTitles[name]}</h3>
    <p aria-live="polite">{andazDigits(result.selectedCredits)} واحد انتخاب‌شده · {andazDigits(result.validCredits)} واحد قابل برنامه‌ریزی طبق چارت · {andazDigits(problems)} انتخاب دارای مشکل</p>
    {!result.rows.length ? <p>از فهرست درس‌ها به این برنامه درس اضافه کنید.</p> :
      <ul className="andaz-plan-list">{result.rows.map(row => <li key={row.course.id}>
        <div className="andaz-plan-row"><strong>{row.course.title}</strong>
          <button type="button" className="button secondary" onClick={() => remove(row.course.id)}
            aria-label={`حذف ${row.course.title} از ${planTitles[name]}`}>حذف</button>
        </div>
        {row.course.id === '65' ? <label className="andaz-edit-credits">تعداد واحد
          <select aria-label="تعداد واحد" value={row.credits} onChange={event => setCredits(Number(event.target.value))}>
            {interdisciplinaryCredits.map(units => <option value={units} key={units}>{andazDigits(units)}</option>)}
          </select>
        </label> : <p>{andazDigits(row.credits)} واحد</p>}
        <p className="andaz-status" data-status={row.status}>
          {row.valid && row.status === 'together' ? 'قابل برنامه‌ریزی · هم‌نیاز در این برنامه هست' : availabilityLabels[row.status]}
        </p>
        <Reasons reasons={row.reasons} />
      </li>)}</ul>}
    <h4>اگر درس‌های معتبر این برنامه را پاس کنید</h4>
    {result.opened.length ? <ul className="andaz-forecast">{result.opened.map(row => <li key={row.course.id}>
      <strong>{row.course.title}</strong>
      <p>{row.status === 'together' ? 'ترم بعد با انتخاب هم‌نیاز قابل برنامه‌ریزی است.' : 'ترم بعد از نظر چارت قابل برنامه‌ریزی است.'}</p>
      <Reasons reasons={row.reasons} />
    </li>)}</ul> : <p>این برنامه فعلاً گزینهٔ تازه‌ای برای ترم بعد باز نمی‌کند.</p>}
    {result.remaining.length > 0 && <details className="andaz-remaining">
      <summary>درس‌های مرتبط با شرط‌های باقی‌مانده</summary>
      <ul className="andaz-forecast">{result.remaining.map(row => <li key={row.course.id}>
        <strong>{row.course.title}</strong>
        <Reasons reasons={row.reasons} />
      </li>)}</ul>
    </details>}
  </section>;
}

export function TermPlanner({accountId,passed}: {accountId:string; passed:PassedCourses}) {
  const [plans,setPlans] = useState<Plans>(() => {
    try {return loadPlans(window.localStorage,accountId);}
    catch {return {a:{},b:{}};}
  });
  const [query,setQuery] = useState('');
  const [category,setCategory] = useState('');
  const [show,setShow] = useState(pageSize);
  const [impact,setImpact] = useState<string>();
  const [notice,setNotice] = useState('');
  const catalog = useMemo(() => nextTermCourses(passed),[passed]);
  const a = useMemo(() => evaluatePlan(plans.a,passed),[plans.a,passed]);
  const b = useMemo(() => evaluatePlan(plans.b,passed),[plans.b,passed]);
  const comparison = comparePlans(a,b);
  const matching = catalog.filter(({course}) => (!category || course.category === category)
    && searchText(course.title).includes(searchText(query)));

  function save(name:PlanName, courseId:string, credits:number) {
    const plan = {...plans[name]};
    if (credits) plan[courseId] = credits;
    else delete plan[courseId];
    const next = {...plans,[name]:plan};
    setPlans(next);
    try {
      localStorage.setItem(planStorageKey(accountId),JSON.stringify(next));
      setNotice('');
    } catch {
      setNotice('برنامه‌ها در این مرورگر ذخیره نشدند و با بستن صفحه از دست می‌روند.');
    }
  }

  return <>
    <section className="andaz-panel" aria-labelledby="andaz-planning-heading">
      <h2 id="andaz-planning-heading">ترم بعد چی بردارم؟</h2>
      <p>وضعیت‌ها براساس چارت و درس‌های پاس‌شدهٔ شما هستند. ارائهٔ واقعی درس‌ها در دانشگاه در اینجا مشخص نیست.</p>
      <p>انتخاب در برنامه‌ها آزمایشی است. درس‌های پاس‌شده را از بخش «دروس گذرانده‌شده» تغییر دهید.</p>
      <a className="andaz-return" href="#andaz-compare">رفتن به مقایسهٔ برنامه‌ها</a>
      <div className="andaz-filters">
        <label className="andaz-filter">جست‌وجوی درس
          <input type="search" value={query} onChange={event => {setQuery(event.target.value);setShow(pageSize);}} />
        </label>
        <label className="andaz-filter">دستهٔ درس‌ها در برنامه‌ریزی
          <select value={category} onChange={event => {setCategory(event.target.value);setShow(pageSize);}}>
            <option value="">همهٔ دسته‌ها</option>
            {andazCategories.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}
          </select>
        </label>
      </div>
      {!matching.length && <p>{catalog.length ? 'در این دسته یا جست‌وجو درسی پیدا نشد.' : 'درسی برای برنامه‌ریزی باقی نمانده است.'}</p>}
      <ul className="andaz-courses andaz-planner-courses">{matching.slice(0,show).map(({course,status,reasons}) => <li key={course.id}>
        <div className="andaz-plan-row"><strong>{course.title}</strong>
          <span>{course.id === '65' ? '۱ تا ۳ واحد' : andazDigits(course.credits) + ' واحد'}</span>
        </div>
        <p className="andaz-status" data-status={status}>{availabilityLabels[status]}</p>
        {course.note && !reasons.some(reason => reason.key === 'note:'+course.id || reason.key === 'units') && <p>{course.note}</p>}
        <Reasons reasons={reasons} />
        <div className="andaz-actions">
          {planNames.map(name => {
            const selected = Object.hasOwn(plans[name],course.id);
            return <button key={name} type="button" className="button secondary" aria-pressed={selected}
              aria-label={`${selected ? 'حذف' : 'افزودن'} ${course.title} ${selected ? 'از' : 'به'} ${planTitles[name]}`}
              onClick={() => save(name,course.id,selected ? 0 : course.credits)}>
              {selected ? `حذف از ${planTitles[name]}` : `افزودن به ${planTitles[name]}`}
            </button>;
          })}
          <button type="button" className="button secondary" aria-expanded={impact === course.id}
            aria-label={`اثر ${course.title} بر درس‌های بعدی`}
            onClick={() => setImpact(impact === course.id ? undefined : course.id)}>اثر این درس</button>
        </div>
        {impact === course.id && <Impact course={course} passed={passed} />}
      </li>)}</ul>
      {show < matching.length && <button type="button" className="button secondary andaz-more"
        onClick={() => setShow(show+pageSize)}>نمایش درس‌های بیشتر</button>}
    </section>
    <section className="andaz-panel" id="andaz-compare" aria-labelledby="andaz-compare-heading">
      <h2 id="andaz-compare-heading">اگه این درس رو برندارم چی؟</h2>
      <p>دو برنامه برای یک ترم را مقایسه کنید. فقط درس‌های معتبر در پیش‌بینی ترم بعد محاسبه می‌شوند.</p>
      {notice && <p className="andaz-error" role="status">{notice}</p>}
      <div className="andaz-plan-grid">
        {planNames.map(name => <PlanCard key={name} name={name} result={name === 'a' ? a : b}
          remove={id => save(name,id,0)} setCredits={credits => save(name,'65',credits)} />)}
      </div>
      <h3>مقایسهٔ گزینه‌های ترم بعد</h3>
      <div className="andaz-compare-grid">
        {([['مشترک در هر دو برنامه',comparison.shared],['فقط در برنامه الف',comparison.onlyA],['فقط در برنامه ب',comparison.onlyB]] as const).map(([label,items]) =>
          <section key={label} aria-label={label}>
            <h4>{label}</h4>
            {items.length ? <ul>{items.map(course => <li key={course.id}>{course.title}</li>)}</ul> : <p>موردی ندارد.</p>}
          </section>)}
      </div>
    </section>
  </>;
}
