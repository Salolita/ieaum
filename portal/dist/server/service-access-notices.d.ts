import type { ReviewCallback } from './account-review.js';
export declare const serviceAccessLabel = "\u0627\u0639\u0644\u0627\u0646 \u0648\u0631\u0648\u062F \u0628\u0647 \u0633\u0631\u0648\u06CC\u0633\u200C\u0647\u0627";
declare const serviceNames: {
    solver: string;
    presentation: string;
    panel: string;
    quizzes: string;
    andaz: string;
    talent: string;
    livecode: string;
    notes: string;
    menchak: string;
};
export type ServiceTarget = keyof typeof serviceNames;
export declare const serviceTarget: (value: string) => value is ServiceTarget;
export declare function notifyServiceAccess(profileId: string, chat: string | null | undefined, target: ServiceTarget): Promise<void>;
export declare function showServiceAccessMenu(chat: string): Promise<void>;
export declare function setServiceAccessPreference(callback: ReviewCallback): Promise<void>;
export {};
