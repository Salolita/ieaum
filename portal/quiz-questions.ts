export interface QuizQuestion {
  prompt: string;
  options: string[];
  correct?: number;
  type?: 'written';
  points?: number;
  modelAnswer?: string;
}

export const quizQuestionLimit = 15;
export const quizSourceMegabytes = 3;
export const quizSourceBytes = quizSourceMegabytes * 1024 * 1024;
export const quizSourceExtensions = ['pdf', 'doc', 'docx', 'pptx', 'txt'] as const;
export const quizGenerationBodyBytes = Math.ceil(quizSourceBytes / 3) * 4 + 20_000;
export const quizDraftBodyBytes = 140_000;

export function quizBodyQuery(action: unknown) {
  if (action === 'quiz:generate') return 'quizBody=generate';
  return action === 'quiz:create' || action === 'quiz:update' || action === 'quiz:submit' ? 'quizBody=draft' : '';
}

export function quizGenerationTransportMessage(action: unknown, status: number) {
  if (action !== 'quiz:generate') return;
  if (status === 413) return `ارسال فایل انجام نشد. یک فایل حداکثر ${quizSourceMegabytes.toLocaleString('fa-IR')} مگابایتی انتخاب کنید.`;
  if (status === 504) return 'مهلت پاسخ سامانه تمام شد. با تعداد سؤال کمتر یا فایل کوتاه‌تر دوباره تلاش کنید.';
}

export function validQuizPoints(value: unknown): value is number {
  return typeof value === 'number' && value >= 0.01 && value <= 100 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;
}

export function quizNumber(value: string) {
  const normalized = value.trim().replace(/[۰-۹٠-٩]/g, digit =>
    String(digit.charCodeAt(0) - (digit >= '۰' ? 0x6f0 : 0x660))).replace(/[٫,]/g, '.');
  return /^(?:\d+(?:\.\d{1,2})?|\.\d{1,2})$/.test(normalized) ? Number(normalized) : NaN;
}

export function quizGenerationSettings(choiceCount: unknown, writtenCount: unknown, totalPoints: unknown) {
  const validCount = (value: unknown): value is number =>
    typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= quizQuestionLimit;
  if (!validCount(choiceCount) || !validCount(writtenCount)) {
    return { field: 'question-count', message: 'تعداد تستی و تشریحی را جداگانه با عدد صحیح بین ۰ تا ۱۵ وارد کنید. برای نوعی که نمی‌خواهید، ۰ بگذارید.' };
  }
  const count = choiceCount + writtenCount;
  if (!count || count > quizQuestionLimit) {
    return { field: 'question-count', message: 'مجموع سؤال‌های تستی و تشریحی باید از ۱ تا ۱۵ باشد.' };
  }
  if (!validQuizPoints(totalPoints)) {
    return { field: 'total-points', message: 'مجموع بارم باید بین ۰٫۰۱ و ۱۰۰ و با حداکثر دو رقم اعشار باشد. مثلاً ۱۸٫۵ یا ۲۰.' };
  }
  if (Math.round(totalPoints * 100) < count) {
    return { field: 'total-points', message: `برای ${count.toLocaleString('fa-IR')} سؤال، مجموع بارم باید دست‌کم ${(count / 100).toLocaleString('fa-IR')} باشد تا هر سؤال حداقل ۰٫۰۱ نمره بگیرد.` };
  }
  return { choiceCount, writtenCount, totalPoints };
}

export function quizMaxScore(questions: QuizQuestion[]) {
  return questions.reduce((sum, question) => sum + Math.round((question.points ?? 1) * 100), 0) / 100;
}
