import { createRoot } from 'react-dom/client';
import { useEffect, useState, type FormEvent } from 'react';
import { AccountPanel, type Account } from '../portal/client/components/AccountPanel';
import { portal } from '../portal/client/utils/portal';
import { liveCodeContactUrl, liveCodeLabel, liveCodeOffline, liveCodeOnline, liveCodeUrl } from '../portal/live-code';
import {andazPath, andazTitle} from '../portal/andaz-courses';
import {talentPath, talentTitle} from '../portal/talent/catalog';
import {notesLabel, notesPath, notesSiteNotice} from '../portal/notes';
import { uniLudoBot, uniLudoLabel, uniLudoTelegramOnly } from '../portal/uniludo/service';
import { botReset, botSignup } from '../portal/client/utils/entry';
import { loadPanelProfile, redeemSiteTicket, restoreFromSolver, takeSiteTicket } from '../portal/client/utils/site-session';
import { controlCenterPath } from '../portal/control-center';
import { jetonGrantLabel } from '../portal/jetons';
import { checkAccess as checkControlCenterAccess } from '../management/control-center/api';
import { canOpenDashboard, type AdminAccess } from '../portal/admin-permissions';
import { ManualJetons } from './ManualJetons';
import '../portal/client/index.css';
import './style.css';

const ticket = takeSiteTicket();
const brandChallenge = new URLSearchParams(location.hash.slice(1)).get('brand-challenge');
if (brandChallenge!==null) history.replaceState(null,'',location.pathname+location.search);
const liveCodePopupNotice = 'برای باز کردن اجرای زنده کد در تب جدید، روی لینک زیر بزنید.';
const destination = new URLSearchParams(location.search).get('next');
const quizManagement = new URLSearchParams(location.search).get('quizzes') === 'manage';
const returnToService = quizManagement ? '/management/?view=quizzes'
  : destination === 'talent' ? talentPath : destination === 'notes' ? notesPath : null;
const input = 'mt-1 w-full rounded-lg border border-slate-300 px-3 py-2';

function Panel() {
  const [account, setAccount] = useState<Account | null>();
  const [error, setError] = useState('');
  const [alert, setAlert] = useState('');
  const [busy, setBusy] = useState(false);
  const [canManage, setCanManage] = useState(false);
  const [legacyAccess,setLegacyAccess]=useState(false);
  const [dashboardAccess,setDashboardAccess]=useState<AdminAccess>();
  const [canManageQuizzes, setCanManageQuizzes] = useState(false);
  const [controlCenterAccount, setControlCenterAccount] = useState<Account>();
  const [checkingLiveCode, setCheckingLiveCode] = useState(false);
  const [jetonsOpen, setJetonsOpen] = useState(false);
  const authenticatedAdmin = Boolean(account && account === controlCenterAccount);
  const isOwner = authenticatedAdmin && dashboardAccess?.owner!==false;
  const canAccessControlCenter = authenticatedAdmin && (isOwner || canOpenDashboard(dashboardAccess?.permissions??[]));
  const brandHub = authenticatedAdmin ? dashboardAccess?.brandHub : undefined;
  const jetonRights = (['add','remove'] as const).filter(op=>authenticatedAdmin && (isOwner || dashboardAccess?.permissions?.includes(op==='add'?'jetons.add':'jetons.remove')));
  useEffect(() => {
    async function load() {
      if (ticket) await redeemSiteTicket(ticket).catch((failure: Error) => setError(failure.message));
      let profile = await loadPanelProfile<Account>();
      if (!profile && !sessionStorage.getItem('ieaum-logged-out') && await restoreFromSolver().catch(() => false)) {
        profile = await loadPanelProfile<Account>();
      }
      if (profile && returnToService) { location.replace(returnToService); return; }
      setAccount(profile);
    }
    load().catch((failure: Error) => { setError(failure.message); setAccount(null); });
  }, []);

  useEffect(() => {
    if (account) void portal({ action: 'service:opened', target: quizManagement ? 'quizzes' : 'panel' }).catch(() => {});
  }, [account,quizManagement]);

  useEffect(() => {
    if (!account || brandChallenge===null) return;
    const controller = new AbortController();
    const challenge = brandChallenge;
    async function enterBrandHub(start: string | undefined) {
      if (!start || !/^[a-f0-9]{64}$/.test(challenge)) throw Error('ورود به برند هاب ممکن نیست. از دکمهٔ برند هاب در نمایه دوباره اقدام کنید.');
      const response = await fetch('/api/account?brandHub=issue',{method:'POST',cache:'no-store',signal:controller.signal,
        headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge})});
      const result = await response.json().catch(()=>null);
      if (!response.ok || !/^[A-Za-z0-9_-]{32}$/.test(result?.code??'')) {
        throw Error(result?.error??'ورود به برند هاب انجام نشد. دوباره تلاش کنید.');
      }
      if (!controller.signal.aborted) {
        const target = new URL('/',start);
        target.hash = new URLSearchParams({'brand-code':result.code}).toString();
        location.replace(target.href);
      }
    }
    checkControlCenterAccess(controller.signal).then(result=>enterBrandHub(result.brandHub)).catch(failure=>{
      if (!controller.signal.aborted) setAlert(failure.message);
    });
    return () => controller.abort();
  }, [account]);

  useEffect(() => {
    setCanManage(false);
    setLegacyAccess(false);
    setDashboardAccess(undefined);
    setCanManageQuizzes(false);
    setControlCenterAccount(undefined);
    if (!account) return;
    const controller = new AbortController();
    void fetch('/api/account?siteManagement=1&scope=access', { cache: 'no-store', signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) return;
        const access = await response.json();
        if (controller.signal.aborted) return;
        setCanManage(access.canManage === true);
        setLegacyAccess(Array.isArray(access.sections) && access.sections.length>0);
        setCanManageQuizzes(access.canManageQuizzes === true);
      })
      .catch(() => {});
    void checkControlCenterAccess(controller.signal).then(data => {
      if (!controller.signal.aborted) {setControlCenterAccount(account);setDashboardAccess(data);}
    }).catch(() => {});
    return () => controller.abort();
  }, [account]);

  async function login(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(''); setBusy(true);
    try {
      await portal({ action: 'login', ...Object.fromEntries(new FormData(event.currentTarget)) });
      const profile = await loadPanelProfile<Account>();
      if (!profile) throw new Error('نشست ورود برقرار نشد. دوباره وارد شوید.');
      sessionStorage.removeItem('ieaum-logged-out');
      if (returnToService) { location.replace(returnToService); return; }
      setAccount(profile);
    } catch (failure) { setError((failure as Error).message); }
    finally { setBusy(false); }
  }

  async function openLiveCode() {
    if (checkingLiveCode) return;
    const tab = window.open('', '_blank');
    if (tab) tab.opener = null;
    setCheckingLiveCode(true);
    setAlert('');
    try {
      if (!(await liveCodeOnline())) {
        tab?.close();
        setAlert(liveCodeOffline);
      } else if (tab) {
        tab.location.replace(liveCodeUrl);
      } else {
        setAlert(liveCodePopupNotice);
      }
    } finally { setCheckingLiveCode(false); }
  }

  return <>
    {account && <nav className="panel-services" aria-labelledby="panel-services-heading">
      <h2 id="panel-services-heading">سرویس‌ها</h2>
      <a href="/erae-tori/" target="_blank" rel="noopener noreferrer">ارائه‌طوری</a>
      <a href={talentPath} target="_blank" rel="noopener noreferrer">{talentTitle}</a>
      <a href="https://numeralab.ieaum.ir/" target="_blank" rel="noopener noreferrer">نامرالب</a>
      <a href={andazPath} target="_blank" rel="noopener noreferrer">{andazTitle}</a>
      <button type="button" className="live-code-entry" disabled={checkingLiveCode}
        aria-busy={checkingLiveCode} onClick={() => void openLiveCode()}>{liveCodeLabel}</button>
      <button type="button" onClick={() => setAlert(uniLudoTelegramOnly)}>{uniLudoLabel}</button>
      <button type="button" onClick={() => setAlert(notesSiteNotice)}>{notesLabel}</button>
    </nav>}
    {account && (canManage || canManageQuizzes || legacyAccess || canAccessControlCenter || jetonRights.length>0 || brandHub) && <div className="panel-admin">
      <hr />
      <nav className="panel-services" aria-labelledby="panel-admin-heading">
        <h2 id="panel-admin-heading">{isOwner || canManage ? 'اختصاصی مدیر' : 'اختصاصی ادمین‌ها'}</h2>
        {(canManage || canManageQuizzes || legacyAccess) && <a href="/management/">مدیریت IEAUM</a>}
        {canAccessControlCenter && <a href={controlCenterPath}>داشبورد مدیریت جامع</a>}
        {brandHub && <a href={brandHub}>برند هاب</a>}
        {jetonRights.length>0 && <button type="button" aria-haspopup="dialog" onClick={()=>setJetonsOpen(true)}>{jetonGrantLabel}</button>}
      </nav>
    </div>}
    {jetonRights.length>0&&jetonsOpen&&<ManualJetons operations={jetonRights} onClose={()=>setJetonsOpen(false)}/>}
    {alert && <div className="panel-alert">
      <p role="alert" style={{whiteSpace: 'pre-line'}}>{alert}
        {alert === liveCodePopupNotice && <> <a href={liveCodeUrl} target="_blank" rel="noopener noreferrer">{liveCodeLabel} ↗</a></>}
        {alert === liveCodeOffline && <> برای فعال‌سازی این بخش با <a href={liveCodeContactUrl}>مدیر</a> هماهنگ کنید.</>}
        {alert === uniLudoTelegramOnly && <><br /><a href={uniLudoBot} target="_blank" rel="noopener noreferrer">باز کردن ربات تلگرام ↗</a></>}
        {alert === notesSiteNotice && <><br /><a href={notesPath} target="_blank" rel="noopener noreferrer">ورود به جزوه‌خونه ↗</a></>}
      </p><button type="button" aria-label="بستن اعلان" onClick={() => setAlert('')}>×</button>
    </div>}
    <main className="account-ui text-slate-900">
      {account ? <AccountPanel account={account} showQuizSamples={canManage || isOwner} onLogout={() => { sessionStorage.setItem('ieaum-logged-out', '1'); setAccount(null); }} />
        : <section className="solver-panel mx-auto max-w-lg space-y-4 p-5 sm:p-7">
          <h1 className="service-page-title">ورود به پنل <bdi>IEAUM</bdi></h1>
          {error && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-rose-700">{error}</p>}
          {account === undefined ? <p role="status">در حال بررسی حساب…</p> : <>
            <form onSubmit={login} className="space-y-3">
              <label className="block">نام کاربری<input name="username" dir="ltr" autoComplete="username" maxLength={32} required className={input} /></label>
              <label className="block">رمز عبور<input name="password" dir="ltr" autoComplete="current-password" type="password" maxLength={72} required className={input} /></label>
              <button type="submit" disabled={busy} className="button primary">{busy ? 'در حال ورود…' : 'ورود'}</button>
            </form>
            <div className="flex flex-wrap gap-3 text-sm text-sky-800"><a href={botSignup}>ساخت حساب</a><a href={botReset}>فراموشی رمز عبور</a></div>
          </>}
        </section>}
    </main>
  </>;
}

createRoot(document.getElementById('root')!).render(<Panel />);
