import { useId, useRef, useState } from 'react';
import { quizGenerationSettings, quizNumber, quizSourceBytes, quizSourceExtensions, quizSourceMegabytes, type QuizQuestion } from '../../quiz-questions';
import { quizButton as button, quizInput as input } from './QuizStudentPicker';

async function encode(source: File) {
  const bytes = new Uint8Array(await source.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return { extension: source.name.split('.').pop()?.toLowerCase(), data: btoa(binary) };
}

export function QuizAiDesigner({ request, course, busy, onGenerate }: {
  request: <T>(body: Record<string, unknown>) => Promise<T>;
  course: string;
  busy: boolean;
  onGenerate: (work: () => Promise<QuizQuestion[]>) => Promise<void>;
}) {
  const [difficulty, setDifficulty] = useState('medium');
  const [choice, setChoice] = useState('5');
  const [written, setWritten] = useState('2');
  const [total, setTotal] = useState('20');
  const [description, setDescription] = useState('');
  const [source, setSource] = useState<File>();
  const [confirmed, setConfirmed] = useState(false);
  const [error, setError] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const feedbackId = useId();
  const limitLabel = quizSourceMegabytes.toLocaleString('fa-IR');

  function chooseFile(file?: File) {
    setConfirmed(false);
    const extension = file?.name.split('.').pop()?.toLowerCase();
    const issue = !file ? '' : !file.size ? 'فایل انتخاب‌شده خالی است. فایل دیگری انتخاب کنید.'
      : !quizSourceExtensions.some(value => value === extension) ? 'برای منبع، فایل PDF، Word، PPTX یا TXT انتخاب کنید.'
        : file.size > quizSourceBytes ? `حجم فایل بیشتر از ${limitLabel} مگابایت است. فایل کوچک‌تری انتخاب کنید.` : '';
    if ((!file || issue) && fileInput.current) fileInput.current.value = '';
    setSource(issue ? undefined : file);
    setError(issue);
  }

  async function generate() {
    setError('');
    const settings = quizGenerationSettings(quizNumber(choice), quizNumber(written), quizNumber(total));
    if (typeof settings.message === 'string') { setError(settings.message); return; }
    const { choiceCount, writtenCount, totalPoints } = settings;
    const cleanedDescription = description.trim();
    if (!source && cleanedDescription.split(/\s+/u).filter(word => /[\p{L}\p{N}]/u.test(word)).length < 5) {
      setError('یک فایل منبع انتخاب کنید یا موضوع آزمون را دست‌کم با ۵ کلمه توضیح دهید.');
      return;
    }
    if (!confirmed) { setError('گزینهٔ موافقت با ارسال شرح یا منبع به جمنای را علامت بزنید.'); return; }
    try {
      await onGenerate(async () => {
        const requestSource = source && await encode(source).catch(() => {
          throw new Error('خواندن فایل روی دستگاه انجام نشد. فایل را دوباره انتخاب کنید.');
        });
        const result = await request<{ questions: QuizQuestion[] }>({
          action: 'quiz:generate', difficulty, choiceCount, writtenCount, totalPoints,
          description: cleanedDescription, courseName: course, confirmShare: true, source: requestSource,
        });
        if (!Array.isArray(result.questions) || result.questions.length !== choiceCount + writtenCount) {
          throw new Error('پاسخ جمنای همهٔ سؤال‌ها را نداشت. تعداد سؤال‌ها را کمتر کنید و دوباره تلاش کنید.');
        }
        return result.questions;
      });
    } catch (failure) {
      setError(failure instanceof TypeError ? 'ارتباط مرورگر با سامانه برقرار نشد. اتصال اینترنت را بررسی و دوباره تلاش کنید.'
        : failure instanceof Error ? failure.message : 'طرح سؤال انجام نشد. دوباره تلاش کنید. اطلاعات فرم حفظ شده‌اند.');
    }
  }

  return <details className="rounded-xl border border-slate-200 p-3">
    <summary className="cursor-pointer font-bold">طرح سؤال با هوش مصنوعی</summary>
    <div className="mt-4 quiz-form">
      <label className="quiz-field">سطح سؤال‌ها<select className={input} value={difficulty} onChange={event => setDifficulty(event.target.value)}>
        <option value="easy">ساده</option><option value="medium">متوسط</option><option value="hard">سخت</option>
      </select></label>
      <div className="grid gap-3 sm:grid-cols-3">
        <label className="quiz-field">تعداد تستی<input className={input} inputMode="numeric" value={choice}
          onChange={event => setChoice(event.target.value)} /></label>
        <label className="quiz-field">تعداد تشریحی<input className={input} inputMode="numeric" value={written}
          onChange={event => setWritten(event.target.value)} /></label>
        <label className="quiz-field">مجموع بارم<input className={input} inputMode="decimal" value={total}
          onChange={event => setTotal(event.target.value)} /></label>
      </div>
      <div className="quiz-field">
        <span>جزوه یا منبع (اختیاری، پیشنهادی)</span>
        <div className="flex min-w-0 flex-wrap items-center gap-2">
          <input ref={fileInput} hidden type="file" accept={quizSourceExtensions.map(extension => '.' + extension).join(',')}
            onChange={event => chooseFile(event.target.files?.[0])} />
          <button type="button" className={button} disabled={busy} onClick={() => fileInput.current?.click()}>انتخاب فایل منبع</button>
          {source && <><span dir="auto" className="min-w-0 break-all text-sm">{source.name}</span>
            <button type="button" className={button} disabled={busy} onClick={() => chooseFile()}>حذف فایل</button></>}
        </div>
        <span className="text-sm text-slate-600">PDF، Word، PPTX و TXT با حجم حداکثر {limitLabel} مگابایت.</span>
      </div>
      <label className="quiz-field">موضوع و شرح آزمون
        <textarea className={input} rows={4} maxLength={3000} value={description} onChange={event => {
          setDescription(event.target.value); setConfirmed(false);
        }} />
        <span className="text-sm text-slate-600">۵ کلمه تا ۳۰۰۰ نویسه. اگر فایل بارگذاری کرده‌اید، شرح اختیاری است.</span>
      </label>
      <label className="flex items-start gap-2"><input className="quiz-checkbox mt-1" type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        <span>با ارسال شرح و منبع انتخابی به Google Gemini موافقم. منبع آموزشی باید مجاز و بدون اطلاعات شخصی یا محرمانه باشد.</span>
      </label>
      <button className={button} type="button" disabled={busy} aria-describedby={error ? feedbackId : undefined}
        onClick={() => void generate()}>{busy ? 'در حال طرح سؤال…' : 'ساخت سؤال با جمنای'}</button>
      {error && <p id={feedbackId} role="alert" className="rounded-lg border border-slate-200 p-3 text-rose-700">{error}</p>}
    </div>
  </details>;
}
