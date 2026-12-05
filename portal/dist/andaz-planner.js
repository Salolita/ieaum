import { andazDigits, andazProgress, courses, coursesById } from "./andaz-courses.js";
const interdisciplinaryCredits = [1, 2, 3];
const availabilityLabels = {
  ready: "\u0627\u0632 \u0646\u0638\u0631 \u0686\u0627\u0631\u062A \u0642\u0627\u0628\u0644 \u0628\u0631\u0646\u0627\u0645\u0647\u200C\u0631\u06CC\u0632\u06CC",
  together: "\u0628\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u0647\u0645\u200C\u0646\u06CC\u0627\u0632 \u0642\u0627\u0628\u0644 \u0628\u0631\u0646\u0627\u0645\u0647\u200C\u0631\u06CC\u0632\u06CC",
  blocked: "\u0647\u0646\u0648\u0632 \u0634\u0631\u0627\u06CC\u0637\u0634 \u06A9\u0627\u0645\u0644 \u0646\u06CC\u0633\u062A",
  review: "\u0646\u06CC\u0627\u0632 \u0628\u0647 \u0628\u0631\u0631\u0633\u06CC"
};
const minimumUnits = {
  "34": 60,
  "44": 80,
  "48": 50,
  "53": 80,
  "54": 100,
  "60": 80,
  "64": 80
};
function validCredits(course, units) {
  return typeof units === "number" && (course.id === "65" ? interdisciplinaryCredits.includes(units) : units === course.credits);
}
function parsePlan(value) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([id, units]) => {
    const course = coursesById.get(id);
    return course && validCredits(course, units);
  }));
}
function loadPlans(storage, accountId) {
  try {
    const saved = JSON.parse(storage.getItem(planStorageKey(accountId)) ?? "null");
    return { a: parsePlan(saved?.a), b: parsePlan(saved?.b) };
  } catch {
    return { a: {}, b: {} };
  }
}
function planStorageKey(accountId) {
  return "ieaum.andaz.plans.v1:" + accountId;
}
const title = (id) => coursesById.get(id).title;
const planable = (status) => status === "ready" || status === "together";
function chart(passed) {
  const slots = /* @__PURE__ */ new Map();
  const earned = {};
  for (const course of courses) {
    if (validCredits(course, passed[course.id]) && !slots.has(course.slot)) {
      slots.set(course.slot, course);
      earned[course.id] = passed[course.id];
    }
  }
  const completed = andazProgress(earned).completed;
  function requirements(course) {
    const blockers = [];
    const reviews = [];
    const existing = slots.get(course.slot);
    if (existing) blockers.push({ key: "passed", text: existing.id === course.id ? "\u0627\u06CC\u0646 \u062F\u0631\u0633 \u0642\u0628\u0644\u0627\u064B \u067E\u0627\u0633 \u0634\u062F\u0647 \u0627\u0633\u062A." : `\u06AF\u0632\u06CC\u0646\u0647\u0654 \xAB${existing.title}\xBB \u0627\u0632 \u0647\u0645\u06CC\u0646 \u0631\u062F\u06CC\u0641 \u0642\u0628\u0644\u0627\u064B \u067E\u0627\u0633 \u0634\u062F\u0647 \u0627\u0633\u062A.` });
    for (const id of course.prerequisites) {
      if (Object.hasOwn(earned, id)) continue;
      const reason = { key: "pre:" + id, text: `\u0627\u0628\u062A\u062F\u0627 \u0628\u0627\u06CC\u062F \xAB${title(id)}\xBB \u0631\u0627 \u067E\u0627\u0633 \u06A9\u0646\u06CC\u062F.` };
      if (course.id === "2-1" && id === "24-1") reviews.push(reason);
      else blockers.push(reason);
    }
    const minimum = minimumUnits[course.id];
    if (minimum && completed < minimum) blockers.push({ key: "units", text: `\u062D\u062F\u0627\u0642\u0644 ${andazDigits(minimum)} \u0648\u0627\u062D\u062F \u06AF\u0630\u0631\u0627\u0646\u062F\u0647 \u0644\u0627\u0632\u0645 \u0627\u0633\u062A. ${andazDigits(completed)} \u0648\u0627\u062D\u062F \u0642\u0627\u0628\u0644 \u0627\u062D\u062A\u0633\u0627\u0628 \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.` });
    if (course.note && !minimum && course.id !== "65" && (course.id !== "2-1" || !Object.hasOwn(earned, "24-1"))) {
      reviews.push({ key: "note:" + course.id, text: `\u0646\u06CC\u0627\u0632 \u0628\u0647 \u0628\u0631\u0631\u0633\u06CC \xB7 ${course.note}` });
    }
    const corequisites = course.corequisites.filter((id) => !Object.hasOwn(earned, id));
    return { blockers, reviews, corequisites };
  }
  function availability(course) {
    const first = requirements(course);
    const blockers = [...first.blockers];
    const reviews = [...first.reviews];
    const sameTerm = [];
    const seen = /* @__PURE__ */ new Set([course.id]);
    const pending = [...first.corequisites];
    for (const id of pending) {
      if (seen.has(id)) continue;
      seen.add(id);
      const relation = requirements(coursesById.get(id));
      sameTerm.push({ key: "co:" + id, text: `\xAB${title(id)}\xBB \u0631\u0627 \u062F\u0631 \u0647\u0645\u06CC\u0646 \u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F \u06CC\u0627 \u067E\u06CC\u0634\u200C\u062A\u0631 \u067E\u0627\u0633 \u06A9\u0631\u062F\u0647 \u0628\u0627\u0634\u06CC\u062F.` });
      const contextual = (reason) => ({ key: id + ":" + reason.key, text: `\u0628\u0631\u0627\u06CC \u0647\u0645\u200C\u0646\u06CC\u0627\u0632 \xAB${title(id)}\xBB \xB7 ${reason.text}` });
      blockers.push(...relation.blockers.map(contextual));
      reviews.push(...relation.reviews.map(contextual));
      pending.push(...relation.corequisites);
    }
    return {
      status: blockers.length ? "blocked" : reviews.length ? "review" : sameTerm.length ? "together" : "ready",
      reasons: [...blockers, ...reviews, ...sameTerm]
    };
  }
  return { earned, slots, requirements, availability };
}
function nextTermCourses(passed) {
  const current = chart(passed);
  return courses.filter((course) => !current.slots.has(course.slot)).map((course) => ({ course, ...current.availability(course) }));
}
const dependents = /* @__PURE__ */ new Map();
for (const course of courses) {
  for (const id of course.prerequisites) {
    if (!dependents.has(id)) dependents.set(id, []);
    dependents.get(id).push(course);
  }
}
function prerequisitePaths(courseId) {
  const paths = /* @__PURE__ */ new Map([[courseId, [courseId]]]);
  for (const [id, path] of paths) {
    for (const course of dependents.get(id) ?? []) {
      if (!paths.has(course.id)) paths.set(course.id, [...path, course.id]);
    }
  }
  paths.delete(courseId);
  return paths;
}
function courseImpact(course, passed) {
  const before = chart(passed);
  const after = chart({ ...passed, [course.id]: course.credits });
  return Array.from(prerequisitePaths(course.id), ([id, path]) => {
    const dependent = coursesById.get(id);
    const situation = after.availability(dependent);
    return {
      course: dependent,
      path: path.map(title),
      direct: path.length === 2,
      complete: situation.status === "ready",
      alreadyReady: before.availability(dependent).status === "ready",
      ...situation
    };
  });
}
function evaluatePlan(raw, passed) {
  const selected = parsePlan(raw);
  const current = chart(passed);
  const selectedCourses = courses.filter((course) => Object.hasOwn(selected, course.id));
  const counts = /* @__PURE__ */ new Map();
  const creditsBySlot = /* @__PURE__ */ new Map();
  const assessments = selectedCourses.map((course) => {
    counts.set(course.slot, (counts.get(course.slot) ?? 0) + 1);
    creditsBySlot.set(course.slot, Math.max(creditsBySlot.get(course.slot) ?? 0, selected[course.id]));
    return { course, credits: selected[course.id], ...current.requirements(course) };
  });
  for (const entry of assessments) {
    if ((counts.get(entry.course.slot) ?? 0) > 1) entry.blockers.push({ key: "duplicate-slot", text: "\u0627\u0632 \u0627\u06CC\u0646 \u0631\u062F\u06CC\u0641 \u062A\u0646\u0647\u0627 \u06CC\u06A9 \u06AF\u0632\u06CC\u0646\u0647 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F." });
  }
  const eligible = new Set(assessments.filter((item) => !item.blockers.length && !item.reviews.length).map((item) => item.course.id));
  let changed;
  do {
    changed = false;
    for (const item of assessments) {
      if (item.corequisites.some((id) => !eligible.has(id)) && eligible.delete(item.course.id)) changed = true;
    }
  } while (changed);
  const rows = assessments.map((item) => {
    const missing = item.corequisites.filter((id) => !eligible.has(id)).map((id) => ({
      key: "co:" + id,
      text: `\xAB${title(id)}\xBB \u0631\u0627 \u0628\u0647\u200C\u0639\u0646\u0648\u0627\u0646 \u0647\u0645\u200C\u0646\u06CC\u0627\u0632 \u0645\u0639\u062A\u0628\u0631 \u0628\u0647 \u0647\u0645\u06CC\u0646 \u0628\u0631\u0646\u0627\u0645\u0647 \u0627\u0636\u0627\u0641\u0647 \u06A9\u0646\u06CC\u062F.`
    }));
    const reasons = [...item.blockers, ...item.reviews, ...missing];
    const status = item.blockers.length ? "blocked" : item.reviews.length ? "review" : missing.length ? "blocked" : item.corequisites.length ? "together" : "ready";
    return { course: item.course, credits: item.credits, valid: eligible.has(item.course.id), status, reasons };
  });
  const projected = chart({ ...current.earned, ...Object.fromEntries(rows.filter((row) => row.valid).map((row) => [row.course.id, row.credits])) });
  const opened = [];
  const remaining = [];
  const affected = new Set([...eligible].flatMap((id) => [...prerequisitePaths(id).keys()]));
  for (const course of courses) {
    if (projected.slots.has(course.slot)) continue;
    const before = current.availability(course);
    const after = projected.availability(course);
    if (!planable(before.status) && planable(after.status) || before.status === "together" && after.status === "ready") {
      opened.push({ course, ...after });
    } else if (!planable(after.status) && (affected.has(course.id) || before.reasons.some((reason) => !after.reasons.some((next) => next.key === reason.key)))) {
      remaining.push({ course, ...after });
    }
  }
  return {
    rows,
    opened,
    remaining,
    selectedCredits: [...creditsBySlot.values()].reduce((total, units) => total + units, 0),
    validCredits: rows.reduce((total, row) => total + (row.valid ? row.credits : 0), 0)
  };
}
function comparePlans(a, b) {
  const left = new Set(a.opened.map(({ course }) => course.id));
  const right = new Set(b.opened.map(({ course }) => course.id));
  return {
    shared: a.opened.filter(({ course }) => right.has(course.id)).map(({ course }) => course),
    onlyA: a.opened.filter(({ course }) => !right.has(course.id)).map(({ course }) => course),
    onlyB: b.opened.filter(({ course }) => !left.has(course.id)).map(({ course }) => course)
  };
}
export {
  availabilityLabels,
  comparePlans,
  courseImpact,
  evaluatePlan,
  interdisciplinaryCredits,
  loadPlans,
  nextTermCourses,
  parsePlan,
  planStorageKey
};
