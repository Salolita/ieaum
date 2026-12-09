import type { ManagedAttendee } from '../client/utils/erae-attendance.js';
export declare function controlCenterPresentationRoster(id: string, data?: Record<string, unknown>): Promise<{
    runId: string;
    participants: ManagedAttendee[];
}>;
declare const _default: {
    fetch(request: Request): Promise<Response>;
};
export default _default;
