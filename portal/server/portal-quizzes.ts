import { siteAllowed } from './admin-grants.js';
import { field, limit, PortalError, query, rpc, studentNumber, uuidPattern, write, type Profile } from './portal-store.js';
import { admins } from './account-review.js';
import { ownerAccount, recordDeparture } from './presence.js';
import { telegram, TelegramDeliveryError } from './telegram-delivery.js';
import { csvText } from '../client/utils/csv.js';
import { endOfQuizDate, formatQuizTime, quizDate } from '../client/utils/quiz-time.js';
import { quizMaxScore, quizQuestionLimit, validQuizPoints, type QuizQuestion } from '../quiz-questions.js';
import { generateQuizQuestions } from './quiz-ai.js';

interface Quiz {
  id: string; title: string; published: boolean; content: QuizQuestion[]; audience: string[];
  course_name: string | null; deadline_at: string | null; duration_minutes: number | null;
  portal_profiles?: { first_name: string; last_name: string };
  quiz_version?: string;
  notify_telegram?: boolean;
  results_confirmed_at?: string | null;
}
interface Student { username: string; first_name: string; last_name: string; student_number?: string | null; telegram_id?: string | null; id?: string }
interface StudentGroup { id: string; name: string; student_ids: string[] }
interface Submission { student_id: string; quiz_id: string; answers: (number | string)[]; score: number; submitted_at: string; written_scores: number[] | null; archived_choice_points?: (number | null)[] | null }
const quizFields = 'id,title,published,content,audience,course_name,deadline_at,duration_minutes,quiz_version';

const usernamePattern = /^[a-z0-9_][a-z0-9_.-]{2,31}$/;
const weighted = (questions: QuizQuestion[]) => questions.some(q => q.points !== undefined || q.type === 'written');
const writtenQuestions = (questions: QuizQuestion[]) => questions.flatMap((q, index) => q.type === 'written' ? [{ ...q, index }] : []);
const studentQuestions = (questions: QuizQuestion[]) => questions.map(({ prompt, options, type, points }) =>
  ({ prompt, options, ...(type ? { type } : {}), ...(points !== undefined ? { points } : {}) }));
const pointsAsInteger = (value: number) => Math.round(value * 100);
const retention = 72 * 60 * 60 * 1000;
const reviewExpires = (quiz: Pick<Quiz,'deadline_at'>) => quiz.deadline_at
  ? Date.parse(quiz.deadline_at) + retention : null;
const choiceScore = (questions: QuizQuestion[], answers: (number | string)[]) => questions.reduce((sum, question, index) =>
  sum + (question.type !== 'written' && question.correct === answers[index] ? pointsAsInteger(question.points ?? 1) : 0), 0);

function gradeSummary(questions: QuizQuestion[], score: number, grades: number[] | null) {
  const pending = !grades && questions.some(q => q.type === 'written');
  return { score: weighted(questions) ? score / 100 : score, pending, maxScore: quizMaxScore(questions),
    choiceMax: quizMaxScore(questions.filter(q => q.type !== 'written')) };
}

function validatedQuestions(value: unknown): QuizQuestion[] {
  if (!Array.isArray(value) || !value.length || value.length > quizQuestionLimit) {
    throw new PortalError(422, 'تعداد سؤال‌ها باید بین ۱ تا ۱۵ باشد.');
  }
  return value.map((question: QuizQuestion, index) => {
    const invalid = (message: string): never => { throw new PortalError(422, `سؤال ${index + 1} — ${message}`); };
    if (!question || typeof question.prompt !== 'string' || !question.prompt.trim() || question.prompt.length > 1000) invalid('متن معتبر وارد کنید.');
    const prompt = question.prompt.trim();
    const points = question.points;
    if ((points !== undefined || question.type === 'written') && !validQuizPoints(points)) invalid('بارم باید مثبت، حداکثر ۱۰۰ و با حداکثر دو رقم اعشار باشد.');
    if (question.type === 'written') {
      if (question.modelAnswer !== undefined && (typeof question.modelAnswer !== 'string' || question.modelAnswer.length > 1200)) invalid('پاسخ نمونه حداکثر ۱۲۰۰ نویسه است.');
      return { prompt, type: 'written', options: [], points, modelAnswer: question.modelAnswer?.trim() ?? '' };
    }
    if (question.type !== undefined || !Array.isArray(question.options) || question.options.length !== 4 ||
      question.options.some(option => typeof option !== 'string' || !option.trim() || option.length > 200) ||
      new Set(question.options.map(option => option.trim())).size !== 4 ||
      question.correct === undefined || !Number.isInteger(question.correct) || question.correct < 0 || question.correct > 3) {
      invalid('چهار گزینهٔ متفاوت و گزینهٔ صحیح را وارد کنید.');
    }
    return { prompt, options: question.options.map(option => option.trim()), correct: question.correct,
      ...(points !== undefined ? { points } : {}) };
  });
}

async function activeStudents(usernames: string[], extra: '' | ',telegram_id' | ',id' = '') {
  if (!usernames.length) return [];
  return query<Student[]>('portal_profiles', {
    username: `in.(${usernames.map((username) => `"${username}"`).join(',')})`,
    role: 'eq.student', active: 'eq.true', select: 'username,first_name,last_name' + extra,
  });
}

export async function validateAudience(raw: string, includeIds = false) {
  const audience = [...new Set(raw.toLowerCase().split(/[\s,،]+/).filter(Boolean))];
  if (audience.length < 1 || audience.length > 100 || audience.some(name => !usernamePattern.test(name))) {
    throw new PortalError(422, 'نام کاربری ۱ تا ۱۰۰ دانشجو را وارد کنید.');
  }
  const students = await activeStudents(audience, includeIds ? ',id' : '');
  const found = new Set(students.map(({ username }) => username));
  const missing = audience.filter(username => !found.has(username));
  if (missing.length) throw new PortalError(422, `حساب دانشجویی فعال پیدا نشد: ${missing.join(', ')}`);
  return { audience, students };
}

export async function studentGroups(action: string, body: Record<string, unknown>, ownerId: string) {
  const table = 'portal_quiz_student_groups';
  const owner = { owner_id: 'eq.' + ownerId };
  if (action === 'quiz:groups') {
    const groups = await query<Pick<StudentGroup, 'id' | 'name'>[]>(table, { ...owner, select: 'id,name', order: 'name.asc,id.asc' });
    return { groups };
  }
  const id = field(body, 'id');
  if ((action !== 'quiz:group-save' || id) && !uuidPattern.test(id)) throw new PortalError(422, 'گروه دانشجویی معتبر نیست.');
  const scoped = { ...owner, id: 'eq.' + id };
  if (action === 'quiz:group-members') {
    const [group] = await query<StudentGroup[]>(table, { ...scoped, select: 'id,name,student_ids', limit: '1' });
    if (!group) throw new PortalError(404, 'گروه دانشجویی پیدا نشد.');
    const students = await query<Student[]>('portal_profiles', {
      id: 'in.(' + group.student_ids.join(',') + ')', role: 'eq.student', active: 'eq.true', select: 'username,first_name,last_name', order: 'username.asc',
    });
    return { group: { id:group.id, name:group.name, students } };
  }
  if (action !== 'quiz:group-save') throw new PortalError(400, 'درخواست گروه دانشجویی معتبر نیست.');
  const name = field(body, 'name').trim();
  if (!name || name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(name.replaceAll('\u200c', ''))) {
    throw new PortalError(422, 'برای گروه نامی معتبر و حداکثر ۸۰ نویسه‌ای وارد کنید.');
  }
  const { students } = await validateAudience(field(body, 'audience'), true);
  const values = { name, student_ids: students.map(student => student.id!) };
  const [group] = id
    ? await write<Pick<StudentGroup, 'id' | 'name'>[]>(table, 'PATCH', values, { ...scoped, select: 'id,name' })
    : await write<Pick<StudentGroup, 'id' | 'name'>[]>(table, 'POST', { owner_id: ownerId, ...values }, { select: 'id,name' });
  if (!group) throw new PortalError(404, 'گروه دانشجویی پیدا نشد.');
  return { group };
}

const finalGradeTelegramTimeoutMs = 10_000;

async function sendFinalGrade(message: object) {
  const deadline = Date.now() + finalGradeTelegramTimeoutMs;
  try {
    await telegram('sendMessage', message, finalGradeTelegramTimeoutMs);
  } catch (error) {
    // A transport failure can happen after Telegram accepts the message.
    // Retry once only when Telegram explicitly says the message was rate limited.
    if (!(error instanceof TelegramDeliveryError) || !error.rejected || error.status !== 429 ||
      error.retryAfter === undefined || !Number.isInteger(error.retryAfter) || error.retryAfter < 1 || error.retryAfter > 2) throw error;
    const delay = error.retryAfter * 1000;
    if (deadline - Date.now() - delay < 1000) throw error;
    await new Promise(resolve => setTimeout(resolve, delay));
    const remaining = deadline - Date.now();
    if (remaining < 1000) throw error;
    await telegram('sendMessage', message, remaining);
  }
}

async function quizNotice(audience: string[], makeText: (username: string) => string, link: {text: string; url: string}, kind: 'invitation' | 'final-grade' = 'invitation') {
  const students = new Map((await activeStudents(audience, ',telegram_id')).map(student => [student.username, student]));
  const failures: { username: string; name?: string; reason: string }[] = [];
  const contacts = audience.flatMap(username => {
    const student = students.get(username);
    if (student?.telegram_id) return [student];
    failures.push({username, reason:student ? 'حساب به ربات وصل نیست.' : 'حساب دانشجویی دیگر فعال نیست.'});
    return [];
  });
  let sent = 0;
  for (let index = 0; index < contacts.length; index += 25) {
    if (index) await new Promise(resolve => setTimeout(resolve, 1050));
    await Promise.all(contacts.slice(index, index + 25).map(async student => {
      try {
        const message = {chat_id:student.telegram_id, text:makeText(student.username), reply_markup:{inline_keyboard:[[link]]}};
        if (kind === 'final-grade') await sendFinalGrade({...message,protect_content:true});
        else await telegram('sendMessage',message);
        sent++;
      } catch (error) {
        const code = error instanceof TelegramDeliveryError ? error.status : 0;
        const timedOut = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError');
        if (kind === 'final-grade') console.warn('quiz-final-grade-delivery', code || (timedOut ? 'timeout' : 'transport'));
        failures.push({username:student.username,name:`${student.first_name} ${student.last_name}`,reason:
          code === 403 ? 'کاربر ربات را مسدود کرده یا گفت‌وگو در دسترس نیست.' : code === 400 ? 'گفت‌وگو پیدا نشد. دانشجو باید ربات را باز کند.'
            : code === 429 ? 'تلگرام به سقف درخواست‌ها رسیده است.' : timedOut && kind === 'final-grade'
              ? 'تلگرام در مهلت مقرر تأیید ارسال را برنگرداند. وضعیت دریافت مشخص نیست.'
              : 'ارتباط با تلگرام برقرار نشد یا نتیجهٔ ارسال مشخص نیست.'});
      }
    }));
  }
  return { sent, unlinked: students.size - contacts.length, failed: contacts.length - sent, inactive: audience.length - students.size,
    failures: failures.sort((a,b) => a.username.localeCompare(b.username)) };
}

async function publishedNotice(quiz: Quiz, teacher: Profile) {
  const course = quiz.course_name || teacher.course_name || 'نامرالب';
  const dueDate = quiz.deadline_at && new Date(Date.parse(quiz.deadline_at) - 1000);
  const deadline = dueDate ? quizDate(dueDate) === quizDate() ? 'پایان امروز به وقت تهران'
    : formatQuizTime(dueDate.toISOString()) + ' به وقت تهران' : null;
  const text = [
    `آزمون «${quiz.title}»، توسط استاد ${teacher.first_name} ${teacher.last_name} برای شما در سایت تعریف شد.`,
    deadline ? `مهلت پاسخ‌گویی به آزمون تا ${deadline} است.` : 'آزمون مهلت تقویمی مشخصی ندارد.',
    `درس «${course}» · تعداد سؤال‌ها: ${quiz.content.length.toLocaleString('fa-IR')}`,
    quiz.duration_minutes ? `پس از شروع، ${quiz.duration_minutes.toLocaleString('fa-IR')} دقیقه برای پاسخ‌گویی دارید، تا سقف مهلت آزمون.` : '',
  ].filter(Boolean).join('\n');
  return quizNotice(quiz.audience, () => text, {text:'ورود به آزمون',url:'https://ieaum.ir/panel/?quiz=' + quiz.id + '#quiz-' + quiz.id});
}

async function saveQuizDelivery(quiz: Quiz, kind: 'invitation_delivery' | 'result_delivery', work: Promise<Awaited<ReturnType<typeof quizNotice>>>) {
  const delivery = await work.catch(() => null);
  await write('portal_quizzes', 'PATCH', {[kind]:delivery ?? { unavailable:true }}, {id:'eq.' + quiz.id, quiz_version:'eq.' + quiz.quiz_version});
  return delivery;
}

function questionMarks(quiz: Quiz, row: Submission) {
  let written = 0;
  return quiz.content.map((question,index) => question.type === 'written'
    ? (row.written_scores?.[written++] ?? null)
    : (row.archived_choice_points?.[index] ?? (question.correct === row.answers[index] ? pointsAsInteger(question.points ?? 1) : 0)));
}

async function roster(quiz: Quiz, select: string, includeNumbers = false) {
  if (!quiz.audience.length) return [];
  const [students, submissions] = await Promise.all([
    query<Student[]>('portal_profiles', {
      username:`in.(${quiz.audience.map(name => `"${name}"`).join(',')})`, role:'eq.student',
      select:'id,username,first_name,last_name' + (includeNumbers ? ',student_number' : ''),
    }),
    query<Submission[]>('portal_submissions', {quiz_id:'eq.' + quiz.id, select, limit:'100'}),
  ]);
  const byUsername = new Map(students.map(student => [student.username,student]));
  const byId = new Map(submissions.map(row => [row.student_id,row]));
  return quiz.audience.map(username => {
    const student = byUsername.get(username);
    return {username,student,submission:student ? byId.get(student.id!) : undefined};
  });
}

export async function searchQuizStudents(body: Record<string, unknown>, canSeeNumber: boolean) {
  const term = studentNumber(field(body, 'search')).toLowerCase().replace(/\s+/gu, ' ');
  if (term.length > 80 || /[^\p{L}\p{M}\p{N} ._\u200c-]/u.test(term)) return { students: [], more: false };
  const offset = Number(body.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new PortalError(422, 'صفحهٔ فهرست معتبر نیست.');
  const filters = term.split(' ').filter(Boolean).map(part => {
    const match = `ilike.*${part.replaceAll('_', '\\_')}*`;
    return `or(username.${match},first_name.${match},last_name.${match}${canSeeNumber ? ',student_number.' + match : ''})`;
  });
  const students = await query<Student[]>('portal_profiles', {
    role: 'eq.student', active: 'eq.true', select: 'username,first_name,last_name' + (canSeeNumber ? ',student_number' : ''), order: 'username.asc',
    ...(filters.length ? { and: `(${filters.join(',')})` } : {}), limit: '31', offset: String(offset),
  });
  return { students: students.slice(0, 30), more: students.length > 30 };
}

export const quizManager = (profile: Profile | null) =>
  Boolean(profile && (ownerAccount(profile) ||
    (profile.telegram_id && process.env.TELEGRAM_ADMIN_IDS?.trim() && admins().includes(profile.telegram_id))));

export async function quizAction(action: string, body: Record<string, unknown>, profile: Profile) {
  const manager = body.management === true && await siteAllowed(profile,'legacy.quizzes',quizManager(profile));
  if (body.management === true && !manager) throw new PortalError(403, 'دسترسی مدیر IEAUM لازم است.');
  return handleQuizAction(action, body, profile, manager);
}

export function controlCenterQuizAction(action: string, body: Record<string, unknown>, profile: Profile) {
  return handleQuizAction(action, body, profile, true);
}

export function delegatedQuizDraftAction(action: string, body: Record<string, unknown>, profile: Profile) {
  return handleQuizAction(action,body,profile,false,true);
}

async function handleQuizAction(action: string, body: Record<string, unknown>, profile: Profile, manager: boolean, delegatedDraft = false) {
  const teacher = profile.role === 'teacher' || manager || delegatedDraft;
  const canSeeNumber = profile.role === 'teacher' || ownerAccount(profile);
  const own: Record<string, string> = manager ? {} : { owner_id: `eq.${profile.id}` };
  const visible = { published: 'eq.true', audience: `cs.{"${profile.username}"}` };
  if (action === 'quiz:departure' && !teacher) {
    const id = field(body, 'id');
    if (!uuidPattern.test(id)) throw new PortalError(422, 'آزمون معتبر نیست.');
    await limit('quiz-departure:' + profile.id, 40);
    const [quiz] = await query<Pick<Quiz, 'title' | 'deadline_at' | 'duration_minutes'>[]>('portal_quizzes',
      { id: 'eq.' + id, ...visible, select: 'title,deadline_at,duration_minutes', limit: '1' });
    if (!quiz || (quiz.deadline_at && Date.parse(quiz.deadline_at) <= Date.now())) return { ok: true };
    const [submitted, starts] = await Promise.all([
      query<unknown[]>('portal_submissions', { quiz_id: 'eq.' + id, student_id: 'eq.' + profile.id, select: 'quiz_id', limit: '1' }),
      quiz.duration_minutes ? query<unknown[]>('portal_quiz_starts', {
        quiz_id: 'eq.' + id, student_id: 'eq.' + profile.id, expires_at: 'gt.' + new Date().toISOString(), select: 'quiz_id', limit: '1',
      }) : [],
    ]);
    if (!submitted.length && (!quiz.duration_minutes || starts.length)) {
      await recordDeparture('quiz', id, profile.id, profile.first_name + ' ' + profile.last_name, quiz.title).catch(() => {});
    }
    return { ok: true };
  }
  await limit(`quiz:${profile.id}`, 100);
  if (action === 'quiz:generate') {
    if (!teacher) throw new PortalError(403, 'طرح سؤال فقط برای حساب مجاز تعریف آزمون در دسترس است.');
    return generateQuizQuestions(body, profile.id);
  }
  if (action.startsWith('quiz:group')) {
    if (!teacher) throw new PortalError(403, 'گروه‌های دانشجویی در پنل استاد در دسترس‌اند.');
    return studentGroups(action, body, profile.id);
  }
  if (action === 'quiz:students' && teacher) return searchQuizStudents(body, canSeeNumber);
  if (action === 'quiz:student-lookup' && teacher) {
    const username = field(body, 'username').trim().toLowerCase();
    if (!usernamePattern.test(username)) throw new PortalError(422, 'نام کاربری دقیق دانشجو را وارد کنید.');
    const [student] = await activeStudents([username]);
    if (!student) throw new PortalError(404, 'دانشجوی فعالی با این نام کاربری پیدا نشد.');
    return { student };
  }
  if (action === 'quiz:list') {
    const offset = manager ? Number(body.offset ?? 0) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 5000) throw new PortalError(422, 'صفحهٔ آزمون‌ها معتبر نیست.');
    const quizzes = await query<Quiz[]>('portal_quizzes', {
      ...(teacher ? own : visible), select: quizFields + ',results_confirmed_at' + (teacher ? ',notify_telegram,invitation_delivery,result_delivery' : '') +
        (manager ? ',portal_profiles!portal_quizzes_owner_id_fkey(first_name,last_name)' : ''),
      order: manager ? 'created_at.desc,id.desc' : 'created_at.desc', limit: manager ? '51' : '50',
      ...(offset ? { offset: String(offset) } : {}),
    });
    if (teacher) return { quizzes: quizzes.slice(0, 50), results: [], courseName: profile.course_name ?? '', ...(manager ? { more: quizzes.length > 50 && offset < 5000 } : {}) };
    const requested = field(body, 'quiz');
    if (uuidPattern.test(requested) && !quizzes.some(quiz => quiz.id === requested)) {
      const [linked] = await query<Quiz[]>('portal_quizzes', {id:'eq.' + requested, ...visible, select:quizFields + ',results_confirmed_at', limit:'1'});
      if (linked) quizzes.unshift(linked);
    }
    const byId = new Map(quizzes.map(quiz => [quiz.id, quiz.content]));
    const submissions = quizzes.length ? await query<Submission[]>('portal_submissions', {
      student_id: `eq.${profile.id}`, quiz_id: `in.(${quizzes.map(({ id }) => id).join(',')})`, select: 'quiz_id,score,written_scores',
    }) : [];
    const results = submissions.map(({ quiz_id, score, written_scores }) => ({
      quiz_id, ...gradeSummary(byId.get(quiz_id) ?? [], score, written_scores ?? null),
    }));
    const starts = quizzes.some((quiz) => quiz.duration_minutes) ? await query<{ quiz_id: string; expires_at: string }[]>('portal_quiz_starts', {
      student_id: `eq.${profile.id}`, select: 'quiz_id,expires_at', quiz_id: `in.(${quizzes.map(({ id }) => id).join(',')})`,
    }) : [];
    const now = Date.now();
    return { quizzes: quizzes.map(({ audience: _audience, content, ...quiz }) => {
      const expiresAt = starts.find((start) => start.quiz_id === quiz.id)?.expires_at ?? null;
      const available = (!quiz.deadline_at || Date.parse(quiz.deadline_at) > now)
        && (!quiz.duration_minutes || (expiresAt && Date.parse(expiresAt) > now));
      return { ...quiz, expiresAt, reviewExpiresAt:reviewExpires(quiz), questionCount: content.length,
        maxScore: quizMaxScore(content), content: available ? studentQuestions(content) : [] };
    }), results, serverNow: now };
  }
  if ((action === 'quiz:create' || action === 'quiz:update') && teacher) {
    const title = field(body, 'title').trim();
    const course_name = field(body, 'courseName').trim() || profile.course_name;
    if (!course_name || course_name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(course_name.replaceAll('\u200c', ''))) {
      throw new PortalError(422, 'نام درس را وارد کنید.');
    }
    const date = field(body, 'dueDate');
    const deadline_at = date ? endOfQuizDate(date) : null;
    if (date && (!deadline_at || Date.parse(deadline_at) <= Date.now())) throw new PortalError(422, 'مهلت آزمون باید در آینده باشد.');
    const duration = field(body, 'durationMinutes');
    if (duration && (!/^\d{1,3}$/.test(duration) || Number(duration) < 1 || Number(duration) > 480)) {
      throw new PortalError(422, 'مدت آزمون باید بین ۱ تا ۴۸۰ دقیقه باشد.');
    }
    const duration_minutes = duration ? Number(duration) : null;
    if (!title || title.length > 120) throw new PortalError(422, 'عنوان آزمون باید بین ۱ تا ۱۲۰ نویسه باشد.');
    const content = validatedQuestions(body.questions);
    const { audience } = await validateAudience(field(body, 'audience'));
    const notification = typeof body.notifyTelegram === 'boolean' ? { notify_telegram: body.notifyTelegram } : {};
    const draft = { title, audience, content, course_name, deadline_at, duration_minutes, ...notification };
    if (action === 'quiz:update') {
      const id = field(body, 'id');
      if (!uuidPattern.test(id)) throw new PortalError(422, 'آزمون معتبر نیست.');
      if (manager) {
        if (!await rpc<boolean>('portal_edit_quiz_as_manager', { p_quiz: id, p_values: draft })) {
          throw new PortalError(409, 'اگر آزمون شروع شده یا پاسخ دارد، پیش از ویرایش آن را بازنشانی کنید.');
        }
        return { ok: true, id };
      }
      const updated = await write<{ id: string }[]>('portal_quizzes', 'PATCH', draft, {
        id: `eq.${id}`, ...own, published: 'eq.false', select: 'id',
      });
      if (!updated.length) throw new PortalError(409, 'فقط پیش‌نویس‌های خودتان قابل ویرایش‌اند.');
      return { ok: true, id };
    } else {
      const [saved] = await write<{ id: string }[]>('portal_quizzes', 'POST', { owner_id: profile.id, ...draft }, { select: 'id' });
      return { ok: true, id: saved?.id };
    }
  }

  const id = field(body, 'id');
  if (!uuidPattern.test(id)) throw new PortalError(422, 'آزمون معتبر نیست.');
  const [quiz] = await query<Quiz[]>('portal_quizzes', {
    id: `eq.${id}`, ...(teacher ? own : visible), select: quizFields + ',results_confirmed_at' + (teacher ? ',notify_telegram' : ''),
  });
  if (!quiz) throw new PortalError(404, 'آزمون در دسترس نیست.');
  if (!teacher && (action === 'quiz:start' || action === 'quiz:submit') &&
    body.version !== undefined && body.version !== quiz.quiz_version) {
    throw new PortalError(409, 'آزمون تغییر کرده است. صفحه را تازه‌سازی کنید.');
  }
  if (action === 'quiz:publish' && teacher) {
    if (quiz.deadline_at && Date.parse(quiz.deadline_at) <= Date.now()) throw new PortalError(422, 'مهلت آزمون گذشته است. ابتدا پیش‌نویس را ویرایش کنید.');
    const [published] = await write<(Quiz & { owner_id?: string })[]>('portal_quizzes', 'PATCH', { published: true }, {
      id: `eq.${id}`, ...own, published: 'eq.false', select: manager ? quizFields + ',owner_id' : quizFields,
    });
    if (!published) return { ok: true };
    if ((typeof body.notifyTelegram === 'boolean' ? body.notifyTelegram : quiz.notify_telegram) === false) {
      return { ok: true, notificationsSkipped: true };
    }
    const author = manager && published.owner_id && published.owner_id !== profile.id
      ? (await query<Profile[]>('portal_profiles', { id: 'eq.' + published.owner_id, select: 'first_name,last_name,course_name', limit: '1' }).catch(() => []))[0] ?? profile
      : profile;
    return { ok: true, delivery: await saveQuizDelivery(published,'invitation_delivery',publishedNotice(published,author)) };
  }
  if (teacher && action === 'quiz:close') {
    const now = new Date().toISOString();
    const closed = await write<{ id: string }[]>('portal_quizzes', 'PATCH', { deadline_at: now }, {
      id: 'eq.' + id, ...own, published: 'eq.true', or: `(deadline_at.is.null,deadline_at.gt.${now})`, select: 'id',
    });
    if (!closed.length) throw new PortalError(409, 'این آزمون دیگر باز نیست.');
    return { ok: true };
  }
  if (manager && action === 'quiz:reset') {
    if (!await rpc<boolean>('portal_reset_quiz', { p_quiz: id })) throw new PortalError(404, 'آزمون در دسترس نیست.');
    return { ok: true };
  }
  if (manager && (action === 'quiz:delete-draft' || action === 'quiz:delete')) {
    const removed = await write<{ id: string }[]>('portal_quizzes', 'DELETE', undefined, {
      id: 'eq.' + id, ...(action === 'quiz:delete-draft' ? { published: 'eq.false' } : {}), select: 'id',
    });
    if (!removed.length) throw new PortalError(409, 'این آزمون دیگر پیش‌نویس نیست.');
    return { ok: true };
  }
  if (action === 'quiz:start' && !teacher) {
    const expiresAt = await rpc<string | null>('portal_start_quiz', { p_quiz: id, p_student: profile.id });
    const serverNow = Date.now();
    if (!expiresAt || Date.parse(expiresAt) <= serverNow) throw new PortalError(409, 'آزمون بسته است یا مهلت پاسخ‌گویی تمام شده است.');
    return { expiresAt, serverNow, content: studentQuestions(quiz.content) };
  }
  if (action === 'quiz:report' && !teacher) {
    const expires = reviewExpires(quiz);
    if (!quiz.deadline_at || Date.parse(quiz.deadline_at) > Date.now()) throw new PortalError(409,'کارنامهٔ سؤال‌ها پس از پایان پاسخ‌گویی باز می‌شود.');
    if (!expires || expires <= Date.now()) throw new PortalError(410,'مهلت سه‌روزهٔ مشاهدهٔ پاسخ‌ها تمام شده است.');
    const [submission] = await query<Submission[]>('portal_submissions', {quiz_id:'eq.' + id,student_id:'eq.' + profile.id,
      select:'answers,score,written_scores,archived_choice_points',limit:'1'});
    if (!submission || submission.archived_choice_points) throw new PortalError(404,'پاسخ شما برای این آزمون در دسترس نیست.');
    const marks = questionMarks(quiz,submission);
    return {questions:quiz.content.map((question,index) => {
      const answer = submission.answers[index];
      const points = marks[index];
      return {prompt:question.prompt,type:question.type ?? 'choice',points:points === null ? null : points/100,max:question.points ?? 1,
        ...(question.type === 'written' ? {answer,correctAnswer:question.modelAnswer} :
          {answer:typeof answer === 'number' ? question.options[answer] : '',correctAnswer:question.options[question.correct!],correct:answer === question.correct})};
    })};
  }
  if (action === 'quiz:results' && teacher) {
    const rows = await roster(quiz,'student_id,score,submitted_at,written_scores');
    return {confirmedAt:quiz.results_confirmed_at,canExport:canSeeNumber,results:rows.map(({username,student,submission}) => ({ username,
      portal_profiles:{first_name:student?.first_name ?? username,last_name:student?.last_name ?? ''},
      submitted_at:submission?.submitted_at ?? null, ...(submission ? gradeSummary(quiz.content,submission.score,submission.written_scores ?? null) : {}),
    }))};
  }
  if (action === 'quiz:csv' && teacher) {
    if (!canSeeNumber) throw new PortalError(403,'خروجی شامل شمارهٔ دانشجویی فقط در دسترس استاد یا مالک سامانه است.');
    const rows = await roster(quiz,'student_id,score,submitted_at,answers,written_scores,archived_choice_points',true);
    const headings = quiz.content.flatMap((_,i) => [`سؤال ${i + 1}`,`نوع سؤال ${i + 1}`,`بارم کسب‌شدهٔ سؤال ${i + 1}`]);
    return {csv:csvText([['ردیف','نام و نام خانوادگی','شماره دانشجویی','وضعیت','نمره','از',...headings], ...rows.map(({username,student,submission},i) => {
      const marks = submission && questionMarks(quiz,submission);
      const grade = submission && gradeSummary(quiz.content,submission.score,submission.written_scores ?? null);
      return [i+1,student ? `${student.first_name} ${student.last_name}` : username,student?.student_number ?? '',
        !submission ? 'شرکت نکرده' : grade?.pending ? 'در انتظار تصحیح' : 'پاسخ ثبت شده',grade?.score ?? '',quizMaxScore(quiz.content),
        ...quiz.content.flatMap((question,index) => [question.prompt,question.type === 'written' ? 'تشریحی' : 'تستی',
          marks?.[index] == null ? '' : marks[index]! / 100])];
    })])};
  }
  if (action === 'quiz:finalize' && teacher) {
    const state = await rpc<string>('portal_confirm_quiz_results',{p_quiz:id,p_version:quiz.quiz_version});
    if (state === 'open') throw new PortalError(409,'ابتدا پاسخ‌گویی به آزمون را پایان دهید.');
    if (state === 'pending') throw new PortalError(409,'ابتدا پاسخ‌های تشریحی همهٔ دانشجویان شرکت‌کننده را تصحیح کنید.');
    if (state !== 'new') return {alreadyConfirmed:true};
    const messages = roster(quiz,'student_id,score,submitted_at,written_scores').then(rows => {
      const scores = new Map(rows.flatMap(({username,submission}) => submission
        ? [[username,gradeSummary(quiz.content,submission.score,submission.written_scores ?? null)] as const] : []));
      return quizNotice([...scores.keys()], username => {
        const score = scores.get(username)!;
        return `نمرهٔ نهایی آزمون «${quiz.title}»\n${score.score.toLocaleString('fa-IR')} از ${score.maxScore.toLocaleString('fa-IR')}`;
      }, {text:'کارنامه آزمون‌های من',url:'https://ieaum.ir/panel/?report=1&quiz=' + id},'final-grade');
    });
    const delivery = await saveQuizDelivery(quiz,'result_delivery',messages);
    return {confirmed:true,delivery};
  }
  if (action === 'quiz:grading' && teacher) {
    const written = writtenQuestions(quiz.content);
    const identity = 'first_name,last_name' + (canSeeNumber ? ',student_number' : '');
    const expires = reviewExpires(quiz);
    const expired = expires !== null && expires <= Date.now();
    const rows = await query<(Submission & { portal_profiles: Pick<Student,'first_name'|'last_name'|'student_number'> })[]>('portal_submissions', {
      quiz_id: `eq.${id}`, select: 'score,submitted_at,student_id,written_scores' + (written.length && !expired ? ',answers' : '') +
        ',portal_profiles(' + identity + ')', order: 'submitted_at.desc', limit: '100',
    });
    return { confirmedAt:quiz.results_confirmed_at, results: rows.map(row => ({ submitted_at: row.submitted_at, portal_profiles: row.portal_profiles,
      ...gradeSummary(quiz.content, row.score, row.written_scores ?? null),
      ...(written.length ? { studentId: row.student_id, written: written.map((question, index) => ({
        prompt: question.prompt, modelAnswer: question.modelAnswer, answer: expired ? undefined : row.answers[question.index], expired,
        points: question.points ?? 1, grade: row.written_scores ? row.written_scores[index] / 100 : undefined,
      })) } : {}),
    })) };
  }
  if (action === 'quiz:grade' && teacher) {
    const student = field(body, 'studentId');
    const questions = writtenQuestions(quiz.content);
    const grades = body.grades;
    if (!uuidPattern.test(student) || !questions.length || !Array.isArray(grades) || grades.length !== questions.length ||
      grades.some((grade, index) => grade !== 0 && (!validQuizPoints(grade) || grade > (questions[index].points ?? 1)))) {
      throw new PortalError(422, 'نمرهٔ همهٔ پاسخ‌های تشریحی را بین صفر و بارم همان سؤال وارد کنید.');
    }
    const scope = { quiz_id: 'eq.' + id, student_id: 'eq.' + student };
    const [submission] = await query<Submission[]>('portal_submissions', { ...scope, select: 'answers,score,written_scores,submitted_at,archived_choice_points', limit: '1' });
    if (!submission || !quiz.published) throw new PortalError(404, 'پاسخ آزمون در دسترس نیست.');
    const manual = grades.map(pointsAsInteger);
    const previous = submission.written_scores ?? null;
    const choices = submission.archived_choice_points?.reduce<number>((sum,value) => sum + (value ?? 0),0) ?? choiceScore(quiz.content,submission.answers);
    const score = choices + manual.reduce((sum, value) => sum + value, 0);
    const saved = await rpc<boolean>('portal_save_quiz_grades',{p_quiz:id,p_version:quiz.quiz_version,p_student:student,
      p_submitted:submission.submitted_at,p_previous:previous,p_grades:manual,p_score:score});
    if (!saved) throw new PortalError(409, 'نتیجهٔ آزمون تغییر کرده است. فهرست را دوباره دریافت کنید.');
    return { ok: true, ...gradeSummary(quiz.content, score, manual) };
  }
  if (action === 'quiz:submit' && !teacher) {
    const answers = body.answers as (number | string)[];
    if (!Array.isArray(answers) || answers.length !== quiz.content.length || answers.some((answer, index) =>
      quiz.content[index].type === 'written' ? typeof answer !== 'string' || answer.length > 1200
        : typeof answer !== 'number' || !Number.isInteger(answer) || answer < 0 || answer > 3)) {
      throw new PortalError(422, 'گزینهٔ سؤال‌های تستی را انتخاب کنید و پاسخ تشریحی را حداکثر در ۱۲۰۰ نویسه بنویسید.');
    }
    const points = choiceScore(quiz.content, answers);
    const score = weighted(quiz.content) ? points : points / 100;
    const saved = await rpc<number | null>('portal_submit_quiz_checked', {
      p_quiz: id, p_student: profile.id, p_answers: answers, p_score: score, p_version: quiz.quiz_version,
    });
    if (saved === null) throw new PortalError(409, 'آزمون شروع نشده یا مهلت پاسخ‌گویی تمام شده است.');
    if (quiz.content.some(question => question.type === 'written')) {
      const [result] = await query<Submission[]>('portal_submissions', {
        quiz_id: 'eq.' + id, student_id: 'eq.' + profile.id, select: 'score,written_scores', limit: '1',
      });
      return gradeSummary(quiz.content, result?.score ?? saved, result?.written_scores ?? null);
    }
    return { score: weighted(quiz.content) ? saved / 100 : saved };
  }
  throw new PortalError(403, 'دسترسی به این عملیات مجاز نیست.');
}
