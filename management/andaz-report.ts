type Student = {
  name: string;
  username: string;
  studentNumber: string | null;
  courses: { title: string; credits: number }[];
};
type Page = { rows: Student[]; next: string };
const numbers = new Intl.NumberFormat('fa-IR');

export function mountAndazReport(panel: HTMLElement, endpoint: string) {
  const form = panel.querySelector<HTMLFormElement>('#andaz-search')!;
  const input = panel.querySelector<HTMLInputElement>('#andaz-search-term')!;
  const format = panel.querySelector<HTMLSelectElement>('#andaz-report-format')!;
  const download = panel.querySelector<HTMLButtonElement>('#andaz-export')!;
  const eligibility = panel.querySelector<HTMLElement>('#andaz-report-eligibility')!;
  const status = panel.querySelector<HTMLElement>('#andaz-report-status')!;
  const results = panel.querySelector<HTMLElement>('#andaz-report-results')!;
  const prev = panel.querySelector<HTMLButtonElement>('#andaz-prev')!;
  const next = panel.querySelector<HTMLButtonElement>('#andaz-next')!;
  const submit = form.querySelector<HTMLButtonElement>('button')!;
  let appliedSearch = '';
  let pages = [''];
  let nextCursor = '';

  function busy(value: boolean) {
    for (const control of [input, submit, format, download]) control.disabled = value;
    prev.disabled = value || pages.length < 2;
    next.disabled = value || !nextCursor;
  }

  async function request(report: object) {
    const response = await fetch(endpoint, { method: 'POST', cache: 'no-store', credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: 'andaz:report', ...report }) });
    if (!response.ok) {
      const data = await response.json().catch(() => null);
      throw new Error(data?.error ?? 'دریافت گزارش انجام نشد.');
    }
    return response;
  }

  function studentCard(row: Student) {
    const card = document.createElement('article');
    const name = document.createElement('h3');
    const identifier = document.createElement('p');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const courses = document.createElement('ul');
    name.textContent = row.name;
    identifier.textContent = [row.username, row.studentNumber].filter(Boolean).join(' · ');
    identifier.dir = 'ltr';
    summary.textContent = row.courses.length ? numbers.format(row.courses.length) + ' درس گذرانده' : 'درسی ثبت نشده است.';
    for (const { title, credits } of row.courses) {
      const item = document.createElement('li');
      item.textContent = title + ' · ' + numbers.format(credits) + ' واحد';
      courses.append(item);
    }
    if (row.courses.length) {
      details.append(summary, courses);
      card.append(name, identifier, details);
    } else card.append(name, identifier, summary.textContent);
    return card;
  }

  async function load(search: string, cursors: string[]) {
    busy(true);
    status.textContent = 'در حال دریافت اطلاعات…';
    try {
      const response = await request({ format: 'preview', search, cursor: cursors.at(-1) });
      if (!response.headers.get('Content-Type')?.includes('application/json')) throw new Error('پاسخ گزارش معتبر نیست.');
      const data = await response.json() as Page;
      results.replaceChildren(...data.rows.map(studentCard));
      appliedSearch = search;
      pages = cursors;
      nextCursor = data.next;
      status.textContent = data.rows.length ? 'صفحهٔ ' + numbers.format(pages.length) : 'دانشجویی برای نمایش پیدا نشد.';
    } catch (failure) {
      status.textContent = failure instanceof Error && failure.name !== 'TypeError' ? failure.message : 'ارتباط با سامانه برقرار نشد.';
    } finally { busy(false); }
  }
  form.addEventListener('submit', event => {
    event.preventDefault();
    void load(input.value.trim(), ['']);
  });
  prev.addEventListener('click', () => void load(appliedSearch, pages.slice(0, -1)));
  next.addEventListener('click', () => void load(appliedSearch, [...pages, nextCursor]));
  format.addEventListener('change', () => { eligibility.hidden = format.value !== 'eligible'; });
  download.addEventListener('click', async () => {
    busy(true);
    status.textContent = 'در حال آماده‌سازی فایل…';
    try {
      const response = await request({ format: format.value, search: input.value.trim() });
      if (!response.headers.get('Content-Type')?.includes('text/csv')) throw new Error('فایل CSV دریافت نشد.');
      const url = URL.createObjectURL(await response.blob());
      const anchor = document.createElement('a');
      anchor.href = url;
      anchor.download = 'andaz-' + format.value + '.csv';
      anchor.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      status.textContent = 'فایل آماده شد.';
    } catch (failure) {
      status.textContent = failure instanceof Error && failure.name !== 'TypeError' ? failure.message : 'ارتباط با سامانه برقرار نشد.';
    } finally { busy(false); }
  });
  void load('', ['']);
}
