import { type Course, type PassedCourses } from './andaz-courses.js';
export declare const interdisciplinaryCredits: number[];
export type Plan = Record<string, number>;
export type Plans = {
    a: Plan;
    b: Plan;
};
export type Availability = 'ready' | 'together' | 'blocked' | 'review';
type Reason = {
    key: string;
    text: string;
};
export declare const availabilityLabels: Record<Availability, string>;
export declare function parsePlan(value: unknown): Plan;
export declare function loadPlans(storage: Pick<Storage, 'getItem'>, accountId: string): Plans;
export declare function planStorageKey(accountId: string): string;
export declare function nextTermCourses(passed: PassedCourses): {
    status: Availability;
    reasons: Reason[];
    course: Course;
}[];
export declare function courseImpact(course: Course, passed: PassedCourses): {
    status: Availability;
    reasons: Reason[];
    course: Course;
    path: string[];
    direct: boolean;
    complete: boolean;
    alreadyReady: boolean;
}[];
export declare function evaluatePlan(raw: Plan, passed: PassedCourses): {
    rows: {
        course: Course;
        credits: number;
        valid: boolean;
        status: Availability;
        reasons: Reason[];
    }[];
    opened: {
        course: Course;
        status: Availability;
        reasons: Reason[];
    }[];
    remaining: {
        course: Course;
        status: Availability;
        reasons: Reason[];
    }[];
    selectedCredits: number;
    validCredits: number;
};
export declare function comparePlans(a: ReturnType<typeof evaluatePlan>, b: ReturnType<typeof evaluatePlan>): {
    shared: Course[];
    onlyA: Course[];
    onlyB: Course[];
};
export {};
