import './quiz-review.css';
import { useEffect, useState } from 'react';
import { quizNumber } from '../../quiz-questions';
import { formatQuizTime } from '../utils/quiz-time';
import { quizButton as button, quizInput as input } from './QuizStudentPicker';

type Request = <T>(body: Record<string, unknown>) => Promise<T>;
type Person = { first_name: string; last_name: string; student_number?: string | null };
type Score = { score?: number; pending?: boolean; maxScore?: number };
type Result = Score & { username?: string; studentId?: string; submitted_at: string | null; portal_profiles: Person;
  written?: { prompt: string; answer?: string; modelAnswer?: string; points: number; grade?: number; expired?: boolean }[] };
type Feedback = { message: string; error?: boolean };
export type QuizDelivery = { sent: number; unlinked: number; failed: number; inactive: number; unavailable?: boolean;
  failures?: { username: string; name?: string; reason: string }[] };
const format = (number: number) => number.toLocaleString('fa-IR', {maximumFractionDigits:2});
const fullName = (person: Person) => `${person.first_name} ${person.last_name}`.trim();
const describe = (error: unknown) => error instanceof Error ? error.message : 'عملیات انجام نشد.';

export function QuizFeedback({value}: {value?: Feedback}) {
  return value ? <p role={value.error ? 'alert' : 'status'} className={value.error ? 'text-rose-700' : undefined}>{value.message}</p> : null;
}

export function QuizDeliveryReport({delivery,title}: {delivery?: QuizDelivery | null;title:string}) {
  if (!delivery) return null;
  return <details className="quiz-review-box" open={Boolean(delivery.unavailable || delivery.failures?.length)}>
    <summary>{title}</summary>
    {delivery.unavailable ? <p>گزارش تحویل تلگرام در دسترس نیست.</p> : <>
      <p>{format(delivery.sent)} موفق · {format(delivery.failed + delivery.unlinked + delivery.inactive)} نرسیده</p>
      {delivery.failures?.length ? <ul className="quiz-review-list">{delivery.failures.map(person => <li key={person.username}>
        {person.name && <>{person.name} · </>}<bdi>{person.username}</bdi> · {person.reason}
      </li>)}</ul> : null}
    </>}
  </details>;
}

export function QuizTimer({expiresAt, now, durationMinutes}: {expiresAt:number;now:number;durationMinutes?:number|null}) {
  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const duration = durationMinutes ? durationMinutes * 60 : 120;
  const level = seconds <= Math.min(10,duration*.1) ? 'red' : seconds <= Math.min(30,duration*.25) ? 'orange'
    : seconds <= Math.min(60,duration*.5) ? 'yellow' : 'green';
  const time = [Math.floor(seconds / 60),seconds % 60].map(part => part.toLocaleString('fa-IR', {minimumIntegerDigits:2,useGrouping:false})).join(':');
  return <div className="quiz-timer" data-level={level} role="timer" aria-label="زمان باقی‌ماندهٔ آزمون">
    <span>زمان باقی‌مانده</span><strong dir="ltr">{time}</strong>
  </div>;
}

export function QuizTeacherReview({id,mode,request,canEdit,closed,onConfirmed}: {
  id:string; mode:'results'|'grading'; request:Request; canEdit:boolean; closed:boolean; onConfirmed:()=>Promise<void>;
}) {
  const [rows,setRows] = useState<Result[]>();
  const [confirmed,setConfirmed] = useState(false);
  const [canExport,setCanExport] = useState(false);
  const [busy,setBusy] = useState(false);
  const [feedback,setFeedback] = useState<Feedback>();
  const [expanded,setExpanded] = useState<string>();
  const [gradeFeedback,setGradeFeedback] = useState<Record<string,Feedback>>({});
  async function load() {
    const data = await request<{results:Result[];confirmedAt?:string;canExport?:boolean}>({action:mode === 'results' ? 'quiz:results' : 'quiz:grading',id});
    setRows(data.results); setConfirmed(Boolean(data.confirmedAt)); setCanExport(Boolean(data.canExport));
  }
  useEffect(() => { void load().catch(error => setFeedback({message:describe(error),error:true})); }, [id,mode]);

  async function act(work:()=>Promise<void>) {
    setFeedback(undefined); setBusy(true);
    try { await work(); } catch(error) { setFeedback({message:describe(error),error:true}); }
    finally { setBusy(false); }
  }

  const results = mode === 'results';
  return <section className="quiz-review-box" aria-label={results?'نتایج آزمون':'تصحیح سؤالات تشریحی'}>
    <h4>{results?'نتایج آزمون':'تصحیح سوالات تشریحی'}</h4>
    {!rows && !feedback?.error && <p role="status">در حال دریافت…</p>}
    {rows?.length === 0 && <p>هنوز پاسخی برای نمایش وجود ندارد.</p>}
    {results && rows && <div className="quiz-result-scroll" tabIndex={0} aria-label="جدول نتایج آزمون">
      <table className="quiz-result-table"><thead><tr><th>دانشجو</th><th>وضعیت</th><th>زمان ارسال</th><th>نمره</th></tr></thead>
        <tbody>{rows.map(row => <tr key={row.username}><th scope="row">{fullName(row.portal_profiles)}</th>
          <td>{!row.submitted_at?'شرکت نکرده':row.pending?'در انتظار تصحیح':'پاسخ ثبت شده'}</td>
          <td>{row.submitted_at ? formatQuizTime(row.submitted_at) : '—'}</td>
          <td>{row.score !== undefined ? `${format(row.score)} از ${format(row.maxScore ?? 0)}` : '—'}</td></tr>)}</tbody></table>
    </div>}
    {!results && rows && <ul className="quiz-review-list">{rows.filter(row=>row.written?.length).map(row => {
      const studentId = row.studentId!;
      return <li className="quiz-review-box" key={studentId}>
        <div className="quiz-review-heading"><strong>{fullName(row.portal_profiles)}</strong>
          {row.portal_profiles.student_number && <bdi>{row.portal_profiles.student_number}</bdi>}
          <span>{row.pending ? 'در انتظار تصحیح' : 'تصحیح ثبت شد'}</span>
          <button type="button" className={button} aria-expanded={expanded===studentId} onClick={()=>setExpanded(expanded===studentId?undefined:studentId)}>پاسخ‌های تشریحی</button>
        </div>
        {expanded===studentId && <form className="quiz-form" onSubmit={event => {
          event.preventDefault();
          const values = new FormData(event.currentTarget);
          const grades = row.written!.map((_,index)=>quizNumber(String(values.get('grade-' + index) ?? '')));
          setBusy(true);
          setGradeFeedback(previous=>({...previous,[studentId]:{message:'در حال ثبت…'}}));
          void request({action:'quiz:grade',id,studentId,grades}).then(()=>{
            setRows(previous=>previous?.map(entry=>entry.studentId===studentId?{...entry,pending:false,
              written:entry.written?.map((q,i)=>({...q,grade:grades[i]}))}:entry));
            setExpanded(undefined);
            setGradeFeedback(previous=>({...previous,[studentId]:{message:'نمرهٔ تشریحی ثبت شد.'}}));
          },error=>setGradeFeedback(previous=>({...previous,[studentId]:{message:describe(error),error:true}})))
            .finally(()=>setBusy(false));
        }}>
          {row.written!.map((question,index)=><fieldset className="quiz-review-box" key={index}>
            <legend>سؤال {format(index+1)}</legend><strong>{question.prompt}</strong>
            {question.modelAnswer && <details><summary>پاسخ نمونه</summary><p className="quiz-answer-text">{question.modelAnswer}</p></details>}
            <p className="quiz-answer-text">{question.expired?'مهلت نگهداری این پاسخ پایان یافته است.':question.answer || 'دانشجو پاسخ ننوشته است.'}</p>
            <label className="quiz-field">نمره از {format(question.points)}<input className={input} inputMode="decimal" name={'grade-' + index}
              defaultValue={question.grade} required readOnly={!canEdit || confirmed}/></label>
          </fieldset>)}
          {canEdit && !confirmed && <button className={button} disabled={busy}>ثبت تصحیح تشریحی</button>}
        </form>}
        <QuizFeedback value={gradeFeedback[studentId]}/>
      </li>;
    })}</ul>}
    {results && <div className="quiz-review-heading">
      {canExport && <button type="button" className={button} disabled={busy} onClick={()=>void act(async()=>{
        const {csv} = await request<{csv:string}>({action:'quiz:csv',id});
        const url = URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
        const link = document.createElement('a'); link.href = url; link.download = `quiz-${id}.csv`; link.click();
        setTimeout(()=>URL.revokeObjectURL(url),1000);
      })}>دانلود CSV نمره‌ها</button>}
      {canEdit && !confirmed && <button type="button" className={button} disabled={busy||!closed||!rows} onClick={()=>{
        if (!window.confirm('نتایج قطعی و نمرهٔ نهایی شرکت‌کنندگان در تلگرام ارسال شود؟')) return;
        void act(async()=>{
          await request({action:'quiz:finalize',id});
          setConfirmed(true); setFeedback({message:'نتایج تأیید شد.'}); await onConfirmed();
        });
      }}>تأیید نتایج و ارسال نمره</button>}
      {confirmed && <p>نتایج نهایی تأیید شده است.</p>}
    </div>}
    <QuizFeedback value={feedback}/>
  </section>;
}

type ReportQuestion = {prompt:string;type:'choice'|'written';answer:string;correctAnswer?:string;correct?:boolean;points:number|null;max:number};
export function QuizStudentReport({id,title,score,request,expiresAt,closed}: {
  id:string;title:string;score:string;request:Request;expiresAt?:number|null;closed:boolean;
}) {
  const [questions,setQuestions] = useState<ReportQuestion[]>();
  const [feedback,setFeedback] = useState<Feedback>();
  const [busy,setBusy] = useState(false);
  const expired = expiresAt != null && expiresAt <= Date.now();
  return <article className="quiz-review-box" id={'quiz-report-' + id} tabIndex={-1}>
    <h3>{title}</h3><p>{score}</p>
    {expired ? <p>مهلت سه‌روزهٔ مشاهدهٔ پاسخ‌ها تمام شده است.</p> : !closed ? <p>پاسخ‌ها پس از پایان پاسخ‌گویی نمایش داده می‌شوند.</p> : <>
      <button type="button" className={button} aria-expanded={Boolean(questions)} disabled={busy} onClick={()=>{
        if (questions) {setQuestions(undefined);return;}
        setBusy(true);setFeedback(undefined);
        void request<{questions:ReportQuestion[]}>({action:'quiz:report',id}).then(data=>setQuestions(data.questions),error=>
          setFeedback({message:describe(error),error:true})).finally(()=>setBusy(false));
      }}>{questions?'بستن پاسخ‌ها':'مشاهدهٔ پاسخ‌ها'}</button>
      {questions && <ol className="quiz-review-list">{questions.map((question,index)=><li className="quiz-review-box" key={index}>
        <strong>{format(index+1)}. {question.prompt}</strong>
        <p data-result={question.type==='choice' ? question.correct?'correct':'wrong' : undefined}>
          {question.type==='choice' ? question.correct?'✓ پاسخ درست':'✗ پاسخ نادرست' : 'پاسخ تشریحی'} · {question.points===null?'در انتظار تصحیح':`${format(question.points)} از ${format(question.max)}`}
        </p>
        {(question.type==='written'||!question.correct) && <p className="quiz-answer-text">پاسخ شما · {question.answer || 'بدون پاسخ'}</p>}
        {question.correctAnswer && <p className="quiz-answer-text">{question.type==='choice'?'پاسخ درست':'پاسخ نمونه'} · {question.correctAnswer}</p>}
      </li>)}</ol>}
      <QuizFeedback value={feedback}/>
    </>}
  </article>;
}
