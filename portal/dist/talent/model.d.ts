import type { TopicKind } from './catalog.js';
export declare const skillLevels: readonly [{
    readonly id: 'beginner';
    readonly label: 'مقدماتی';
}, {
    readonly id: 'intermediate';
    readonly label: 'متوسط';
}, {
    readonly id: 'advanced';
    readonly label: 'پیشرفته';
}];
export declare const interestLevels: readonly [{
    readonly id: 'new';
    readonly label: 'از صفر شروع می‌کنم';
}, {
    readonly id: 'beginner';
    readonly label: 'مقدماتی';
}, {
    readonly id: 'intermediate';
    readonly label: 'متوسط';
}, {
    readonly id: 'advanced';
    readonly label: 'پیشرفته';
}];
export declare const learningFocus: readonly [{
    readonly id: 'basics';
    readonly label: 'یادگیری مفاهیم پایه';
}, {
    readonly id: 'review';
    readonly label: 'مرور و رفع اشکال';
}, {
    readonly id: 'practice';
    readonly label: 'حل تمرین و یادگیری عملی';
}, {
    readonly id: 'exam';
    readonly label: 'آمادگی آزمون';
}, {
    readonly id: 'project';
    readonly label: 'راهنمایی در انجام پروژه';
}];
export type TalentDetails = {
    level: string;
    duration: number;
    unit: 'month' | 'year';
    experience: string;
    portfolio: string;
    resume: string;
};
export type InterestDetails = {
    level: string;
    focus: string;
    goal: string;
    need: string;
    preference: string;
};
export type Talent = {
    topic_id: string;
    title: string;
    details: TalentDetails;
};
export type InterestStatus = 'waiting' | 'unlisted' | 'telegram' | 'notified' | 'matched' | 'cancelled';
export type Interest = {
    id: string;
    title: string;
    kind: TopicKind;
    status: InterestStatus;
    details: InterestDetails;
};
export type TalentDashboard = {
    talents: Talent[];
    interests: Interest[];
    connections: {
        id: string;
        title: string;
    }[];
    telegramConnected: boolean;
};
