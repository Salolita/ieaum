export type Attendee = {
    id: string | null;
    name: string;
    seconds: number | null;
    active: boolean | null;
    answered: number | null;
};
export type ManagedAttendee = Attendee & {
    studentNumber: string | null;
    accountStatus: 'found' | 'missing' | 'unknown';
};
export declare const attendanceAccountStatus: (status: ManagedAttendee['accountStatus']) => string;
export declare function attendanceDuration(seconds: number | null): string;
export declare function attendanceStatus(active: boolean | null): "ثبت نشده" | "غیرفعال" | "فعال";
export declare function downloadAttendance(rows: Attendee[]): void;
