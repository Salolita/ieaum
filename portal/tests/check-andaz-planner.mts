import assert from 'node:assert/strict';
import {andazProgress,courses,coursesById,type PassedCourses} from '../andaz-courses.ts';
import {comparePlans,courseImpact,evaluatePlan,loadPlans,nextTermCourses,parsePlan,planStorageKey} from '../../andaz/planner.ts';

const availability = (id:string,passed:PassedCourses = {}) => nextTermCourses(passed).find(({course}) => course.id === id)!;

assert.deepEqual(availability('26').reasons.map(reason => reason.key),['pre:16','pre:25']);
assert.equal(availability('18').status,'blocked');
assert.ok(availability('18').reasons.some(reason => reason.key === '17:pre:16'));
assert.equal(availability('18',{'16':3}).status,'together');
assert.equal(availability('18',{'16':3,'17':3}).status,'ready');
assert.equal(availability('23').status,'together');
assert.equal(evaluatePlan({'23':1,'22':3},{}).validCredits,4);
assert.equal(evaluatePlan({'23':1},{'22':3}).validCredits,1);
assert.equal(evaluatePlan({'18':3,'17':3,'16':3},{}).validCredits,3);
assert.equal(evaluatePlan({'18':3,'17':3},{'16':3}).validCredits,6);
assert.equal(evaluatePlan({'26':3,'27':3},{'16':3,'25':3}).validCredits,3);

// Use valid credits from real chart rows to reach the 60-credit requirement.
const byCredits = new Map<number,PassedCourses>([[0,{}]]);
const seenSlots = new Set<string>();
for (const course of courses) {
  if (course.category === 'prep' || course.id === '34' || course.id === '48' || course.category === 'elective'
      || seenSlots.has(course.slot)) continue;
  seenSlots.add(course.slot);
  for (const [credits,passed] of [...byCredits]) {
    if (!byCredits.has(credits+course.credits)) byCredits.set(credits+course.credits,{...passed,[course.id]:course.credits});
  }
}
const fortyNine=byCredits.get(49)!;
const fiftyNine=byCredits.get(59)!;
const sixty=byCredits.get(60)!;
assert.equal(andazProgress(fortyNine).completed,49);
assert.equal(andazProgress(fiftyNine).completed,59);
assert.equal(andazProgress(sixty).completed,60);
assert.equal(availability('34',fiftyNine).status,'blocked');
assert.equal(availability('34',{...fiftyNine,'24-2':2}).status,'blocked');
assert.equal(availability('34',sixty).status,'ready');
assert.ok(availability('48',fortyNine).reasons.some(reason => reason.key === 'units'));
assert.deepEqual(availability('48',sixty).reasons.map(reason => reason.key),['pre:34']);
assert.equal(availability('47').status,'review');
assert.match(availability('47').reasons[0].text,/ترم ۵/);
assert.equal(availability('2-1').status,'review');
assert.equal(availability('2-1',{'24-1':2}).status,'ready');
assert.equal(evaluatePlan({'47':2},{}).validCredits,0);

const conflict=evaluatePlan({'9a':2,'9b':2},{'8':2});
assert.equal(conflict.selectedCredits,2);
assert.equal(conflict.validCredits,0);
assert.ok(conflict.rows.every(row => row.reasons.some(reason => reason.key === 'duplicate-slot')));
assert.equal(evaluatePlan({'9b':2},{'9a':2}).validCredits,0);
assert.ok(!nextTermCourses({'9b':2}).some(row=>row.course.slot==='9'));
assert.equal(evaluatePlan({'65':3},{}).validCredits,3);
assert.deepEqual(parsePlan({'65':4,'16':3,'99':1}),{'16':3});

const actual=Object.freeze({'16':3,'25':3});
const impact=courseImpact(coursesById.get('26')!,actual);
for (const id of ['27','36','49']) {
  assert.ok(impact.some(row=>row.course.id===id && row.direct && row.complete),id);
}
const production=impact.find(row=>row.course.id==='50')!;
assert.equal(production.complete,false);
assert.equal(production.direct,false);
assert.deepEqual(production.path,['تحقیق در عملیات ۱','مبانی مدیریت انبار و موجودی','برنامه‌ریزی سیستم‌های تولید']);
assert.ok(production.reasons.some(reason=>reason.key==='pre:49'));
const partial=courseImpact(coursesById.get('20')!,{}).find(row=>row.course.id==='21')!;
assert.equal(partial.complete,false);
assert.ok(partial.reasons.some(reason=>reason.key==='pre:16'));
for (const course of courses) {
  const ids=courseImpact(course,{}).map(row=>row.course.id);
  assert.equal(ids.length,new Set(ids).size);
}

const a=evaluatePlan({'26':3,'20':3,'27':3},actual);
const b=evaluatePlan({'20':3},actual);
assert.equal(a.selectedCredits,9);
assert.equal(a.validCredits,6);
const result=comparePlans(a,b);
assert.ok(result.shared.some(course=>course.id==='21'));
for (const id of ['27','36','49']) assert.ok(result.onlyA.some(course=>course.id===id));
assert.ok(a.remaining.some(row=>row.course.id==='50' && row.reasons.some(reason=>reason.key==='pre:49')));
assert.ok(!a.opened.some(row=>row.course.id==='50'));
assert.equal(evaluatePlan({'26':3,'20':3,'27':3},{...actual,'26':3}).validCredits,6);
assert.deepEqual(actual,{'16':3,'25':3});

const storage=new Map([
  [planStorageKey('student-a'),JSON.stringify({a:{'26':3},b:{'65':2}})],
  [planStorageKey('student-b'),JSON.stringify({a:{'22':3},b:{}})],
  [planStorageKey('broken'),'{invalid'],
]);
const browserStorage={getItem:(key:string)=>storage.get(key)??null};
assert.deepEqual(loadPlans(browserStorage,'student-a'),{a:{'26':3},b:{'65':2}});
assert.deepEqual(loadPlans(browserStorage,'student-b'),{a:{'22':3},b:{}});
assert.deepEqual(loadPlans(browserStorage,'broken'),{a:{},b:{}});
console.log('Andaz planner: real prerequisite and corequisite paths, thresholds, chart review, duplicate slots, variable credits, projections and isolated storage verified.');
