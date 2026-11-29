import type { ReviewCallback } from './account-review.js';
export declare function openTalent(chat: string, account?: {
    id: string;
    active: boolean;
    role?: string;
}): Promise<{
    message_id: number;
}>;
export declare function openTalentChat(chat: string, id: string): Promise<boolean>;
export declare function talentCallback(callback: ReviewCallback): Promise<void>;
export declare function handleTalentReply(chat: string, text: string, prompt?: {
    message_id?: number;
    text?: string;
}): Promise<boolean>;
