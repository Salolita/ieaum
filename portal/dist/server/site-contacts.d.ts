import { type ContactContent } from '../contact-content.js';
export declare function readSiteContacts(request: Request): Promise<Response>;
export declare function loadContactContent(): Promise<ContactContent>;
export declare function replaceSiteContacts(request: Request, submitted: unknown): Promise<Response>;
export declare function saveContactContent(admin: string, submitted: unknown): Promise<Response>;
