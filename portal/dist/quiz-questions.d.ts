export interface QuizQuestion {
    prompt: string;
    options: string[];
    correct?: number;
    type?: 'written';
    points?: number;
    modelAnswer?: string;
}
export declare const quizQuestionLimit = 15;
export declare const quizSourceMegabytes = 3;
export declare const quizSourceBytes: number;
export declare const quizSourceExtensions: readonly ['pdf', 'doc', 'docx', 'pptx', 'txt'];
export declare const quizGenerationBodyBytes: number;
export declare const quizDraftBodyBytes = 140000;
export declare function quizBodyQuery(action: unknown): "" | "quizBody=draft" | "quizBody=generate";
export declare function quizGenerationTransportMessage(action: unknown, status: number): string | undefined;
export declare function validQuizPoints(value: unknown): value is number;
export declare function quizNumber(value: string): number;
export declare function quizGenerationSettings(choiceCount: unknown, writtenCount: unknown, totalPoints: unknown): {
    field: string;
    message: string;
    choiceCount?: undefined;
    writtenCount?: undefined;
    totalPoints?: undefined;
} | {
    field?: undefined;
    message?: undefined;
    choiceCount: number;
    writtenCount: number;
    totalPoints: number;
};
export declare function quizMaxScore(questions: QuizQuestion[]): number;
