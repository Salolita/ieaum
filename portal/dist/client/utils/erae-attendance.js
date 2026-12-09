import { csvText } from "./csv.js";
const attendanceAccountStatus = (status) => ({
  found: "\u062D\u0633\u0627\u0628 \u062F\u0627\u0631\u062F",
  missing: "\u062D\u0633\u0627\u0628 \u0646\u062F\u0627\u0631\u062F",
  unknown: "\u0634\u0645\u0627\u0631\u0647 \u062B\u0628\u062A \u0646\u0634\u062F\u0647"
})[status];
const fa = new Intl.NumberFormat("fa-IR");
function attendanceDuration(seconds) {
  if (seconds === null) return "\u062B\u0628\u062A \u0646\u0634\u062F\u0647";
  return `${fa.format(Math.floor(seconds / 60))} \u062F\u0642\u06CC\u0642\u0647 \u0648 ${fa.format(seconds % 60)} \u062B\u0627\u0646\u06CC\u0647`;
}
function attendanceStatus(active) {
  return active === null ? "\u062B\u0628\u062A \u0646\u0634\u062F\u0647" : active ? "\u0641\u0639\u0627\u0644" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644";
}
function downloadAttendance(rows) {
  const csv = csvText([
    ["\u0646\u0627\u0645", "\u0645\u062F\u062A \u062D\u0636\u0648\u0631 (\u062B\u0627\u0646\u06CC\u0647)", "\u0648\u0636\u0639\u06CC\u062A"],
    ...rows.map((row) => [row.name, row.seconds ?? "", attendanceStatus(row.active)])
  ]);
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = "erae-tori-attendance.csv";
  anchor.click();
  setTimeout(() => URL.revokeObjectURL(url), 1e3);
}
export {
  attendanceAccountStatus,
  attendanceDuration,
  attendanceStatus,
  downloadAttendance
};
