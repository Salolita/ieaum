const challenge=new URLSearchParams(location.hash.slice(1)).get('brand-challenge')??'';
if (location.hash) history.replaceState(null,'',location.pathname);

async function enter() {
  if (!/^[a-f0-9]{64}$/.test(challenge)) throw Error('ورود را از دکمهٔ برند‌هاب در نمایه شروع کنید.');
  const response=await fetch('/api/account?brandHub=issue',{method:'POST',cache:'no-store',
    headers:{'Content-Type':'application/json'},body:JSON.stringify({challenge}),signal:AbortSignal.timeout(15_000)});
  const result=await response.json().catch(()=>null);
  if (!response.ok || !result?.destination || !/^[A-Za-z0-9_-]{32}$/.test(result.code??'')) {
    throw Error(result?.error??'ورود به برند‌هاب انجام نشد. دوباره تلاش کنید.');
  }
  const target=new URL(result.destination);
  if (target.protocol!=='https:' || target.pathname!=='/' || target.hash!=='#brand-code='+result.code) {
    throw Error('نشانی ورود به برند‌هاب معتبر نیست.');
  }
  location.replace(target.href);
}

void enter().catch(error=>{
  document.querySelector('#handoff')!.textContent=error instanceof Error && error.name==='Error'
    ? error.message : 'ارتباط با سامانه برقرار نشد. دوباره از نمایه اقدام کنید.';
  document.querySelector<HTMLAnchorElement>('#back')!.hidden=false;
});
