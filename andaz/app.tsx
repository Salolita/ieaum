import {createRoot} from 'react-dom/client';
import {useEffect, useState} from 'react';
import {andazCategories, andazDigits, andazIntro, andazStartLabel, andazSummary,
  andazTitle, courseRequirements, courses, type Course, type PassedCourses} from '../portal/andaz-courses';
import {TermPlanner} from './TermPlanner';
import {interdisciplinaryCredits} from './planner';
import {reportServiceAccess, trackServiceTime} from '../portal/service-access';
import './style.css';

async function request(action: string, course?: string, credits?: number) {
  const response = await fetch('/api/account', {
    method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify({action,course,credits}),
    cache:'no-store', signal:AbortSignal.timeout(10000),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result?.passed) {
    const error = new Error(result?.error ?? 'ارتباط با انداز برانداز برقرار نشد.');
    throw Object.assign(error,{status:response.status});
  }
  return result.passed as PassedCourses;
}

async function loadAccountId() {
  const response = await fetch('/api/account', {cache:'no-store',signal:AbortSignal.timeout(10000)});
  if (!response.ok) {
    const message = response.status === 401 ? 'ابتدا وارد حساب IEAUM شوید.' : 'دریافت شناسهٔ حساب برای برنامه‌ریزی انجام نشد.';
    throw Object.assign(new Error(message),{status:response.status});
  }
  const result = await response.json();
  if (!result?.profile) throw Object.assign(new Error('ابتدا وارد حساب IEAUM شوید.'),{status:401});
  const {id,role} = result.profile;
  if (role !== 'student' || typeof id !== 'string' || !id)
    throw Object.assign(new Error('برنامه‌ریزی درسی برای حساب دانشجویی در دسترس است.'),{status:403});
  return id as string;
}

const planningEntry = ['#planning','#andaz-compare'].includes(location.hash);

function Andaz() {
  const [passed,setPassed] = useState<PassedCourses>();
  const [category,setCategory] = useState<typeof andazCategories[number]['id']>('general');
  const [credits65,setCredits65] = useState(1);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState('');
  const [login,setLogin] = useState(false);
  const [planning,setPlanning] = useState(planningEntry);
  const [accountId,setAccountId] = useState<string>();
  const hasAccess = Boolean(passed);

  useEffect(() => {
    if (!hasAccess) return;
    reportServiceAccess('andaz');
    return trackServiceTime('andaz');
  }, [hasAccess]);

  async function update(course?: Course, value?: number) {
    if (busy) return;
    setBusy(true); setError(''); setLogin(false);
    try {
      const next = await request(course ? 'andaz:set' : 'andaz:get',course?.id,value);
      setPassed(next);
      if (next['65']) setCredits65(next['65']);
    } catch (failure) {
      const expired = (failure as {status?: number}).status === 401;
      setLogin(expired);
      if (expired) {setPassed(undefined);setAccountId(undefined);}
      setError(failure instanceof Error ? failure.message : 'ارتباط برقرار نشد. دوباره تلاش کن.');
    } finally {setBusy(false);}
  }

  async function openPlanning() {
    if (busy) return;
    setPlanning(true);
    setAccountId(undefined);
    setBusy(true); setError(''); setLogin(false);
    try {
      const id = await loadAccountId();
      const next = await request('andaz:get');
      setPassed(next);
      if (next['65']) setCredits65(next['65']);
      setAccountId(id);
    } catch (failure) {
      const status = (failure as {status?: number}).status;
      setLogin(status === 401);
      if (status === 401 || status === 403) setPassed(undefined);
      setError(failure instanceof Error ? failure.message : 'دریافت اطلاعات برنامه‌ریزی انجام نشد.');
    } finally {setBusy(false);}
  }

  useEffect(() => {if (planningEntry) void openPlanning();}, []);
  useEffect(() => {
    if (!planning || !accountId) return;
    let active = true;
    function checkAccount() {
      if (document.hidden) return;
      void loadAccountId().then(id => {
        if (active && id !== accountId) void openPlanning();
      }).catch(failure => {
        const status = (failure as {status?: number}).status;
        if (active && (status === 401 || status === 403)) {
          setAccountId(undefined);
          setPassed(undefined);
          setLogin(status === 401);
          setError(failure.message);
        }
      });
    }
    window.addEventListener('focus',checkAccount);
    document.addEventListener('visibilitychange',checkAccount);
    return () => {
      active = false;
      window.removeEventListener('focus',checkAccount);
      document.removeEventListener('visibilitychange',checkAccount);
    };
  }, [planning,accountId]);

  function chooseView(next:boolean) {
    history.replaceState(null,'',location.pathname+location.search+(next ? '#planning' : ''));
    if (next) void openPlanning();
    else {setPlanning(false);setError('');}
  }

  return <main className="andaz-main">
    <section className="andaz-panel">
      <h1 className="service-page-title">{andazTitle}</h1>
      {!passed && <>
        <p>{andazIntro}</p>
        <div className="andaz-actions">
          <button type="button" className="button secondary" disabled={busy}
            onClick={() => void (planning ? openPlanning() : update())}>{busy ? 'در حال دریافت…' : andazStartLabel}</button>
          {login && <a className="button primary" href="/panel/">ورود به حساب IEAUM</a>}
        </div>
      </>}
      {error && <p role="alert" className="andaz-error">{error}</p>}
      {passed && <div className="andaz-summary" role="status" aria-label="پیشرفت تحصیلی">
        {andazSummary(passed).split('\n').map((line,index) => index === 0 ? <strong key={line}>{line}</strong> : <p key={line}>{line}</p>)}
      </div>}
      {passed && <div className="andaz-actions" aria-label="بخش‌های انداز برانداز">
        <button type="button" className="button secondary" aria-pressed={!planning} disabled={busy}
          onClick={() => chooseView(false)}>دروس گذرانده‌شده</button>
        <button type="button" className="button secondary" aria-pressed={planning} disabled={busy}
          onClick={() => chooseView(true)}>برنامه‌ریزی ترم</button>
      </div>}
    </section>
    {passed && planning && (accountId ? <TermPlanner key={accountId} accountId={accountId} passed={passed} />
      : <section className="andaz-panel">
        {busy ? <p role="status">در حال بارگذاری برنامه‌ریزی…</p>
          : <button type="button" className="button secondary andaz-more" onClick={() => void openPlanning()}>تلاش دوباره برای برنامه‌ریزی</button>}
      </section>)}
    {passed && !planning && <section className="andaz-panel" aria-labelledby="andaz-courses-heading">
      <h2 id="andaz-courses-heading">دروس گذرانده‌شده</h2>
      <p>هر درس رو که پاس کردی علامت بزن. تغییرات هم در سایت و هم در ربات دیده می‌شن.</p>
      <label className="andaz-filter">دستهٔ درس‌ها
        <select value={category} onChange={event => setCategory(event.target.value as typeof category)}>
          {andazCategories.map(item => <option value={item.id} key={item.id}>{item.title}</option>)}
        </select>
      </label>
      <ul className="andaz-courses">{courses.filter(course => course.category === category).map(course => {
        const checked = Object.hasOwn(passed,course.id);
        return <li key={course.id}>
          <label className="andaz-course-label"><input type="checkbox" checked={checked} disabled={busy}
            onChange={event => void update(course,event.target.checked ? course.id === '65' ? credits65 : course.credits : 0)} />
            <strong>{course.title}</strong>
            <span>{course.id === '65' && !checked ? '۱ تا ۳' : andazDigits(passed[course.id] ?? course.credits)} واحد</span>
          </label>
          {course.id === '65' && <label className="andaz-edit-credits">تعداد واحد درس بین‌رشته‌ای
            <select value={credits65} disabled={busy} onChange={event => {
              const value = Number(event.target.value);
              if (checked) void update(course,value);
              else setCredits65(value);
            }}>
              {interdisciplinaryCredits.map(units => <option value={units} key={units}>{andazDigits(units)}</option>)}
            </select>
          </label>}
          <p>{courseRequirements(course,passed)}</p>
        </li>;
      })}</ul>
    </section>}
    <a className="andaz-return" href="/panel/">بازگشت به نمایه</a>
  </main>;
}

createRoot(document.getElementById('root')!).render(<Andaz />);
