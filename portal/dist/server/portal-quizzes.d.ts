import { type Profile } from './portal-store.js';
import { type QuizQuestion } from '../quiz-questions.js';
interface Quiz {
    id: string;
    title: string;
    published: boolean;
    content: QuizQuestion[];
    audience: string[];
    course_name: string | null;
    deadline_at: string | null;
    duration_minutes: number | null;
    portal_profiles?: {
        first_name: string;
        last_name: string;
    };
    quiz_version?: string;
    notify_telegram?: boolean;
}
interface Student {
    username: string;
    first_name: string;
    last_name: string;
    student_number?: string | null;
    telegram_id?: string | null;
    id?: string;
}
interface StudentGroup {
    id: string;
    name: string;
    student_ids: string[];
}
export declare const quizManager: (profile: Profile | null) => boolean;
export declare function quizAction(action: string, body: Record<string, unknown>, profile: Profile): Promise<{
    questions: {
        prompt: string;
        options: string[];
        correct?: number;
        type?: 'written';
        modelAnswer?: string;
        points: number;
    }[];
} | {
    score: number;
    pending: boolean;
    maxScore: number;
    choiceMax: number;
} | {
    groups: Pick<StudentGroup, "id" | "name">[];
    group?: undefined;
} | {
    groups?: undefined;
    group: Pick<StudentGroup, "id" | "name">;
} | {
    ok: boolean;
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students: Student[];
    more: boolean;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student: Student;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    student?: undefined;
    quizzes: Quiz[];
    results: never[];
    courseName: string;
    more?: boolean | undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes: {
        id: string;
        title: string;
        published: boolean;
        course_name: string | null;
        deadline_at: string | null;
        duration_minutes: number | null;
        portal_profiles?: {
            first_name: string;
            last_name: string;
        };
        quiz_version?: string;
        notify_telegram?: boolean;
        expiresAt: string | null;
        questionCount: number;
        maxScore: number;
        content: {
            prompt: string;
            options: string[];
            type?: "written" | undefined;
            points?: number | undefined;
        }[];
    }[];
    results: {
        score: number;
        pending: boolean;
        maxScore: number;
        choiceMax: number;
        quiz_id: string;
    }[];
    serverNow: number;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    content?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    ok: boolean;
    id: string;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    ok: boolean;
    notificationsSkipped: boolean;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok: boolean;
    delivery: {
        sent: number;
        unlinked: number;
        failed: number;
        inactive: number;
    } | null;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt: string;
    serverNow: number;
    content: {
        prompt: string;
        options: string[];
        type?: "written" | undefined;
        points?: number | undefined;
    }[];
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results: {
        score: number;
        pending: boolean;
        maxScore: number;
        choiceMax: number;
        submitted_at: string;
        portal_profiles: Pick<Student, "first_name" | "last_name" | "student_number">;
        studentId?: string | undefined;
        written?: {
            prompt: string;
            modelAnswer: string | undefined;
            answer: string | number;
            points: number;
            grade: number | undefined;
        }[] | undefined;
    }[];
    score?: undefined;
} | {
    score: number;
    pending: boolean;
    maxScore: number;
    choiceMax: number;
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    ok: boolean;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score: number;
}>;
export declare function controlCenterQuizAction(action: string, body: Record<string, unknown>, profile: Profile): Promise<{
    questions: {
        prompt: string;
        options: string[];
        correct?: number;
        type?: 'written';
        modelAnswer?: string;
        points: number;
    }[];
} | {
    score: number;
    pending: boolean;
    maxScore: number;
    choiceMax: number;
} | {
    groups: Pick<StudentGroup, "id" | "name">[];
    group?: undefined;
} | {
    groups?: undefined;
    group: Pick<StudentGroup, "id" | "name">;
} | {
    ok: boolean;
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students: Student[];
    more: boolean;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student: Student;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    student?: undefined;
    quizzes: Quiz[];
    results: never[];
    courseName: string;
    more?: boolean | undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes: {
        id: string;
        title: string;
        published: boolean;
        course_name: string | null;
        deadline_at: string | null;
        duration_minutes: number | null;
        portal_profiles?: {
            first_name: string;
            last_name: string;
        };
        quiz_version?: string;
        notify_telegram?: boolean;
        expiresAt: string | null;
        questionCount: number;
        maxScore: number;
        content: {
            prompt: string;
            options: string[];
            type?: "written" | undefined;
            points?: number | undefined;
        }[];
    }[];
    results: {
        score: number;
        pending: boolean;
        maxScore: number;
        choiceMax: number;
        quiz_id: string;
    }[];
    serverNow: number;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    content?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    ok: boolean;
    id: string;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    ok: boolean;
    notificationsSkipped: boolean;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok: boolean;
    delivery: {
        sent: number;
        unlinked: number;
        failed: number;
        inactive: number;
    } | null;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt: string;
    serverNow: number;
    content: {
        prompt: string;
        options: string[];
        type?: "written" | undefined;
        points?: number | undefined;
    }[];
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results: {
        score: number;
        pending: boolean;
        maxScore: number;
        choiceMax: number;
        submitted_at: string;
        portal_profiles: Pick<Student, "first_name" | "last_name" | "student_number">;
        studentId?: string | undefined;
        written?: {
            prompt: string;
            modelAnswer: string | undefined;
            answer: string | number;
            points: number;
            grade: number | undefined;
        }[] | undefined;
    }[];
    score?: undefined;
} | {
    score: number;
    pending: boolean;
    maxScore: number;
    choiceMax: number;
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    ok: boolean;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score: number;
}>;
export declare function delegatedQuizDraftAction(action: string, body: Record<string, unknown>, profile: Profile): Promise<{
    questions: {
        prompt: string;
        options: string[];
        correct?: number;
        type?: 'written';
        modelAnswer?: string;
        points: number;
    }[];
} | {
    score: number;
    pending: boolean;
    maxScore: number;
    choiceMax: number;
} | {
    groups: Pick<StudentGroup, "id" | "name">[];
    group?: undefined;
} | {
    groups?: undefined;
    group: Pick<StudentGroup, "id" | "name">;
} | {
    ok: boolean;
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students: Student[];
    more: boolean;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student: Student;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    student?: undefined;
    quizzes: Quiz[];
    results: never[];
    courseName: string;
    more?: boolean | undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes: {
        id: string;
        title: string;
        published: boolean;
        course_name: string | null;
        deadline_at: string | null;
        duration_minutes: number | null;
        portal_profiles?: {
            first_name: string;
            last_name: string;
        };
        quiz_version?: string;
        notify_telegram?: boolean;
        expiresAt: string | null;
        questionCount: number;
        maxScore: number;
        content: {
            prompt: string;
            options: string[];
            type?: "written" | undefined;
            points?: number | undefined;
        }[];
    }[];
    results: {
        score: number;
        pending: boolean;
        maxScore: number;
        choiceMax: number;
        quiz_id: string;
    }[];
    serverNow: number;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    content?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    ok: boolean;
    id: string;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    ok: boolean;
    notificationsSkipped: boolean;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok: boolean;
    delivery: {
        sent: number;
        unlinked: number;
        failed: number;
        inactive: number;
    } | null;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt: string;
    serverNow: number;
    content: {
        prompt: string;
        options: string[];
        type?: "written" | undefined;
        points?: number | undefined;
    }[];
    results?: undefined;
    score?: undefined;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results: {
        score: number;
        pending: boolean;
        maxScore: number;
        choiceMax: number;
        submitted_at: string;
        portal_profiles: Pick<Student, "first_name" | "last_name" | "student_number">;
        studentId?: string | undefined;
        written?: {
            prompt: string;
            modelAnswer: string | undefined;
            answer: string | number;
            points: number;
            grade: number | undefined;
        }[] | undefined;
    }[];
    score?: undefined;
} | {
    score: number;
    pending: boolean;
    maxScore: number;
    choiceMax: number;
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    ok: boolean;
} | {
    students?: undefined;
    more?: undefined;
    student?: undefined;
    quizzes?: undefined;
    id?: undefined;
    notificationsSkipped?: undefined;
    ok?: undefined;
    delivery?: undefined;
    expiresAt?: undefined;
    serverNow?: undefined;
    content?: undefined;
    results?: undefined;
    score: number;
}>;
export {};
