import type { Attendee } from '../client/utils/erae-attendance.js';
export declare function controlCenterPresentationRoster(id: string, data?: Record<string, unknown>): Promise<{
    runId: string;
    participants: Attendee[];
}>;
declare const _default: {
    fetch(request: Request): Promise<Response>;
};
export default _default;
