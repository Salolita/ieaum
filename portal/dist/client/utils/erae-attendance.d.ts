export type Attendee = {
    id: string | null;
    name: string;
    studentNumber: string | null;
    seconds: number | null;
    active: boolean | null;
    answered: number | null;
};
export declare function attendanceDuration(seconds: number | null): string;
export declare function attendanceStatus(active: boolean | null): "ثبت نشده" | "غیرفعال" | "فعال";
export declare function downloadAttendance(rows: Attendee[]): void;
