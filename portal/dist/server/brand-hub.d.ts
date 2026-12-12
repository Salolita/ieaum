import { type Profile } from './portal-store.js';
export declare function brandHubStart(profile: Profile, owner: boolean, grants: readonly string[]): Promise<string | undefined>;
export declare function brandHubRequest(request: Request, mode: string, siteOrigin: () => string): Promise<Response>;
