import assert from 'node:assert/strict';
import sessions from '../api/erae-session.ts';
import { coursesById } from '../andaz-courses.ts';
import { digest } from '../server/portal-store.ts';

Object.assign(process.env, { SUPABASE_URL: 'https://andaz-fixture.test', SUPABASE_SECRET_KEY: 'test', TELEGRAM_ADMIN_IDS: '777' });
const ownerCookie = 'A'.repeat(32);
const otherCookie = 'B'.repeat(32);
const target = 'https://ieaum.ir/api/account?siteManagement=1';
const id = (index: number) => '00000000-0000-4000-8000-' + String(index).padStart(12, '0');
const catalog = (course_id: string) => ({ course_id, credits: coursesById.get(course_id)!.credits });
const population = Array.from({ length: 103 }, (_, index) => ({
  id: id(index + 1), role: index === 102 ? 'teacher' : 'student', active: index !== 101,
  username: 'student' + (index + 1), student_number: '4040' + String(index + 1).padStart(5, '0'),
  first_name: index === 100 ? 'کیان' : index === 30 ? '=آزمایش' : 'نام',
  last_name: index === 100 ? 'میرزایی' : 'آزمایشی',
  passed: index === 99 ? [] : index === 100 ? [catalog('24-4'), { course_id:'65', credits:2 }] : index === 30 ? [catalog('16')] : [catalog('24-4')],
}));
let queries = 0;
globalThis.fetch = async (input) => {
  const url = new URL(String(input));
  assert.equal(url.hostname, 'andaz-fixture.test');
  const filter = url.searchParams;
  switch (url.pathname.split('/').at(-1)) {
    case 'portal_sessions': return Response.json([{ profile_id: filter.get('token_hash') === 'eq.' + digest(ownerCookie) ? 'owner' : 'other' }]);
    case 'portal_rate_limit': return Response.json(true);
    case 'portal_profiles': {
      if (filter.get('id') === 'eq.owner') return Response.json([{ id:'owner', username:'saleh_2007k', telegram_id:'1484056418', active:true }]);
      if (filter.get('id') === 'eq.other') return Response.json([{ id:'other', username:'teacher', telegram_id:'777', role:'teacher', active:true }]);
      queries++;
      assert.equal(filter.get('role'), 'eq.student');
      assert.equal(filter.get('active'), 'eq.true');
      assert.equal(filter.get('review_status'), 'eq.approved');
      assert.equal(filter.get('order'), 'id.asc');
      const after = filter.get('id')?.slice(3) ?? '';
      return Response.json(population.filter(student => student.id > after && student.role === 'student' && student.active
        && (filter.get('passed') !== 'not.is.null' || student.passed.length)).slice(0, Number(filter.get('limit'))));
    }
    default: throw Error(url.pathname);
  }
};
const call = (format: string, search = '', cookie = ownerCookie, cursor = '') => sessions.fetch(new Request(target, {
  method:'POST', headers: { Origin:'https://ieaum.ir', 'Content-Type':'application/json', Cookie:'__Host-ieaum=' + cookie },
  body: JSON.stringify({ action:'andaz:report', format, search, cursor }),
}));

assert.equal((await call('passed', '', otherCookie)).status, 403);
assert.equal((await call('eligible', '', '')).status, 403);
const invalid = await call('preview', '', ownerCookie, 'bad');
assert.equal(invalid.status, 422, await invalid.text());
assert.equal(queries, 0);
const first = await (await call('preview')).json();
assert.equal(first.rows.length, 25);
const second = await (await call('preview', '', ownerCookie, first.next)).json();
assert.equal(second.rows[0].username, 'student26');
for (const term of ['كيان ميرزايي', 'STUDENT101', '۴۰۴۰۰۰۱۰۱']) {
  const found = await (await call('preview', term)).json();
  assert.deepEqual(found.rows.map(row => row.name), ['کیان میرزایی']);
}
assert.deepEqual((await (await call('preview', 'student100')).json()).rows[0].courses, []);

const passed = await call('passed');
assert.equal(passed.status, 200);
assert.match(passed.headers.get('Cache-Control')!, /no-store/);
assert.match(passed.headers.get('Content-Type')!, /^text\/csv/);
const text = new TextDecoder('utf-8', { ignoreBOM: true }).decode(await passed.arrayBuffer());
assert.equal(text.charCodeAt(0), 0xFEFF);
assert.equal(text.split('\r\n').length, 101);
assert.match(text, /"'=آزمایش/);
assert.match(text, /"کیان میرزایی","2"/);
assert.doesNotMatch(text, /404000101|student101/);
const narrowed = await (await call('passed', 'student101')).text();
assert.equal(narrowed.split('\r\n').length, 2);

const eligible = await (await call('eligible', 'کیان')).text();
assert.match(eligible, /به شرط انتخاب هم‌نیاز/);
assert.doesNotMatch(eligible, /کیان|student101/);
const approvedRows = eligible.split('\r\n').slice(1);
assert.ok(approvedRows.length > 0);
assert.ok(approvedRows.every(row => row.endsWith(',"1"')));
assert.ok(!approvedRows.some(row => row.includes(coursesById.get('24-4')!.title)));
assert.equal((await (await call('eligible', 'student100')).text()).split('\r\n').length, 1);
const ranked = (await (await call('eligible')).text()).split('\r\n').slice(1);
const ranking = new Map(ranked.map(row => {
  const [title, , total, ready, together] = row.slice(1, -1).split('","');
  return [title, [Number(total), Number(ready), Number(together)]];
}));
assert.deepEqual(ranking.get('ریاضی عمومی ۲'), [1, 1, 0]);
assert.deepEqual(ranking.get('معادلات دیفرانسیل'), [1, 0, 1]);
assert.equal(ranking.get('اصول حسابداری و هزینه‌یابی'), undefined);
const totals = [...ranking.values()].map(([total]) => total);
assert.deepEqual(totals, totals.toSorted((a, b) => b - a));
console.log('Verified authorized Andaz report search, pagination, both CSV formats, and confidential data boundaries.');
