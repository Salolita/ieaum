import { andazCategories, courses, type PassedCourses } from '../andaz-courses.js';
import { nextTermCourses, parsePlan } from '../andaz-planner.js';
import { csvText } from '../client/utils/csv.js';
import { PortalError, query, reply, studentNumber, uuidPattern } from './portal-store.js';

type Student = {
  id: string;
  first_name: string;
  last_name: string;
  username: string;
  student_number: string | null;
  passed: { course_id: string; credits: number }[];
};
type Filter = { term: string; cursor: string; includeNumbers: boolean };
const batchSize = 100;
const pageSize = 25;

const normalize = (text: string) => studentNumber(text.normalize('NFKC'))
  .toLowerCase().replace(/ي|ى/g, 'ی').replace(/ك/g, 'ک')
  .replace(/\p{M}/gu, '').replace(/[\s\u200c\u200d]+/g, ' ').trim();
const categoryTitles = new Map(andazCategories.map(({ id, title }) => [id, title]));

async function* students({ term, cursor, includeNumbers }: Filter) {
  let after = cursor;
  for (;;) {
    const batch = await query<Student[]>('portal_profiles', {
      role: 'eq.student', active: 'eq.true', review_status: 'eq.approved',
      select: 'id,first_name,last_name,username,' + (includeNumbers ? 'student_number,' : '') +
        'passed:portal_andaz_passed_courses(course_id,credits)',
      order: 'id.asc', limit: String(batchSize),
      ...(after ? { id: 'gt.' + after } : {}),
      ...(term ? {} : { passed: 'not.is.null' }),
    });
    for (const student of batch) {
      const name = student.first_name + ' ' + student.last_name;
      if (term && ![name, student.username, includeNumbers ? student.student_number ?? '' : ''].some(value => normalize(value).includes(term))) continue;
      const passed = parsePlan(Object.fromEntries(student.passed.map(row => [row.course_id, row.credits])));
      if (term || Object.keys(passed).length) yield { ...student, name, passed };
    }
    if (batch.length < batchSize) return;
    after = batch[batch.length - 1].id;
  }
}

const transcript = (passed: PassedCourses) => courses
  .filter(course => Object.hasOwn(passed, course.id))
  .map(({ id, title }) => ({ title, credits: passed[id] }));

export async function andazReport(body: Record<string, unknown>, allowEligiblePreview = false, includeNumbers = true) {
  const search = typeof body.search === 'string' ? body.search : '';
  const term = normalize(search);
  const cursor = typeof body.cursor === 'string' ? body.cursor : '';
  if (search.length > 100 || (search.trim() && !term) || (cursor && !uuidPattern.test(cursor))) {
    throw new PortalError(422, 'جست‌وجو یا شمارهٔ صفحه معتبر نیست.');
  }

  if (body.format === 'preview') {
    const rows = [];
    let last = '';
    for await (const student of students({ term, cursor, includeNumbers })) {
      if (rows.length === pageSize) return reply({ rows, next: last });
      rows.push({ name: student.name, username: student.username, studentNumber: includeNumbers ? student.student_number : null, courses: transcript(student.passed) });
      last = student.id;
    }
    return reply({ rows, next: '' });
  }

  const previewEligible = allowEligiblePreview && body.format === 'eligible-preview';
  if (body.format !== 'passed' && body.format !== 'eligible' && !previewEligible) throw new PortalError(422, 'نوع گزارش معتبر نیست.');
  const eligible = body.format === 'eligible' || previewEligible;
  const records = [];
  for await (const student of students({ term, cursor: '', includeNumbers })) {
    if (Object.keys(student.passed).length) records.push(student);
  }
  const output = eligible ? eligibleRows(records) : [
    ['نام و نام خانوادگی', 'تعداد درس‌های گذرانده', 'دروس گذرانده', 'جمع واحدهای ثبت‌شده'],
    ...records.sort((a, b) => a.name.localeCompare(b.name, 'fa') || a.username.localeCompare(b.username))
      .map(student => {
        const items = transcript(student.passed);
        return [student.name, items.length, items.map(item => item.title).join('، '), items.reduce((sum, item) => sum + item.credits, 0)];
      }),
  ];
  if (previewEligible) return reply({ columns:output[0], rows:output.slice(1), cohort:records.length });
  return new Response(csvText(output), { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': 'attachment; filename="andaz-' + body.format + '.csv"',
    'Cache-Control': 'private, no-store', 'Referrer-Policy': 'no-referrer', 'X-Content-Type-Options': 'nosniff',
  } });
}

function eligibleRows(records: { passed: PassedCourses }[]) {
  const counts = new Map(courses.map(course => [course.id, { course, ready: 0, together: 0 }]));
  for (const { passed } of records) {
    for (const { course, status } of nextTermCourses(passed)) {
      if (status === 'ready' || status === 'together') counts.get(course.id)![status]++;
    }
  }
  const ranked = [...counts.values()].map(item => ({ ...item, total: item.ready + item.together }))
    .filter(item => item.total > 0)
    .sort((a, b) => b.total - a.total || b.ready - a.ready || a.course.title.localeCompare(b.course.title, 'fa'));
  return [['نام درس', 'دسته', 'تعداد واجد شرایط', 'بدون انتخاب هم‌نیاز', 'به شرط انتخاب هم‌نیاز', 'تعداد دانشجویان بررسی‌شده'],
    ...ranked.map(({ course, total, ready, together }) => [course.title, categoryTitles.get(course.category)!, total, ready, together, records.length])];
}
