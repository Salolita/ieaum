import '../andaz/style.css';
import './style.css';
import { reportServiceAccess, trackServiceTime } from '../portal/service-access';

const status = document.querySelector<HTMLElement>('#notes-status')!;
const login = document.querySelector<HTMLAnchorElement>('#notes-login')!;
const group = document.querySelector<HTMLAnchorElement>('#notes-group')!;
const retry = document.querySelector<HTMLButtonElement>('#notes-retry')!;

async function load() {
  retry.hidden = true;
  status.textContent = 'در حال بررسی دسترسی…';
  try {
    const response = await fetch('/api/account?notes=1',{cache:'no-store',signal:AbortSignal.timeout(8000)});
    if (response.status === 401) {
      status.textContent = 'برای دسترسی به جزوه‌خونه، وارد حساب IEAUM شوید.';
      login.hidden = false;
      return;
    }
    if (!response.ok) throw new Error();
    const {url} = await response.json();
    if (!url) {
      status.textContent = 'مدیر هنوز لینک گروه جزوه‌خونه را تنظیم نکرده است.';
      return;
    }
    group.href = url;
    group.hidden = false;
    status.textContent = 'جزوه‌ها و منابع درسی در گروه تلگرام در دسترس هستند.';
    reportServiceAccess('notes');
    trackServiceTime('notes');
  } catch {
    status.textContent = 'دریافت لینک جزوه‌خونه انجام نشد.';
    retry.hidden = false;
  }
}

retry.addEventListener('click',() => void load());
void load();
