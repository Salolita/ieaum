import {andazDigits, andazProgress, courses, coursesById, type Course, type PassedCourses} from '../portal/andaz-courses';

export const interdisciplinaryCredits = [1, 2, 3];
export type Plan = Record<string, number>;
export type Plans = {a: Plan; b: Plan};
export type Availability = 'ready' | 'together' | 'blocked' | 'review';
type Reason = {key: string; text: string};
type Assessment = {status: Availability; reasons: Reason[]};

export const availabilityLabels: Record<Availability, string> = {
  ready:'از نظر چارت قابل برنامه‌ریزی',
  together:'با انتخاب هم‌نیاز قابل برنامه‌ریزی',
  blocked:'هنوز شرایطش کامل نیست',
  review:'نیاز به بررسی',
};

// Numeric conditions from the notes on these chart rows. Other notes are shown for review.
const minimumUnits: Readonly<Record<string, number>> = {
  '34':60, '44':80, '48':50, '53':80, '54':100, '60':80, '64':80,
};

function validCredits(course: Course, units: unknown): units is number {
  return typeof units === 'number' && (course.id === '65' ? interdisciplinaryCredits.includes(units) : units === course.credits);
}

export function parsePlan(value: unknown): Plan {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  return Object.fromEntries(Object.entries(value).filter(([id, units]) => {
    const course = coursesById.get(id);
    return course && validCredits(course, units);
  }));
}

export function loadPlans(storage: Pick<Storage, 'getItem'>, accountId: string): Plans {
  try {
    const saved = JSON.parse(storage.getItem(planStorageKey(accountId)) ?? 'null');
    return {a:parsePlan(saved?.a), b:parsePlan(saved?.b)};
  } catch { return {a:{}, b:{}}; }
}

export function planStorageKey(accountId: string) {
  return 'ieaum.andaz.plans.v1:' + accountId;
}

const title = (id: string) => coursesById.get(id)!.title;
const planable = (status: Availability) => status === 'ready' || status === 'together';

function chart(passed: PassedCourses) {
  const slots = new Map<string, Course>();
  const earned: PassedCourses = {};
  for (const course of courses) {
    if (validCredits(course, passed[course.id]) && !slots.has(course.slot)) {
      slots.set(course.slot, course);
      earned[course.id] = passed[course.id];
    }
  }
  const completed = andazProgress(earned).completed;

  function requirements(course: Course) {
    const blockers: Reason[] = [];
    const reviews: Reason[] = [];
    const existing = slots.get(course.slot);
    if (existing) blockers.push({key:'passed', text:existing.id === course.id
      ? 'این درس قبلاً پاس شده است.' : `گزینهٔ «${existing.title}» از همین ردیف قبلاً پاس شده است.`});
    for (const id of course.prerequisites) {
      if (Object.hasOwn(earned,id)) continue;
      const reason = {key:'pre:'+id, text:`ابتدا باید «${title(id)}» را پاس کنید.`};
      // Placement-test exemption can replace the preparatory English prerequisite.
      if (course.id === '2-1' && id === '24-1') reviews.push(reason);
      else blockers.push(reason);
    }
    const minimum = minimumUnits[course.id];
    if (minimum && completed < minimum) blockers.push({key:'units', text:
      `حداقل ${andazDigits(minimum)} واحد گذرانده لازم است. ${andazDigits(completed)} واحد قابل احتساب ثبت شده است.`});
    if (course.note && !minimum && course.id !== '65' &&
        (course.id !== '2-1' || !Object.hasOwn(earned,'24-1'))) {
      reviews.push({key:'note:'+course.id, text:`نیاز به بررسی · ${course.note}`});
    }
    const corequisites = course.corequisites.filter(id => !Object.hasOwn(earned,id));
    return {blockers,reviews,corequisites};
  }

  function availability(course: Course): Assessment {
    const first = requirements(course);
    const blockers = [...first.blockers];
    const reviews = [...first.reviews];
    const sameTerm: Reason[] = [];
    const seen = new Set([course.id]);
    const pending = [...first.corequisites];
    for (const id of pending) {
      if (seen.has(id)) continue;
      seen.add(id);
      const relation = requirements(coursesById.get(id)!);
      sameTerm.push({key:'co:'+id, text:`«${title(id)}» را در همین برنامه انتخاب کنید یا پیش‌تر پاس کرده باشید.`});
      const contextual = (reason: Reason): Reason => ({key:id+':'+reason.key,text:`برای هم‌نیاز «${title(id)}» · ${reason.text}`});
      blockers.push(...relation.blockers.map(contextual));
      reviews.push(...relation.reviews.map(contextual));
      pending.push(...relation.corequisites);
    }
    return {status:blockers.length ? 'blocked' : reviews.length ? 'review' : sameTerm.length ? 'together' : 'ready',
      reasons:[...blockers,...reviews,...sameTerm]};
  }

  return {earned,slots,requirements,availability};
}

export function nextTermCourses(passed: PassedCourses) {
  const current = chart(passed);
  return courses.filter(course => !current.slots.has(course.slot))
    .map(course => ({course,...current.availability(course)}));
}

const dependents = new Map<string, Course[]>();
for (const course of courses) {
  for (const id of course.prerequisites) {
    if (!dependents.has(id)) dependents.set(id,[]);
    dependents.get(id)!.push(course);
  }
}

function prerequisitePaths(courseId: string) {
  const paths = new Map<string, string[]>([[courseId,[courseId]]]);
  // Insertion order makes this a breadth-first traversal. Keep one shortest path per course.
  for (const [id,path] of paths) {
    for (const course of dependents.get(id) ?? []) {
      if (!paths.has(course.id)) paths.set(course.id,[...path,course.id]);
    }
  }
  paths.delete(courseId);
  return paths;
}

export function courseImpact(course: Course, passed: PassedCourses) {
  const before = chart(passed);
  const after = chart({...passed,[course.id]:course.credits});
  return Array.from(prerequisitePaths(course.id), ([id,path]) => {
    const dependent = coursesById.get(id)!;
    const situation = after.availability(dependent);
    return {course:dependent,path:path.map(title),direct:path.length === 2,complete:situation.status === 'ready',
      alreadyReady:before.availability(dependent).status === 'ready',...situation};
  });
}

export function evaluatePlan(raw: Plan, passed: PassedCourses) {
  const selected = parsePlan(raw);
  const current = chart(passed);
  const selectedCourses = courses.filter(course => Object.hasOwn(selected,course.id));
  const counts = new Map<string, number>();
  const creditsBySlot = new Map<string, number>();
  const assessments = selectedCourses.map(course => {
    counts.set(course.slot, (counts.get(course.slot) ?? 0) + 1);
    creditsBySlot.set(course.slot,Math.max(creditsBySlot.get(course.slot) ?? 0,selected[course.id]));
    return {course,credits:selected[course.id], ...current.requirements(course)};
  });
  for (const entry of assessments) {
    if ((counts.get(entry.course.slot) ?? 0) > 1) entry.blockers.push({key:'duplicate-slot',text:'از این ردیف تنها یک گزینه انتخاب کنید.'});
  }

  // Drop invalid selections, then drop anything whose same-term corequisite is no longer valid.
  const eligible = new Set(assessments.filter(item => !item.blockers.length && !item.reviews.length).map(item => item.course.id));
  let changed: boolean;
  do {
    changed = false;
    for (const item of assessments) {
      if (item.corequisites.some(id => !eligible.has(id)) && eligible.delete(item.course.id)) changed = true;
    }
  } while (changed);

  const rows = assessments.map(item => {
    const missing = item.corequisites.filter(id => !eligible.has(id)).map(id => ({
      key:'co:'+id, text:`«${title(id)}» را به‌عنوان هم‌نیاز معتبر به همین برنامه اضافه کنید.`,
    }));
    const reasons = [...item.blockers,...item.reviews,...missing];
    const status: Availability = item.blockers.length ? 'blocked' : item.reviews.length ? 'review'
      : missing.length ? 'blocked' : item.corequisites.length ? 'together' : 'ready';
    return {course:item.course,credits:item.credits,valid:eligible.has(item.course.id),status,reasons};
  });
  const projected = chart({...current.earned,...Object.fromEntries(rows.filter(row => row.valid).map(row => [row.course.id,row.credits]))});
  const opened: {course:Course; status:Availability; reasons:Reason[]}[] = [];
  const remaining: {course:Course; status:Availability; reasons:Reason[]}[] = [];
  const affected = new Set([...eligible].flatMap(id => [...prerequisitePaths(id).keys()]));
  for (const course of courses) {
    if (projected.slots.has(course.slot)) continue;
    const before = current.availability(course);
    const after = projected.availability(course);
    if ((!planable(before.status) && planable(after.status)) || (before.status === 'together' && after.status === 'ready')) {
      opened.push({course,...after});
    } else if (!planable(after.status) && (affected.has(course.id) ||
        before.reasons.some(reason => !after.reasons.some(next => next.key === reason.key)))) {
      remaining.push({course,...after});
    }
  }
  return {
    rows,opened,remaining,
    selectedCredits:[...creditsBySlot.values()].reduce((total,units) => total + units,0),
    validCredits:rows.reduce((total,row) => total + (row.valid ? row.credits : 0),0),
  };
}

export function comparePlans(a: ReturnType<typeof evaluatePlan>, b: ReturnType<typeof evaluatePlan>) {
  const left = new Set(a.opened.map(({course}) => course.id));
  const right = new Set(b.opened.map(({course}) => course.id));
  return {
    shared:a.opened.filter(({course}) => right.has(course.id)).map(({course}) => course),
    onlyA:a.opened.filter(({course}) => !right.has(course.id)).map(({course}) => course),
    onlyB:b.opened.filter(({course}) => !left.has(course.id)).map(({course}) => course),
  };
}
