export interface QuizQuestion {
    prompt: string;
    options: string[];
    correct?: number;
    type?: 'written';
    points?: number;
    modelAnswer?: string;
}
export declare const quizQuestionLimit = 15;
export declare const quizSourceBytes: number;
export declare const quizGenerationBodyBytes: number;
export declare const quizDraftBodyBytes = 140000;
export declare function quizBodyQuery(action: unknown): "" | "quizBody=draft" | "quizBody=generate";
export declare function validQuizPoints(value: unknown): value is number;
export declare function quizMaxScore(questions: QuizQuestion[]): number;
