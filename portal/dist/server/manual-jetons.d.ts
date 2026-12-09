import { type JetonOperation } from '../jetons.js';
import type { ReviewCallback } from './account-review.js';
export declare function grantJetons(chat: string, id: string, amount: unknown, source: 'site' | 'telegram', requestId: string, operation?: JetonOperation, authorizedSiteDelegate?: boolean): Promise<{
    amount: number;
    repeated: boolean;
}>;
export declare function openJetonBotMenu(chat: string): Promise<void>;
export declare function jetonBotReply(chat: string, text: string, prompt: string | undefined): Promise<boolean>;
export declare function jetonBotCallback(callback: ReviewCallback): Promise<void>;
