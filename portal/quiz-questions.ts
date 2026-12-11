export interface QuizQuestion {
  prompt: string;
  options: string[];
  correct?: number;
  type?: 'written';
  points?: number;
  modelAnswer?: string;
}

export const quizQuestionLimit = 15;
export const quizSourceBytes = 2 * 1024 * 1024;
export const quizGenerationBodyBytes = Math.ceil(quizSourceBytes / 3) * 4 + 20_000;
export const quizDraftBodyBytes = 140_000;

export function quizBodyQuery(action: unknown) {
  if (action === 'quiz:generate') return 'quizBody=generate';
  return action === 'quiz:create' || action === 'quiz:update' || action === 'quiz:submit' ? 'quizBody=draft' : '';
}

export function validQuizPoints(value: unknown): value is number {
  return typeof value === 'number' && value >= 0.01 && value <= 100 &&
    Math.abs(value * 100 - Math.round(value * 100)) < 0.000001;
}

export function quizMaxScore(questions: QuizQuestion[]) {
  return questions.reduce((sum, question) => sum + Math.round((question.points ?? 1) * 100), 0) / 100;
}
