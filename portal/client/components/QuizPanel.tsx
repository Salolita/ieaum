import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
import { portal as accountRequest } from '../utils/portal';
import { trackServiceTime } from '../../service-access';
import { onPageHidden } from '../utils/page-presence';
import { formatQuizTime, quizDate } from '../utils/quiz-time';
import {QuizStudentPicker, quizButton as button, quizInput as input, studentNames, type QuizStudent as Student} from './QuizStudentPicker';
import { quizMaxScore, quizNumber, quizQuestionLimit, validQuizPoints, type QuizQuestion } from '../../quiz-questions';
import { QuizAiDesigner } from './QuizAiDesigner';
import { QuizDeliveryReport, QuizFeedback, QuizStudentReport, QuizTeacherReview, QuizTimer, type QuizDelivery } from './QuizReview';

interface Quiz {
  id: string; title: string; content: QuizQuestion[]; published: boolean; audience?: string[];
  course_name: string | null; deadline_at: string | null; duration_minutes: number | null;
  expiresAt?: string | null; questionCount?: number; maxScore?: number;
  portal_profiles?: { first_name: string; last_name: string };
  quiz_version?: string;
  notify_telegram?: boolean;
  invitation_delivery?: QuizDelivery;
  result_delivery?: QuizDelivery;
  reviewExpiresAt?: number | null;
}
interface Score { score: number; pending?: boolean; maxScore?: number; choiceMax?: number }
type Delivery = { delivery?: QuizDelivery | null; notificationsSkipped?: boolean };
const maxScore = (quiz: Quiz) => quiz.maxScore ?? (quiz.content.length ? quizMaxScore(quiz.content) : quiz.questionCount ?? 0);
const scoreText = (score: Score, quiz: Quiz) => score.pending
  ? `نمرهٔ تستی: ${score.score} از ${score.choiceMax ?? 0} · در انتظار تصحیح تشریحی`
  : `${score.score} از ${score.maxScore ?? maxScore(quiz)}`;
const publicationMessage = ({ delivery, notificationsSkipped }: Delivery) =>
  'آزمون منتشر شد.' + (notificationsSkipped ? ' اعلان تلگرام ارسال نشد.' : delivery
    ? ` تلگرام: ${delivery.sent} ارسال شد، ${delivery.unlinked} حساب بدون اتصال، ${delivery.failed} ارسال ناموفق، ${delivery.inactive} حساب غیرفعال.`
    : delivery === null ? ' وضعیت ارسال اعلان در دسترس نیست.' : '');
type Group = {id: string; name: string};
type GroupDraft = {id?: string; name: string; names: string[]};
const blankQuestion = (type?: QuizQuestion['type']): QuizQuestion => ({ prompt: '', options: [], type });

export function QuizPanel({ role, separateGroups = false, groupsOnly = false, management = false, showSamples = false, canCreate = true, canEdit = true, request = accountRequest }: {
  role: 'student' | 'teacher'; management?: boolean; separateGroups?: boolean; groupsOnly?: boolean; showSamples?: boolean; canCreate?: boolean; canEdit?: boolean; request?: typeof accountRequest;
}) {
  const portal = <T,>(data: Record<string, unknown>) => request<T>(management ? { ...data, management: true } : data);
  const selectedQuiz = useRef<string | undefined>(undefined);
  const linkedQuiz = role === 'student' ? new URLSearchParams(location.search).get('quiz') : null;
  const focusedLink = useRef(false);
  const groupHelpId = useId();
  const lastReport = useRef({ id: '', time: 0 });
  const [quizzes, setQuizzes] = useState<Quiz[]>([]);
  const [scores, setScores] = useState<Record<string, Score>>({});
  const [review,setReview] = useState<{id:string;mode:'results'|'grading'}>();
  const [cardFeedback,setCardFeedback] = useState<{id:string;message:string;error?:boolean}>();
  const [attemptFeedback,setAttemptFeedback] = useState<{id:string;message:string;error?:boolean}>();
  const [template, setTemplate] = useState<QuizQuestion[]>(() => [blankQuestion(), blankQuestion()]);
  const count = template.length;
  const [title, setTitle] = useState('');
  const [editing, setEditing] = useState<Quiz | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [tab, setView] = useState<'quizzes' | 'students' | 'grades' | 'groups' | 'report'>(()=>
    role === 'student' && new URLSearchParams(location.search).get('report') === '1' ? 'report' : 'quizzes');
  const view = groupsOnly ? 'groups' : tab;
  const [studentFilter,setStudentFilter] = useState('');
  const loadSequence = useRef(0);
  const [foundStudents, setFoundStudents] = useState<Student[]>();
  const [audience, setAudience] = useState('');
  const [groups, setGroups] = useState<Group[]>();
  const [groupToApply, setGroupToApply] = useState('');
  const [groupDraft, setGroupDraft] = useState<GroupDraft>();
  const [groupError, setGroupError] = useState('');
  const [defaultCourse, setDefaultCourse] = useState('');
  const [course, setCourse] = useState<string | null>(null);
  const [dueDate, setDueDate] = useState(quizDate);
  const [duration, setDuration] = useState('');
  const [clock, setClock] = useState(Date.now);
  const [clockOffset, setClockOffset] = useState(0);
  const [notice, setNotice] = useState('');
  const [formVersion, setFormVersion] = useState(0);
  const [questionsVersion, setQuestionsVersion] = useState(0);
  const [generating, setGenerating] = useState(false);
  const [creationError, setCreationError] = useState('');
  const [notifyTelegram, setNotifyTelegram] = useState(true);
  const [draftNotifications, setDraftNotifications] = useState<Record<string, boolean>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const [quizOffset, setQuizOffset] = useState(0);
  const [moreQuizzes, setMoreQuizzes] = useState(false);

  useEffect(() => { if (!management) return trackServiceTime('quizzes'); }, [management]);

  async function load(offset = quizOffset, student = studentFilter): Promise<void> {
    const sequence = ++loadSequence.current;
    const data = await portal<{ quizzes: Quiz[]; results: (Score & { quiz_id: string })[]; courseName?: string; serverNow?: number; more?: boolean }>(
      { action: 'quiz:list', ...(management ? { offset, audienceStudent:student } : {}), ...(linkedQuiz ? {quiz:linkedQuiz} : {}) });
    if (sequence !== loadSequence.current) return;
    if (management && offset && !data.quizzes.length) return load(Math.max(0, offset - 50),student);
    setStudentFilter(student);
    setQuizOffset(offset);
    setMoreQuizzes(Boolean(data.more));
    setQuizzes(data.quizzes);
    setScores(Object.fromEntries(data.results.map(({ quiz_id, ...score }) => [quiz_id, score])));
    if (data.courseName !== undefined) setDefaultCourse(data.courseName);
    if (data.serverNow !== undefined) setClockOffset(data.serverNow - Date.now());
  }
  useEffect(() => { load().catch((error: Error) => setError(error.message)); }, []);
  useEffect(() => {
    if (focusedLink.current || !linkedQuiz || !quizzes.some(quiz => quiz.id === linkedQuiz)) return;
    const card = document.getElementById((view === 'report' ? 'quiz-report-' : 'quiz-') + linkedQuiz);
    if (card) {
      focusedLink.current = true;
      card.focus({preventScroll:true});
      card.scrollIntoView({block:'start'});
    }
  }, [linkedQuiz, quizzes, view]);
  useEffect(() => {
    if (role === 'teacher' && (view === 'groups' || editorOpen) && !groups) void loadGroups();
  }, [role, view, editorOpen]);
  useEffect(() => {
    if (role !== 'student') return;
    const timer = window.setInterval(() => setClock(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [role]);

  useEffect(() => {
    if (role !== 'student' || view !== 'quizzes') return;
    return onPageHidden(() => {
      const now = Date.now() + clockOffset;
      const ongoing = quizzes.filter((quiz) => quiz.published && scores[quiz.id] === undefined
        && (!quiz.deadline_at || Date.parse(quiz.deadline_at) > now)
        && (!quiz.duration_minutes || Boolean(quiz.expiresAt && Date.parse(quiz.expiresAt) > now)));
      const target = ongoing.find(({ id }) => id === selectedQuiz.current) ??
        (ongoing.length === 1 ? ongoing[0] : undefined);
      if (!target || (lastReport.current.id === target.id && Date.now() - lastReport.current.time < 30_000)) return;
      lastReport.current = { id: target.id, time: Date.now() };
      const url = location.pathname.startsWith('/panel/') ? '/api/account' : '/api/portal';
      void fetch(url, { method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'quiz:departure', id: target.id }),
      }).catch(() => {});
    });
  }, [quizzes, role, view, scores, clockOffset]);

  async function loadGroups() {
    setGroupError('');
    try { setGroups((await portal<{groups: Group[]}>({action:'quiz:groups'})).groups); }
    catch (failure) { setGroupError((failure as Error).message); }
  }

  async function groupMembers(id: string) {
    const {group} = await portal<{group: Group & { students: Student[] }}>({action:'quiz:group-members',id});
    return {id:group.id, name:group.name, names:group.students.map(person => person.username)};
  }

  async function perform(action: () => Promise<void>) {
    setError('');
    setNotice('');
    setBusy(true);
    try { await action(); } catch (error) { setError((error as Error).message); }
    finally { setBusy(false); }
  }

  useEffect(() => { setNotice(''); setError(''); }, [view]);

  function filterQuizzes(student:string) {
    if (busy || generating) return;
    if (editing && !confirm('از ویرایش فعلی بدون ذخیره خارج شوید؟')) return;
    void perform(async () => {
      await load(0,student);
      if (editing) resetEditor();
      setReview(undefined);
      setView('quizzes');
    });
  }

  function openReview(id:string, mode:'results'|'grading') {
    if (editing) resetEditor();
    setReview(previous=>previous?.id===id&&previous.mode===mode?undefined:{id,mode});
  }

  async function performForQuiz(id:string, action:()=>Promise<string|void>, student = false) {
    const feedback = student ? setAttemptFeedback : setCardFeedback;
    feedback(undefined); setBusy(true);
    try {const message = await action(); if (message) feedback({id,message});}
    catch(error) {feedback({id,message:error instanceof Error?error.message:'عملیات انجام نشد.',error:true});}
    finally {setBusy(false);}
  }

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const submitter = (event.nativeEvent as SubmitEvent).submitter;
    const publish = submitter?.getAttribute('value') === 'publish';
    const questions: QuizQuestion[] = [];
    for (const [index, original] of template.entries()) {
      const prompt = String(data.get(`prompt-${index}`) ?? '').trim();
      const value = quizNumber(String(data.get(`points-${index}`) ?? ''));
      if (!validQuizPoints(value)) {
        setCreationError(`بارم سؤال ${(index + 1).toLocaleString('fa-IR')} باید بین ۰٫۰۱ و ۱۰۰ و با حداکثر دو رقم اعشار باشد.`);
        (event.currentTarget.elements.namedItem(`points-${index}`) as HTMLInputElement | null)?.focus();
        return;
      }
      // Keep the original scoring representation for older, unweighted quizzes.
      const points = original.type === 'written' || original.points !== undefined || value !== 1 ? value : undefined;
      questions.push(original.type === 'written'
        ? { prompt, type: 'written', options: [], points, modelAnswer: String(data.get(`model-${index}`) ?? '') }
        : { prompt, correct: Number(data.get(`correct-${index}`)), points,
          options: Array.from({ length: 4 }, (_, option) => String(data.get(`option-${index}-${option}`) ?? '')) });
    }
    void submitDraft(questions, publish);
  }

  async function submitDraft(questions: QuizQuestion[], publish: boolean) {
    setBusy(true); setCreationError(''); setNotice('');
    let id = editing?.id;
    try {
      if (!selected.length) throw new Error('دانشجویان آزمون را انتخاب کنید.');
      const saved = await portal<{ id?: string }>({ action: editing ? 'quiz:update' : 'quiz:create', id, title, questions, audience, notifyTelegram,
        courseName: course ?? defaultCourse, dueDate, durationMinutes: duration });
      id = saved.id ?? id;
    } catch (failure) {
      setCreationError('ذخیرهٔ آزمون — ' + (failure as Error).message); setBusy(false); return;
    }
    if (publish && id) {
      try {
        setNotice(publicationMessage(await portal<Delivery>({ action: 'quiz:publish', id, notifyTelegram })));
      } catch (failure) {
        setCreationError('انتشار آزمون — پیش‌نویس ذخیره شد. ' + (failure as Error).message);
        setEditing({ id, title, content: questions, audience: selected, published: false, course_name: course ?? defaultCourse,
          deadline_at: null, duration_minutes: duration ? Number(duration) : null });
        setBusy(false);
        return;
      }
    } else {
      setNotice(editing?.published ? 'ویرایش آزمون ذخیره شد.' : 'پیش‌نویس ذخیره شد.');
      if (id) setDraftNotifications(previous => ({ ...previous, [id]: notifyTelegram }));
    }
    resetEditor();
    try { await load(editing ? quizOffset : 0); }
    catch (failure) { setError('آزمون ذخیره شد، اما دریافت فهرست انجام نشد. ' + (failure as Error).message); }
    finally { setBusy(false); }
  }

  function resetEditor() {
    setTitle(''); setAudience(''); setEditing(null); setTemplate([blankQuestion(), blankQuestion()]); setEditorOpen(false);
    setFormVersion(version => version + 1); setCreationError('');
    setCourse(null); setDueDate(quizDate()); setDuration(''); setNotifyTelegram(true);
  }

  async function generateQuestions(work: () => Promise<QuizQuestion[]>) {
    const hasQuestions = editorForm.current?.querySelectorAll<HTMLTextAreaElement>('textarea[name^="prompt-"]');
    if (hasQuestions && Array.from(hasQuestions).some(field => field.value.trim()) &&
      !window.confirm('سؤال‌های فعلی فرم با سؤال‌های تازه جایگزین شوند؟')) return;
    setGenerating(true); setCreationError(''); setNotice('');
    try {
      setTemplate(await work());
      setQuestionsVersion(version => version + 1);
      setNotice('سؤال‌ها به فرم اضافه شدند. متن، گزینه‌ها و بارم را پیش از انتشار بررسی کنید.');
    } finally { setGenerating(false); }
  }

  const editorForm = useRef<HTMLFormElement>(null);
  const examples = [
    { prompt: 'برای x³ − x − 2 = 0، بازهٔ [1, 2] و نقطهٔ میانی 1.5 داده شده است. مقدار تابع در نقطهٔ میانی چند است؟', options: ['−0.125', '0.125', '−2', '4'] },
    { prompt: 'با توجه به f(1.5) = −0.125 و f(2) = 4، بازهٔ بعدی در روش دونیم‌سازی کدام است؟', options: ['[1.5, 2]', '[1, 1.5]', '[1, 2]', '[2, 2.5]'] },
  ];
  const matlabExample = { prompt: 'در روش دونیم‌سازی، کدام دستور MATLAB نقطهٔ میانی بازه را در c قرار می‌دهد؟',
    options: ['c = (a + b) / 2;', 'c = (b - a) / 2;', 'c = a + b / 2;', 'c = a * b / 2;'] };
  const enrolled = [...new Set(quizzes.flatMap((quiz) => quiz.audience ?? []))].sort();
  const graded = quizzes.filter((quiz) => scores[quiz.id] !== undefined);
  const selected = studentNames(audience);
  const now = clock + clockOffset;
  const editor = role === 'teacher' && (canCreate || Boolean(editing)) && <details hidden={view !== 'quizzes'} open={editorOpen} onToggle={event => setEditorOpen(event.currentTarget.open)}
      className="rounded-xl border border-slate-200 p-4">
      <summary className="cursor-pointer font-bold">{editing ? 'ویرایش آزمون' : 'ساخت آزمون جدید'}</summary>
      <form className="mt-4 quiz-form" ref={editorForm} onSubmit={create} key={formVersion}
        onInvalid={event => {
          if (event.target instanceof HTMLElement) {
            const label = event.target.closest('label')?.firstChild?.textContent?.trim();
            if (label) setCreationError('اطلاعات آزمون — مقدار «' + label + '» را بررسی کنید.');
          }
        }}>
        {showSamples && canCreate && !editing && <div className="flex flex-wrap gap-2">
        <button type="button" className={button} disabled={generating} onClick={() => {
          setTemplate(examples); setTitle('نمونهٔ دونیم‌سازی'); setFormVersion((version) => version + 1);
        }}>بارگذاری نمونهٔ دونیم‌سازی</button>
        <button type="button" className={button} disabled={generating} onClick={() => {
          setTemplate([matlabExample]); setTitle('نمونهٔ MATLAB'); setFormVersion((version) => version + 1);
        }}>بارگذاری نمونهٔ MATLAB</button>
        </div>}
        <label className="quiz-field">عنوان<input className={input} value={title} onChange={(event) => setTitle(event.target.value)} maxLength={120} required /></label>
        <label className="quiz-field">نام درس<input className={input} value={course ?? defaultCourse} onChange={(event) => setCourse(event.target.value)} maxLength={120} required /></label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="quiz-field"><span>مهلت تا پایان روز <small>(میلادی، وقت تهران)</small></span><input type="date" className={input} min={quizDate()} value={dueDate} onChange={(event) => setDueDate(event.target.value)} /></label>
          <label className="quiz-field"><span>مدت پاسخ‌گویی از شروع <small>(دقیقه، اختیاری)</small></span><input type="number" min="1" max="480" className={input} value={duration} onChange={(event) => setDuration(event.target.value)} placeholder="۳۰" /></label>
        </div>
        {!!groups?.length && <div className="quiz-picker-search quiz-group-control">
          <p className="quiz-group-help text-sm text-slate-600" id={groupHelpId}>برای اضافه شدن دانشجویان به آزمون، حتما روی افزودن اعضای گروه کلیک نمایید.</p>
          <label className="quiz-field">گروه‌های ذخیره‌شده
            <select className={input} aria-describedby={groupHelpId} value={groupToApply} onChange={event => setGroupToApply(event.target.value)}>
            <option value="">انتخاب گروه</option>
            {groups.map(group => <option key={group.id} value={group.id}>{group.name}</option>)}
          </select></label>
          <button type="button" className={button} disabled={busy || !groupToApply} onClick={() => void perform(async () => {
            const group = await groupMembers(groupToApply);
            if (!group.names.length) throw new Error('این گروه دانشجوی فعال ندارد.');
            const merged = [...new Set([...selected,...group.names])];
            if (merged.length > 100) throw new Error('حداکثر ۱۰۰ دانشجو می‌توانند در آزمون شرکت کنند.');
            setAudience(merged.join(', '));
          })}>افزودن اعضای گروه</button>
        </div>}
        {editorOpen && <QuizStudentPicker label="تعداد دانشجویان" selected={selected} onChange={names => setAudience(names.join(', '))} management={management} request={request}/>}
        {canCreate && !editing?.published && <QuizAiDesigner request={portal} course={course ?? defaultCourse} busy={generating || busy}
          onGenerate={generateQuestions} />}
        {template.map((question, index) => <fieldset className="space-y-2 rounded-lg bg-slate-50 p-3" disabled={generating} key={questionsVersion + ':' + index}>
          <legend>سؤال {index + 1}</legend>
          <label className="quiz-field">نوع سؤال<select className={input} value={question.type ?? 'choice'} onChange={event => {
            const type = event.target.value === 'written' ? 'written' : undefined;
            setTemplate(previous => previous.map((entry, position) => position === index ? { ...entry, type } : entry));
          }}><option value="choice">تستی</option><option value="written">تشریحی</option></select></label>
          <label className="quiz-field">متن سؤال<textarea name={`prompt-${index}`} className={input} maxLength={1000} required defaultValue={question.prompt} /></label>
          <fieldset hidden={question.type !== 'written'} disabled={question.type !== 'written'}>
            <label className="quiz-field">پاسخ نمونه (اختیاری، مخصوص تصحیح‌کننده)<textarea className={input} name={`model-${index}`}
              maxLength={1200} defaultValue={question.modelAnswer} /></label>
          </fieldset>
          <fieldset hidden={question.type === 'written'} disabled={question.type === 'written'} className="space-y-2">
            <div className="grid gap-2 sm:grid-cols-2">{Array.from({ length: 4 }, (_, option) =>
            <label className="quiz-field" key={option}>گزینهٔ {option + 1}<input name={`option-${index}-${option}`} className={input} maxLength={200} required defaultValue={question.options[option]} /></label>)}</div>
            <label className="quiz-field">گزینهٔ صحیح<select className={input} name={`correct-${index}`} defaultValue={question.correct ?? 0}>{[0, 1, 2, 3].map((option) => <option value={option} key={option}>{option + 1}</option>)}</select></label>
          </fieldset>
          <label className="quiz-field">بارم سؤال<input name={`points-${index}`} className={input} inputMode="decimal" maxLength={8}
            required defaultValue={question.points ?? 1} /></label>
        </fieldset>)}
        {canEdit && !editing?.published && <label className="flex items-center gap-2"><input className="quiz-checkbox" type="checkbox" checked={notifyTelegram}
          onChange={event => setNotifyTelegram(event.target.checked)} />ارسال اعلان تلگرام به دانشجویان هنگام انتشار</label>}
        {creationError && <p role="alert" className="rounded-lg border border-slate-200 p-3 text-rose-700">{creationError}</p>}
        <div className="flex flex-wrap gap-2">
          <button type="button" className={button} disabled={generating || count >= quizQuestionLimit} onClick={() => setTemplate(previous => [...previous, blankQuestion()])}>افزودن سؤال تستی</button>
          <button type="button" className={button} disabled={generating || count >= quizQuestionLimit} onClick={() => setTemplate(previous => [...previous, blankQuestion('written')])}>افزودن سؤال تشریحی</button>
          <button type="button" className={button} disabled={generating || count <= 1} onClick={() => setTemplate(previous => previous.slice(0, -1))}>حذف سؤال آخر</button>
          <button className={button} disabled={busy || generating}>{editing?.published ? 'ذخیرهٔ ویرایش' : 'ذخیرهٔ پیش‌نویس'}</button>
          {canEdit && !editing?.published && <button className={button} type="submit" value="publish"
            disabled={busy || generating}>ثبت نهایی و ارسال آزمون</button>}
          {editing && <button type="button" className={button} disabled={busy || generating} onClick={resetEditor}>انصراف از ویرایش</button>}
        </div>
      </form>
    </details>;
  return <section className={view === 'students' ? 'space-y-4 quiz-section-spaced quiz-roster' : view === 'groups' || view === 'report' ? 'space-y-4 quiz-section-spaced' : 'space-y-4'} aria-labelledby="quiz-heading">
    {!groupsOnly && <nav aria-label="بخش‌های پنل" className={'account-quiz-nav flex flex-wrap gap-2'+(role==='teacher'?' quiz-staff-nav':'')}>
      <button type="button" className={button} aria-pressed={view === 'quizzes'} onClick={() => setView('quizzes')}>آزمون‌ها</button>
      {role === 'teacher'
        ? <>
          <button type="button" className={button} aria-pressed={view === 'students'} onClick={() => setView('students')}>دانشجویان</button>
          {!separateGroups && <button type="button" className={button} aria-pressed={view === 'groups'} onClick={() => setView('groups')}>گروه‌های دانشجویی</button>}
        </>
        : <><button type="button" className={button} aria-pressed={view === 'grades'} onClick={() => setView('grades')}>نمره‌های من</button>
          <button type="button" className={button} aria-pressed={view === 'report'} onClick={() => setView('report')}>کارنامه آزمون‌های من</button></>}
    </nav>}
    <h2 id="quiz-heading" className="account-quiz-heading text-lg font-bold">{view === 'groups' ? 'گروه‌های دانشجویی' : view === 'students' ? 'دانشجویان آزمون‌های من' : view === 'report' ? 'کارنامه آزمون‌های من' : view === 'grades' ? 'نمره‌های من' : 'آزمون‌ها'}</h2>
    {error && <p role="alert" className="quiz-section-feedback text-rose-700">{error}</p>}
    {notice && <p role="status" className="quiz-section-feedback rounded-lg bg-emerald-50 p-3 text-emerald-700">{notice}</p>}
    {view === 'groups' && role === 'teacher' && <div className="quiz-form">
      {groupError ? <div className="flex flex-wrap gap-3 items-center">
        <p role="alert">{groupError}</p><button type="button" className={button} onClick={() => void loadGroups()}>تلاش دوباره</button>
      </div> : <>
        <div>{canEdit&&<button type="button" className={button} onClick={() => setGroupDraft({name:'',names:[]})}>ساخت گروه</button>}</div>
        {groups?.length ? <ul className="quiz-form">{groups.map(group => <li key={group.id} className="quiz-group rounded-lg border border-slate-200 p-3">
          <strong>{group.name}</strong>
          <button type="button" className={button} disabled={busy||!canEdit} onClick={() => void perform(async () => {
            setGroupDraft(await groupMembers(group.id));
          })}>ویرایش گروه</button>
        </li>)}</ul> : <p>{groups ? 'هنوز گروهی ایجاد نشده است.' : 'در حال دریافت گروه‌ها…'}</p>}
      </>}
      {groupDraft && <form className="quiz-form rounded-xl border border-slate-200 p-4" onSubmit={event => {
        event.preventDefault();
        void perform(async () => {
          await portal({action:'quiz:group-save',id:groupDraft.id,name:groupDraft.name,audience:groupDraft.names.join(', ')});
          setGroupDraft(undefined);
          await loadGroups();
          setNotice('گروه دانشجویی ذخیره شد.');
        });
      }}>
        <label className="quiz-field">نام گروه<input className={input} required maxLength={80} value={groupDraft.name}
          onChange={event => setGroupDraft({...groupDraft,name:event.target.value})}/></label>
        <QuizStudentPicker selected={groupDraft.names} onChange={names => setGroupDraft({...groupDraft,names})} management={management} request={request}/>
        <div className="flex flex-wrap gap-2">
          <button className={button} disabled={busy || !groupDraft.names.length}>ذخیرهٔ گروه</button>
          <button className={button} type="button" onClick={() => setGroupDraft(undefined)}>انصراف</button>
        </div>
      </form>}
    </div>}
    {view === 'students' && role === 'teacher' && <>
      <form className="quiz-form" onSubmit={(event) => {
        event.preventDefault();
        const search = new FormData(event.currentTarget).get('search');
        setFoundStudents(undefined);
        void perform(async () => setFoundStudents((await portal<{ students: Student[] }>({ action: 'quiz:students', search })).students));
      }}>
        <label className="quiz-field">نام، نام کاربری یا شمارهٔ دانشجویی<input name="search" required dir="auto" className={input} maxLength={80} /></label>
        <button className={button} disabled={busy}>یافتن دانشجو</button>
      </form>
      {foundStudents?.length === 0 && <p>دانشجوی فعالی با این مشخصات پیدا نشد.</p>}
      {foundStudents?.map(student => <div key={student.username} className="quiz-form rounded-lg bg-slate-50 p-3">
        <p>{student.first_name} {student.last_name} · <bdi>{student.username}</bdi>{student.student_number && <> · <bdi>{student.student_number}</bdi></>}</p>
        {management && <button type="button" className={button} disabled={busy || generating} onClick={()=>filterQuizzes(student.username)}>مشاهدهٔ آزمون‌های دانشجو</button>}
        {(canCreate || editing) && <button type="button" className={button} onClick={() => {
          setAudience((value) => [...new Set([...value.split(/[\s,،]+/).filter(Boolean), student.username])].join(', '));
          setView('quizzes'); setEditorOpen(true);
        }}>{editing ? 'افزودن به پیش‌نویس در حال ویرایش' : 'افزودن به آزمون جدید'}</button>}
      </div>)}
      {enrolled.length ? <ul className="space-y-2">{enrolled.map((name) => <li className="rounded-lg bg-slate-50 p-3" key={name}>
        {management ? <button type="button" className={button} disabled={busy || generating} onClick={()=>filterQuizzes(name)}>آزمون‌های <bdi>{name}</bdi></button> : <bdi>{name}</bdi>} · {quizzes.filter((quiz) => quiz.audience?.includes(name)).map((quiz) => quiz.title).join('، ')}
      </li>)}</ul> : <p className="text-slate-600">هنوز دانشجویی به آزمون‌های شما اضافه نشده است.</p>}
    </>}
    {view === 'grades' && role === 'student' && (graded.length ? <ul className="space-y-2">{graded.map((quiz) =>
      <li key={quiz.id} className="flex flex-wrap justify-between gap-2 rounded-lg bg-slate-50 p-3">
        <span>{quiz.title}</span><strong>{scoreText(scores[quiz.id], quiz)}</strong>
      </li>)}</ul> : <p className="text-slate-600">هنوز نمره‌ای ثبت نشده است.</p>)}
    {view === 'report' && role === 'student' && (graded.length ? <div className="quiz-form">{graded.map(quiz =>
      <QuizStudentReport key={quiz.id} id={quiz.id} title={quiz.title} score={scoreText(scores[quiz.id],quiz)} request={portal}
        closed={Boolean(quiz.deadline_at&&Date.parse(quiz.deadline_at)<=now)} expiresAt={quiz.reviewExpiresAt}/>)}</div>
      : <p>هنوز آزمونی پاسخ نداده‌اید.</p>)}
    {management && studentFilter && (view === 'students' || view === 'quizzes') && <div className="quiz-group">
      <strong>آزمون‌های <bdi>{studentFilter}</bdi></strong>
      <button type="button" className={button} disabled={busy || generating} onClick={()=>filterQuizzes('')}>نمایش همهٔ آزمون‌ها</button>
    </div>}
    {!editing && editor}
    {view === 'quizzes' && quizzes.length === 0 && <p className="text-slate-600">آزمونی برای نمایش وجود ندارد.</p>}
    {view === 'quizzes' && quizzes.map((quiz) => <article key={quiz.id} id={'quiz-' + quiz.id} tabIndex={linkedQuiz === quiz.id ? -1 : undefined}
      className="quiz-card space-y-3 rounded-xl border border-slate-200 p-4">
      <h3 className="font-bold">{quiz.title}</h3>
      {management && studentFilter && editing?.id===quiz.id && <p className="text-sm">تغییر این آزمون برای همهٔ دانشجویان آن اعمال می‌شود.</p>}
      {management && quiz.portal_profiles && <p>سازنده: {quiz.portal_profiles.first_name} {quiz.portal_profiles.last_name}</p>}
      {(quiz.course_name || quiz.deadline_at || quiz.duration_minutes) && <p className="text-sm">
        {[quiz.course_name, quiz.deadline_at && `مهلت تا ${formatQuizTime(new Date(Date.parse(quiz.deadline_at) - 1000).toISOString())} به وقت تهران`,
          quiz.duration_minutes && `${quiz.duration_minutes.toLocaleString('fa-IR')} دقیقه از شروع`].filter(Boolean).join(' · ')}
      </p>}
      {role === 'teacher' ? <>
        <p className="text-sm text-slate-600">{quiz.published ? quiz.deadline_at && Date.parse(quiz.deadline_at) <= Date.now() ? 'پایان‌یافته' : 'منتشر شده' : 'پیش‌نویس'} · {quiz.audience?.length ?? 0} دانشجوی مجاز</p>
        <div className="flex flex-wrap gap-2">
          {canEdit && (!quiz.published || management) &&
            <button className={button} disabled={busy} onClick={() => {
              setReview(undefined); setCardFeedback(undefined);
              setEditing(quiz); setTitle(quiz.title); setAudience(quiz.audience?.join(', ') ?? ''); setTemplate(quiz.content);
              setFormVersion((version) => version + 1); setEditorOpen(true); setCreationError('');
              setNotifyTelegram(draftNotifications[quiz.id] ?? quiz.notify_telegram ?? true);
              setCourse(quiz.course_name); setDueDate(quiz.deadline_at ? quizDate(new Date(Date.parse(quiz.deadline_at) - 1000)) : '');
              setDuration(quiz.duration_minutes?.toString() ?? '');
            }}>{quiz.published ? 'ویرایش آزمون' : 'ویرایش پیش‌نویس'}</button>}
          {canEdit && !quiz.published && <>
            <label className="flex items-center gap-2"><input className="quiz-checkbox" type="checkbox" checked={draftNotifications[quiz.id] ?? quiz.notify_telegram ?? true} onChange={event => {
              const checked = event.target.checked;
              setDraftNotifications(previous => ({ ...previous, [quiz.id]: checked }));
            }} />ارسال اعلان تلگرام</label>
            <button className={button} disabled={busy || editing?.id === quiz.id} onClick={() => void performForQuiz(quiz.id,async () => {
              const delivery = await portal<Delivery>({ action: 'quiz:publish', id: quiz.id,
                notifyTelegram: draftNotifications[quiz.id] ?? quiz.notify_telegram ?? true });
              await load();
              return publicationMessage(delivery);
            })}>انتشار آزمون</button>
          </>}
          {management && canEdit && <>
            <button className={button} disabled={busy} onClick={() => {
              if (!window.confirm('آزمون و همهٔ پاسخ‌های آن برای همیشه حذف شوند؟')) return;
              void performForQuiz(quiz.id,async () => {
                await portal({ action: 'quiz:delete', id: quiz.id });
                if (editing?.id === quiz.id) { setEditing(null); setEditorOpen(false); }
                await load();
                // The card is removed, so the confirmation belongs to the list.
                setNotice('آزمون حذف شد.');
              });
            }}>حذف آزمون</button>
            <button className={button} disabled={busy} onClick={() => {
              if (!window.confirm('پاسخ‌ها و زمان‌های شروع پاک شوند و آزمون برای ویرایش یا انتشار دوباره به پیش‌نویس برگردد؟')) return;
              void performForQuiz(quiz.id,async () => {
                await portal({ action: 'quiz:reset', id: quiz.id });
                setReview(undefined);
                await load();
                return 'آزمون بازنشانی شد و در پیش‌نویس‌ها قابل ویرایش است.';
              });
            }}>بازنشانی آزمون</button>
          </>}
          {canEdit && quiz.published && (!quiz.deadline_at || Date.parse(quiz.deadline_at) > Date.now()) &&
            <button className={button} disabled={busy} onClick={() => {
              if (!window.confirm('پاسخ‌گویی به این آزمون پایان یابد؟')) return;
              void performForQuiz(quiz.id,async () => {
                await portal({ action: 'quiz:close', id: quiz.id });
                await load();
                return 'پاسخ‌گویی به آزمون بسته شد.';
              });
            }}>پایان پاسخ‌گویی</button>}
          <button type="button" className={button} disabled={busy} aria-expanded={review?.id===quiz.id&&review.mode==='results'}
            onClick={()=>openReview(quiz.id,'results')}>مشاهدهٔ نتایج</button>
          {quiz.published && quiz.content.some(question=>question.type==='written') && canEdit &&
            <button type="button" className={button} disabled={busy} aria-expanded={review?.id===quiz.id&&review.mode==='grading'}
              onClick={()=>openReview(quiz.id,'grading')}>تصحیح سوالات تشریحی</button>}
        </div>
        {editing?.id===quiz.id && editor}
        <QuizFeedback value={cardFeedback?.id===quiz.id?cardFeedback:undefined}/>
        {review?.id===quiz.id && <QuizTeacherReview key={quiz.id+':'+review.mode} id={quiz.id} mode={review.mode} request={portal}
          closed={Boolean(quiz.deadline_at&&Date.parse(quiz.deadline_at)<=Date.now())} canEdit={canEdit} onConfirmed={()=>load()}/>}
        <QuizDeliveryReport title="تحویل اعلان آزمون" delivery={quiz.invitation_delivery}/>
        <QuizDeliveryReport title="تحویل پیام نمرهٔ نهایی" delivery={quiz.result_delivery}/>
      </> : scores[quiz.id] !== undefined ? <p>{scores[quiz.id].pending ? '' : 'نمرهٔ ثبت‌شده: '}{scoreText(scores[quiz.id], quiz)}</p>
        : (quiz.deadline_at && Date.parse(quiz.deadline_at) <= now) || (quiz.expiresAt && Date.parse(quiz.expiresAt) <= now)
          ? <p>مهلت پاسخ‌گویی تمام شده است.</p>
        : quiz.duration_minutes && !quiz.expiresAt ? <div className="space-y-2">
          <p>{quiz.questionCount?.toLocaleString('fa-IR')} سؤال. شمارش زمان با زدن دکمه شروع می‌شود.</p>
          <button type="button" className={button} disabled={busy} onClick={() => void performForQuiz(quiz.id,async () => {
            const data = await portal<{ expiresAt: string; serverNow: number; content: QuizQuestion[] }>({ action: 'quiz:start', id: quiz.id, version: quiz.quiz_version });
            void portal({action:'service:opened',target:'quizzes'}).catch(() => {});
            selectedQuiz.current = quiz.id;
            setClockOffset(data.serverNow - Date.now());
            setQuizzes((previous) => previous.map((item) => item.id === quiz.id ? { ...item, expiresAt: data.expiresAt, content: data.content } : item));
          },true)}>شروع آزمون</button>
          <QuizFeedback value={attemptFeedback?.id===quiz.id?attemptFeedback:undefined}/>
        </div> :
        <form className="space-y-3" onFocus={() => {
          if (selectedQuiz.current !== quiz.id) void portal({action:'service:opened',target:'quizzes'}).catch(() => {});
          selectedQuiz.current = quiz.id;
        }} onSubmit={(event) => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          void performForQuiz(quiz.id,async () => {
            const score = await portal<Score>({ action: 'quiz:submit', id: quiz.id, version: quiz.quiz_version,
              answers: quiz.content.map((question, index) => question.type === 'written'
                ? String(data.get(`answer-${index}`) ?? '').trim() : Number(data.get(`answer-${index}`))) });
            setScores((previous) => ({ ...previous, [quiz.id]: score }));
          },true);
        }}>
          {(quiz.expiresAt || quiz.deadline_at) && <QuizTimer expiresAt={Math.min(quiz.expiresAt?Date.parse(quiz.expiresAt):Infinity,
            quiz.deadline_at?Date.parse(quiz.deadline_at):Infinity)} now={now} durationMinutes={quiz.duration_minutes}/>}
          {quiz.content.map((question, index) => <fieldset className="quiz-question" key={index}>
            <legend>سؤال {(index + 1).toLocaleString('fa-IR')}{question.points !== undefined ? ` · ${question.points.toLocaleString('fa-IR')} نمره` : ''}</legend>
            <p className="quiz-answer-text"><strong>{question.prompt}</strong></p>
            {question.type === 'written' ? <label className="quiz-field">پاسخ تشریحی
              <textarea className={input} name={`answer-${index}`} maxLength={1200} rows={4} /></label>
              : question.options.map((option, value) => <label className="quiz-choice" key={value}><input type="radio" name={`answer-${index}`} value={value} required /><span>{option}</span></label>)}
          </fieldset>)}
          <button className={button} disabled={busy}>ثبت پاسخ</button>
          <QuizFeedback value={attemptFeedback?.id===quiz.id?attemptFeedback:undefined}/>
        </form>}
    </article>)}
    {management && view === 'quizzes' && (moreQuizzes || quizOffset > 0) && <div className="flex flex-wrap gap-2">
      <button type="button" className={button} disabled={busy || !quizOffset} onClick={() => void perform(() => load(quizOffset - 50))}>صفحهٔ قبل</button>
      <button type="button" className={button} disabled={busy || !moreQuizzes} onClick={() => void perform(() => load(quizOffset + 50))}>صفحهٔ بعد</button>
    </div>}
  </section>;
}
