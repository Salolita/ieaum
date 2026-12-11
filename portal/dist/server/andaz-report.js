import { andazCategories, courses } from "../andaz-courses.js";
import { nextTermCourses, parsePlan } from "../andaz-planner.js";
import { csvText } from "../client/utils/csv.js";
import { PortalError, query, reply, studentNumber, uuidPattern } from "./portal-store.js";
const batchSize = 100;
const pageSize = 25;
const normalize = (text) => studentNumber(text.normalize("NFKC")).toLowerCase().replace(/ي|ى/g, "\u06CC").replace(/ك/g, "\u06A9").replace(/\p{M}/gu, "").replace(/[\s\u200c\u200d]+/g, " ").trim();
const categoryTitles = new Map(andazCategories.map(({ id, title }) => [id, title]));
async function* students({ term, cursor, includeNumbers }) {
  let after = cursor;
  for (; ; ) {
    const batch = await query("portal_profiles", {
      role: "eq.student",
      active: "eq.true",
      review_status: "eq.approved",
      select: "id,first_name,last_name,username," + (includeNumbers ? "student_number," : "") + "passed:portal_andaz_passed_courses(course_id,credits)",
      order: "id.asc",
      limit: String(batchSize),
      ...after ? { id: "gt." + after } : {},
      ...term ? {} : { passed: "not.is.null" }
    });
    for (const student of batch) {
      const name = student.first_name + " " + student.last_name;
      if (term && ![name, student.username, includeNumbers ? student.student_number ?? "" : ""].some((value) => normalize(value).includes(term))) continue;
      const passed = parsePlan(Object.fromEntries(student.passed.map((row) => [row.course_id, row.credits])));
      if (term || Object.keys(passed).length) yield { ...student, name, passed };
    }
    if (batch.length < batchSize) return;
    after = batch[batch.length - 1].id;
  }
}
const transcript = (passed) => courses.filter((course) => Object.hasOwn(passed, course.id)).map(({ id, title }) => ({ title, credits: passed[id] }));
async function andazReport(body, allowEligiblePreview = false, includeNumbers = true) {
  const search = typeof body.search === "string" ? body.search : "";
  const term = normalize(search);
  const cursor = typeof body.cursor === "string" ? body.cursor : "";
  if (search.length > 100 || search.trim() && !term || cursor && !uuidPattern.test(cursor)) {
    throw new PortalError(422, "\u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647\u0654 \u0635\u0641\u062D\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  if (body.format === "preview") {
    const rows = [];
    let last = "";
    for await (const student of students({ term, cursor, includeNumbers })) {
      if (rows.length === pageSize) return reply({ rows, next: last });
      rows.push({ name: student.name, username: student.username, studentNumber: includeNumbers ? student.student_number : null, courses: transcript(student.passed) });
      last = student.id;
    }
    return reply({ rows, next: "" });
  }
  const previewEligible = allowEligiblePreview && body.format === "eligible-preview";
  if (body.format !== "passed" && body.format !== "eligible" && !previewEligible) throw new PortalError(422, "\u0646\u0648\u0639 \u06AF\u0632\u0627\u0631\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const eligible = body.format === "eligible" || previewEligible;
  const records = [];
  for await (const student of students({ term, cursor: "", includeNumbers })) {
    if (Object.keys(student.passed).length) records.push(student);
  }
  const output = eligible ? eligibleRows(records) : [
    ["\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC", "\u062A\u0639\u062F\u0627\u062F \u062F\u0631\u0633\u200C\u0647\u0627\u06CC \u06AF\u0630\u0631\u0627\u0646\u062F\u0647", "\u062F\u0631\u0648\u0633 \u06AF\u0630\u0631\u0627\u0646\u062F\u0647", "\u062C\u0645\u0639 \u0648\u0627\u062D\u062F\u0647\u0627\u06CC \u062B\u0628\u062A\u200C\u0634\u062F\u0647"],
    ...records.sort((a, b) => a.name.localeCompare(b.name, "fa") || a.username.localeCompare(b.username)).map((student) => {
      const items = transcript(student.passed);
      return [student.name, items.length, items.map((item) => item.title).join("\u060C "), items.reduce((sum, item) => sum + item.credits, 0)];
    })
  ];
  if (previewEligible) return reply({ columns: output[0], rows: output.slice(1), cohort: records.length });
  return new Response(csvText(output), { headers: {
    "Content-Type": "text/csv; charset=utf-8",
    "Content-Disposition": 'attachment; filename="andaz-' + body.format + '.csv"',
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "X-Content-Type-Options": "nosniff"
  } });
}
function eligibleRows(records) {
  const counts = new Map(courses.map((course) => [course.id, { course, ready: 0, together: 0 }]));
  for (const { passed } of records) {
    for (const { course, status } of nextTermCourses(passed)) {
      if (status === "ready" || status === "together") counts.get(course.id)[status]++;
    }
  }
  const ranked = [...counts.values()].map((item) => ({ ...item, total: item.ready + item.together })).filter((item) => item.total > 0).sort((a, b) => b.total - a.total || b.ready - a.ready || a.course.title.localeCompare(b.course.title, "fa"));
  return [
    ["\u0646\u0627\u0645 \u062F\u0631\u0633", "\u062F\u0633\u062A\u0647", "\u062A\u0639\u062F\u0627\u062F \u0648\u0627\u062C\u062F \u0634\u0631\u0627\u06CC\u0637", "\u0628\u062F\u0648\u0646 \u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0645\u200C\u0646\u06CC\u0627\u0632", "\u0628\u0647 \u0634\u0631\u0637 \u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0645\u200C\u0646\u06CC\u0627\u0632", "\u062A\u0639\u062F\u0627\u062F \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u0627\u0646 \u0628\u0631\u0631\u0633\u06CC\u200C\u0634\u062F\u0647"],
    ...ranked.map(({ course, total, ready, together }) => [course.title, categoryTitles.get(course.category), total, ready, together, records.length])
  ];
}
export {
  andazReport
};
