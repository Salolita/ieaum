import { useState } from 'react';
import { quizQuestionLimit, quizSourceBytes, validQuizPoints, type QuizQuestion } from '../../quiz-questions';
import { quizButton as button, quizInput as input } from './QuizStudentPicker';

async function encode(source: File) {
  const extension = source.name.split('.').pop()?.toLowerCase();
  if (!extension || !['pdf', 'doc', 'docx', 'pptx', 'txt'].includes(extension) || !source.size || source.size > quizSourceBytes) {
    throw new Error('فایل منبع باید PDF، Word، PPTX یا TXT و حداکثر ۲ مگابایت باشد.');
  }
  const bytes = new Uint8Array(await source.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) {
    binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  }
  return { extension, data: btoa(binary) };
}

export function QuizAiDesigner({ request, course, busy, onGenerate }: {
  request: <T>(body: Record<string, unknown>) => Promise<T>;
  course: string;
  busy: boolean;
  onGenerate: (work: () => Promise<QuizQuestion[]>) => void;
}) {
  const [difficulty, setDifficulty] = useState('medium');
  const [choice, setChoice] = useState('5');
  const [written, setWritten] = useState('2');
  const [total, setTotal] = useState('20');
  const [description, setDescription] = useState('');
  const [source, setSource] = useState<File>();
  const [confirmed, setConfirmed] = useState(false);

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
      <label className="quiz-field">جزوه یا منبع (اختیاری، پیشنهادی)
        <input className={input} type="file" accept=".pdf,.doc,.docx,.pptx,.txt" onChange={event => {
          setSource(event.target.files?.[0]); setConfirmed(false);
        }} />
        <span className="text-sm text-slate-600">PDF، Word، PPTX و TXT با حجم حداکثر ۲ مگابایت.</span>
      </label>
      <label className="quiz-field">موضوع و شرح آزمون
        <textarea className={input} rows={4} maxLength={3000} value={description} onChange={event => {
          setDescription(event.target.value); setConfirmed(false);
        }} />
        <span className="text-sm text-slate-600">۵ کلمه تا ۳۰۰۰ نویسه. اگر فایل بارگذاری کرده‌اید، شرح اختیاری است.</span>
      </label>
      <label className="flex items-start gap-2"><input className="quiz-checkbox mt-1" type="checkbox" checked={confirmed} onChange={event => setConfirmed(event.target.checked)} />
        <span>با ارسال شرح و منبع انتخابی به Google Gemini موافقم. منبع آموزشی باید مجاز و بدون اطلاعات شخصی یا محرمانه باشد.</span>
      </label>
      <button className={button} type="button" disabled={busy} onClick={() => onGenerate(async () => {
        const choiceCount = Number(choice), writtenCount = Number(written), totalPoints = Number(total);
        if (!choice || !written || !Number.isInteger(choiceCount) || !Number.isInteger(writtenCount) ||
          choiceCount < 0 || writtenCount < 0 || choiceCount + writtenCount < 1 ||
          choiceCount + writtenCount > quizQuestionLimit || !validQuizPoints(totalPoints)) {
          throw new Error('تعداد سؤال‌ها و مجموع بارم را بررسی کنید. حداکثر ۱۵ سؤال مجاز است.');
        }
        if (!confirmed) throw new Error('ارسال منبع یا شرح به جمنای را تأیید کنید.');
        const result = await request<{ questions: QuizQuestion[] }>({
          action: 'quiz:generate', difficulty, choiceCount, writtenCount, totalPoints,
          description, courseName: course, confirmShare: true, source: source && await encode(source),
        });
        if (!Array.isArray(result.questions) || result.questions.length !== choiceCount + writtenCount) {
          throw new Error('سؤال‌ها کامل دریافت نشدند.');
        }
        return result.questions;
      })}>{busy ? 'در حال طرح سؤال…' : 'ساخت سؤال با جمنای'}</button>
    </div>
  </details>;
}
