import { createRoot } from 'react-dom/client';
import { useEffect, useRef, useState } from 'react';
import { checkAccess, clearSession, ControlCenterError, errorMessage, openSession } from './api';
import { navigation, path, titles, type Section } from './registry';
import { DashboardPage } from './pages';
import './style.css';

function locationState() {
  const query = new URLSearchParams(location.search);
  const section = query.get('section') ?? 'overview';
  return { section:(titles.has(section) ? section : 'overview') as Section, query };
}

function AccessGate() {
  const [access,setAccess] = useState<'loading'|'allowed'|'login'|'denied'|'retry'>('loading');
  const [reason,setReason] = useState('');
  const [check,setCheck] = useState(0);
  const stamp = useRef(0);

  useEffect(() => {
    const review = () => {
      if (Date.now() - stamp.current < 750) return;
      clearSession();
      setAccess('loading');
      setCheck(value => value + 1);
    };
    const suspend = () => {
      clearSession();
      document.getElementById('control-center-root')!.style.visibility = 'hidden';
    };
    const forceReview = () => { stamp.current = 0; review(); };
    const restore = (event: PageTransitionEvent) => { if (event.persisted) forceReview(); };
    const visibility = () => { if (document.visibilityState === 'visible') review(); };
    window.addEventListener('control-center:check',forceReview);
    window.addEventListener('pagehide',suspend);
    window.addEventListener('pageshow',restore);
    document.addEventListener('visibilitychange',visibility);
    return () => {
      window.removeEventListener('control-center:check',forceReview);
      window.removeEventListener('pagehide',suspend);
      window.removeEventListener('pageshow',restore);
      document.removeEventListener('visibilitychange',visibility);
    };
  },[]);

  useEffect(() => {
    const controller = new AbortController();
    checkAccess(controller.signal).then(() => {
      if (controller.signal.aborted) return;
      openSession();
      setAccess('allowed');
    },failure => {
      if (controller.signal.aborted) return;
      setReason(errorMessage(failure));
      setAccess(failure instanceof ControlCenterError && failure.status === 401 ? 'login'
        : failure instanceof ControlCenterError && failure.status === 403 ? 'denied' : 'retry');
    }).finally(() => {
      if (controller.signal.aborted) return;
      stamp.current = Date.now();
      document.getElementById('control-center-root')!.style.visibility = '';
    });
    return () => { controller.abort(); clearSession(); };
  },[check]);

  if (access === 'allowed') return <ControlCenter/>;
  return <main className="cc-gate cc-card">
    <h1>داشبورد جامع مدیریت IEAUM</h1>
    <p role="status">{access === 'loading' ? 'در حال بررسی دسترسی…' : reason}</p>
    {access === 'login' && <a className="cc-button" href="/panel/">ورود به پنل IEAUM</a>}
    {access === 'retry' && <button className="cc-button" onClick={()=>{setAccess('loading');setCheck(value=>value+1);}}>تلاش دوباره</button>}
  </main>;
}

function ControlCenter() {
  const [locationView,setLocationView] = useState(locationState);
  const [search,setSearch] = useState('');
  const [open,setOpen] = useState(false);
  const [collapsed,setCollapsed] = useState<Record<string,boolean>>({});
  const [exports,setExports] = useState<{filename:string;createdAt:string}[]>([]);
  const drawer = useRef<HTMLElement>(null);
  const toggle = useRef<HTMLButtonElement>(null);
  const { section, query } = locationView;

  useEffect(() => {
    const back = () => setLocationView(locationState());
    const record = (event:Event) => setExports(rows => [(event as CustomEvent).detail,...rows].slice(0,20));
    window.addEventListener('popstate',back);
    window.addEventListener('control-center:export',record);
    return () => { window.removeEventListener('popstate',back);window.removeEventListener('control-center:export',record); };
  },[]);
  useEffect(() => { document.title = titles.get(section) + ' — مدیریت IEAUM'; },[section]);
  useEffect(() => { if (open) drawer.current?.querySelector('button')?.focus(); },[open]);
  useEffect(() => {
    const desktop = matchMedia('(min-width: 961px)');
    const closeOnDesktop = () => { if (desktop.matches) setOpen(false); };
    desktop.addEventListener('change',closeOnDesktop);
    return () => desktop.removeEventListener('change',closeOnDesktop);
  },[]);

  function navigate(next:Section, params:Record<string,string> = {}) {
    history.pushState(null,'',path(next,params));
    setLocationView(locationState());
    setOpen(false);
    window.scrollTo({top:0});
  }
  function closeMenu() { setOpen(false); toggle.current?.focus(); }

  const side = <div className="cc-side-body">
    <div className="cc-side-brand"><b>مدیریت IEAUM</b><button type="button" className="cc-mobile cc-button" onClick={closeMenu}>بستن</button></div>
    <input type="search" aria-label="جست‌وجو در منو" placeholder="جست‌وجو در بخش‌ها" value={search} onChange={event=>setSearch(event.target.value)}/>
    <nav aria-label="ناوبری داشبورد">
      {navigation.map(group => {
        const routes = group.routes.filter(([id,title]) => !search.trim() || title.includes(search.trim()) || id.includes(search.trim().toLowerCase()));
        if (!routes.length) return null;
        const expanded = !collapsed[group.label] || Boolean(search.trim());
        return <div key={group.label}>
          <button className="cc-group" aria-expanded={expanded} type="button" onClick={()=>setCollapsed({ ...collapsed,[group.label]:!collapsed[group.label] })}>{group.label}<span aria-hidden="true">{expanded?'⌄':'‹'}</span></button>
          {expanded && <ul>{routes.map(([id,title])=><li key={id}><a href={path(id)} aria-current={section===id?'page':undefined}
            onClick={event=>{if (!event.ctrlKey&&!event.metaKey&&!event.shiftKey&&!event.altKey) {event.preventDefault();navigate(id);}}}>{title}</a></li>)}</ul>}
        </div>;
      })}
    </nav>
    <a className="cc-legacy-link" href="/management/">مدیریت فعلی IEAUM ↗</a>
  </div>;

  return <div className="cc-layout">
    <aside className="cc-sidebar">{side}</aside>
    {open && <div className="cc-overlay cc-mobile" onClick={event=>{if(event.target===event.currentTarget) closeMenu();}}>
      <aside ref={drawer} role="dialog" aria-modal="true" aria-label="منوی مدیریت" onKeyDown={event=>{
        if(event.key==='Escape') closeMenu();
        if(event.key==='Tab') {
          const targets = [...(drawer.current?.querySelectorAll<HTMLElement>('button,a[href],input')??[])];
          const first=targets[0],last=targets.at(-1);
          if(event.shiftKey && document.activeElement===first){event.preventDefault();last?.focus();}
          if(!event.shiftKey && document.activeElement===last){event.preventDefault();first?.focus();}
        }
      }}>{side}</aside>
    </div>}
    <main className="cc-main" inert={open}>
      <div className="cc-toolbar"><button ref={toggle} type="button" className="cc-mobile cc-button" aria-expanded={open} onClick={()=>setOpen(true)}>منوی مدیریت</button>
        <span>{navigation.find(group=>group.routes.some(([id])=>id===section))?.label}</span>
        <button type="button" className="cc-link" onClick={()=>navigate('services')}>فهرست سرویس‌ها</button></div>
      <h1>{titles.get(section)}</h1>
      <DashboardPage key={section + ':' + query.toString()} section={section} query={query} navigate={navigate} exports={exports}/>
    </main>
  </div>;
}

createRoot(document.querySelector('#control-center-root')!).render(<AccessGate/>);
