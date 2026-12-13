import { type AdminChannel, type AdminGrant, type BotPermission, type SitePermission } from '../admin-permissions.js';
import { type Profile } from './portal-store.js';
declare function getGrant(channel: AdminChannel, subject: string, timeout?: number): Promise<AdminGrant>;
export declare function grantsForSite(profile: Profile | null): Promise<SitePermission[]>;
export declare function siteAllowed(profile: Profile | null, right: SitePermission, legacy?: boolean): Promise<boolean>;
export declare function botGrants(chat: string): Promise<string[]>;
export declare function botAllowed(chat: string, right: BotPermission, legacy?: boolean): Promise<boolean>;
export declare function searchAdminStudents(term: string): Promise<{
    id: string;
    name: string;
    username: string;
    studentNumber: string | null;
}[]>;
export declare function botAdminNames(subjects: string[]): Promise<Map<string, string>>;
export declare function listAdminGrants(channel: AdminChannel, page?: number): Promise<{
    rows: AdminGrant[];
    more: boolean;
}>;
export declare function saveAdminGrant(channel: AdminChannel, subject: string, permissions: unknown, revision: unknown): Promise<AdminGrant | null>;
export declare function manageAdminGrants(profile: Profile, body: Record<string, unknown>): Promise<{
    rows: AdminGrant[];
    more: boolean;
} | {
    sections: {
        [x: string]: string;
    };
    enabled: boolean;
    rows?: undefined;
    name?: undefined;
    grant?: undefined;
} | {
    sections?: undefined;
    enabled?: undefined;
    rows: {
        id: string;
        name: string;
        username: string;
        studentNumber: string | null;
    }[];
    name?: undefined;
    grant?: undefined;
} | {
    sections?: undefined;
    enabled?: undefined;
    rows?: undefined;
    grant: AdminGrant;
    name: string | undefined;
} | {
    sections?: undefined;
    enabled?: undefined;
    rows?: undefined;
    name?: undefined;
    grant: AdminGrant | null;
}>;
export { getGrant };
