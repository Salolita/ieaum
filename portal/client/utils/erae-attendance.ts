import { csvText } from './csv.js';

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

export const attendanceAccountStatus = (status: ManagedAttendee['accountStatus']) => ({
  found: 'حساب دارد', missing: 'حساب ندارد', unknown: 'شماره ثبت نشده',
})[status];

const fa = new Intl.NumberFormat('fa-IR');

export function attendanceDuration(seconds: number | null) {
  if (seconds === null) return 'ثبت نشده';
  return `${fa.format(Math.floor(seconds / 60))} دقیقه و ${fa.format(seconds % 60)} ثانیه`;
}

export function attendanceStatus(active: boolean | null) {
  return active === null ? 'ثبت نشده' : active ? 'فعال' : 'غیرفعال';
}

export function downloadAttendance(rows: Attendee[]) {
  const csv = csvText([['نام', 'مدت حضور (ثانیه)', 'وضعیت'],
    ...rows.map(row => [row.name, row.seconds ?? '', attendanceStatus(row.active)])]);
  const url = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = 'erae-tori-attendance.csv';
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
