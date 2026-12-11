import { type ControlActivity, type ControlMetric, type ControlPage, type ControlUsage, type ControlUsageTime } from '../control-center.js';
type Input = Record<string, unknown>;
export declare const localStamp: (value?: string | null) => string | null;
export declare function serviceUsage(range: unknown): Promise<ControlUsage>;
export declare function serviceTimeUsage(range: unknown): Promise<ControlUsageTime>;
export declare function jetonRecipients(term: unknown, id?: string, includeNumbers?: boolean): Promise<{
    rows: {
        id: string;
        name: string;
        username: string;
        studentNumber: string | null;
    }[];
    more: boolean;
}>;
export declare function accountRows(input: Input, pending: boolean, includeNumbers?: boolean): Promise<ControlPage>;
export declare function comments(input: Input): Promise<ControlPage>;
export declare function presentations(input: Input): Promise<ControlPage>;
export declare function departures(input: Input): Promise<ControlPage>;
export declare function talent(input: Input): Promise<ControlPage>;
export declare function menchak(input: Input): Promise<ControlPage>;
export declare function menchakResults(input: Input): Promise<ControlPage>;
export declare function channels(input: Input): Promise<ControlPage>;
export declare function overview(range: unknown): Promise<{
    metrics: ControlMetric[];
    observedAt: string;
}>;
export declare function recentActivities(range: unknown): Promise<{
    events: ControlActivity[];
    partial: boolean;
}>;
export declare function telegramStatus(): Promise<{
    linked: number | null;
    contacts: number | null;
    week: {
        anchor: string;
        odd: boolean;
    } | null;
    currentWeek: {
        date: string;
        odd: boolean;
    } | null;
    birthday: boolean | null;
}>;
export declare function announcements(input: Input): Promise<ControlPage>;
export declare function requireId(input: Input): string;
export declare function serviceHealth(service: unknown): Promise<{
    backend: string;
    engine: boolean | null;
    ui: string;
    checkedAt: string;
} | {
    backend: string;
    engine: null;
    ui: string;
    checkedAt: string;
} | {
    backend: string;
    engine: null;
    ui: string;
    checkedAt: string;
}>;
export {};
