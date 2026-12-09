import type { ReviewCallback } from './account-review.js';
export declare const adminsLabel = "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0627\u062F\u0645\u06CC\u0646\u200C\u0647\u0627\u06CC \u0631\u0628\u0627\u062A";
export declare function adminBotMessage(chat: string, text: string, replied?: string): Promise<boolean>;
export declare function adminBotCallback(callback: ReviewCallback): Promise<void>;
