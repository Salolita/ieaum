import { type ReviewCallback } from './account-review.js';
import { notesLabel } from '../notes.js';
export { notesLabel };
export declare function readNotesLink(): Promise<string | null>;
export declare function notesMenu(chat: string): Promise<void>;
export declare function openNotesSettings(callback: ReviewCallback): Promise<void>;
export declare function saveNotesLink(chat: string, replyTo: string | undefined, value: string): Promise<boolean>;
export declare function validNotesLink(value: string): string | null;
export declare function storeNotesLink(url: string | null): Promise<{
    id: number;
}[]>;
