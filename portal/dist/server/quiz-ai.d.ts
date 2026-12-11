export declare function generateQuizQuestions(body: Record<string, unknown>, id: string): Promise<{
    questions: {
        prompt: string;
        options: string[];
        correct?: number;
        type?: 'written';
        modelAnswer?: string;
        points: number;
    }[];
}>;
