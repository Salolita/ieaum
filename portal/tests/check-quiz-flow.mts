import assert from 'node:assert/strict';
import { controlCenterQuizAction, delegatedQuizDraftAction, quizAction, quizManager } from '../server/portal-quizzes.ts';
import { endOfQuizDate } from '../client/utils/quiz-time.ts';
Object.assign(process.env,{SUPABASE_URL:'https://example.test',SUPABASE_SECRET_KEY:'fixture',TELEGRAM_BOT_TOKEN:'fixture',PORTAL_ORIGIN:'https://numeralab.ieaum.ir'});
const id='00000000-0000-4000-8000-000000000001';
const memberId='00000000-0000-4000-8000-000000000003';
const groupId='00000000-0000-4000-8000-000000000004';
const people=[{id:memberId,username:'sample',first_name:'Sample',last_name:'Student',telegram_id:'123',student_number:'404111222'},
 {id:'00000000-0000-4000-8000-000000000005',username:'unlinked',first_name:'Other',last_name:'Student',telegram_id:null}];
const teacher={id,username:'teacher',role:'teacher',first_name:'نام',last_name:'استاد',active:true,course_name:'آمار'};
const student={...teacher,id:memberId,role:'student',username:'sample'};
const manager={...student,id:'00000000-0000-4000-8000-000000000002',username:'saleh_2007k',telegram_id:'1484056418'};
let writeOwner, quizFilter, studentFilter;
let quiz={id,title:'آزمون یک',audience:['sample','unlinked'],content:[{prompt:'question',options:['1','2','3','4'],correct:1}],published:false,course_name:'آمار',deadline_at:'2099-11-15T20:30:00.000Z',duration_minutes:30,quiz_version:id};
let messages=[], started=false, group, submission;
let telegramFailures: Array<Error|Response> = [];
globalThis.fetch=async (url,options)=>{
 const path=new URL(url), body=JSON.parse(options.body??'null');
 if(path.pathname.endsWith('portal_rate_limit')) return Response.json(true);
 if(path.pathname.endsWith('portal_profiles')) {
   studentFilter=path.searchParams.get('and');
   assert.equal(path.searchParams.get('role'),'eq.student');
   if(path.searchParams.has('active')) assert.equal(path.searchParams.get('active'),'eq.true');
   const columns=path.searchParams.get('select').split(',');
   const ids=path.searchParams.get('id');
   const names=path.searchParams.get('username');
   return Response.json(people.filter(person=>(!ids||ids.includes(person.id))&&(!names||names.includes('"' + person.username + '"')))
     .map(person=>Object.fromEntries(columns.map(key=>[key,person[key]]))));
 }
 if(path.pathname.endsWith('portal_quiz_student_groups')) {
   const owner=path.searchParams.get('owner_id');
   if(options.method==='POST') group={id:groupId,...body};
   else if(!group||owner!=='eq.'+group.owner_id) return Response.json([]);
   else if(options.method==='PATCH') group={...group,...body};
   const fields=path.searchParams.get('select').split(',');
   return Response.json([Object.fromEntries(fields.map(key=>[key,group[key]]))]);
 }
 if(path.pathname.endsWith('portal_quizzes')) {
   quizFilter=path.searchParams;
   if(options.method==='POST'){writeOwner=body.owner_id;return Response.json([]);}
   if(options.method==='PATCH'){
     if('invitation_delivery' in body || 'result_delivery' in body){Object.assign(quiz,body);return Response.json([quiz]);}
     if(body.deadline_at){quiz.deadline_at=body.deadline_at;return Response.json([quiz]);}
     if(quiz.published) return Response.json([]);
     quiz.published=true;
   }
   return Response.json([quiz]);
 }
 if(path.pathname.endsWith('portal_start_quiz')) {started=true;return Response.json('2099-11-15T20:29:00.000Z');}
 if(path.pathname.endsWith('portal_quiz_starts')) return Response.json([]);
 if(path.pathname.endsWith('portal_save_quiz_grades')) {
   if(quiz.results_confirmed_at || !submission) return Response.json(false);
   Object.assign(submission,{score:body.p_score,written_scores:body.p_grades});
   return Response.json(true);
 }
 if(path.pathname.endsWith('portal_confirm_quiz_results')) {
   if(!quiz.deadline_at || Date.parse(quiz.deadline_at)>Date.now()) return Response.json('open');
   if(quiz.results_confirmed_at) return Response.json('confirmed');
   if(submission && !submission.written_scores) return Response.json('pending');
   quiz.results_confirmed_at = new Date().toISOString();
   return Response.json('new');
 }
 if(path.pathname.endsWith('portal_submissions')) {
   if (!submission) return Response.json([]);
   if (options.method === 'PATCH') Object.assign(submission, body);
   const results = path.searchParams.get('select').includes('portal_profiles');
   return Response.json([{ ...submission, ...(results ? { portal_profiles: { first_name: 'Sample', last_name: 'Student',
     ...(path.searchParams.get('select').includes('student_number') ? { student_number:'404111222' } : {}) } } : {}) }]);
 }
 if(path.pathname.endsWith('portal_submit_quiz_checked')) {
   if (!started || body.p_version !== quiz.quiz_version) return Response.json(null);
   submission ??= { quiz_id: id, student_id:memberId, score:body.p_score, answers:body.p_answers, submitted_at:'2026-12-09T12:00:00Z' };
   return Response.json(submission.score);
 }
 if(path.pathname.endsWith('sendMessage')) {
   messages.push(body);
   const failure = telegramFailures.shift();
   if (failure instanceof Error) throw failure;
   return failure ?? Response.json({ok:true});
 }
 throw Error(path.href);
};
assert.equal(endOfQuizDate('2026-11-14'),'2026-11-14T20:30:00.000Z');
assert.equal(endOfQuizDate('2026-02-31'),null);
const listing=await quizAction('quiz:students',{search:'Sample'},teacher);
assert.equal('telegram_id' in listing.students[0],false);
await quizAction('quiz:students',{search:'۰۴۰۱'},teacher);
assert.match(studentFilter,/student_number\.ilike\.\*0401\*/);
await quizAction('quiz:students',{search:'صالح عزیزی'},teacher);
assert.match(studentFilter,/first_name\.ilike\.\*صالح\*.*last_name\.ilike\.\*عزیزی\*/);
await assert.rejects(quizAction('quiz:students',{},student),{status:422});
const publication=await quizAction('quiz:publish',{id},teacher);
assert.deepEqual(publication.delivery,{sent:1,unlinked:1,failed:0,inactive:0,failures:[{username:'unlinked',reason:'حساب به ربات وصل نیست.'}]});
assert.deepEqual(quiz.invitation_delivery,publication.delivery);
assert.match(messages[0].text,/آزمون «آزمون یک»، توسط استاد نام استاد برای شما در سایت تعریف شد\./);
assert.match(messages[0].text,/تعریف شد\.\nمهلت پاسخ‌گویی به آزمون/);
assert.match(messages[0].text,/درس «آمار»/);
assert.match(messages[0].text,/تعداد سؤال‌ها: ۱/);
assert.equal(messages[0].chat_id,'123');
assert.deepEqual(messages[0].reply_markup.inline_keyboard[0][0],
 {text:'ورود به آزمون',url:`https://ieaum.ir/panel/?quiz=${id}#quiz-${id}`});
await quizAction('quiz:publish',{id},teacher);
assert.equal(messages.length,1);
const before=await quizAction('quiz:list',{},student);
assert.equal(before.quizzes[0].content.length,0);
assert.equal('audience' in before.quizzes[0],false);
await assert.rejects(quizAction('quiz:submit',{id,answers:[1]},student),{status:409});
const start=await quizAction('quiz:start',{id},student);
assert.equal('correct' in start.content[0],false);
await assert.rejects(quizAction('quiz:submit',{id,answers:[1],version:groupId},student),{status:409});
assert.equal((await quizAction('quiz:submit',{id,answers:[1]},student)).score,1);
await assert.rejects(quizAction('quiz:list',{management:true},teacher),{status:403});
await assert.rejects(quizAction('quiz:list',{management:true},student),{status:403});
assert.equal((await quizAction('quiz:list',{management:true,offset:50},manager)).quizzes.length,1);
assert.equal(quizFilter.get('owner_id'),null);
assert.equal(quizFilter.get('offset'),'50');
assert.ok(quizFilter.get('select').endsWith(',portal_profiles!portal_quizzes_owner_id_fkey(first_name,last_name)'));
process.env.TELEGRAM_ADMIN_IDS = '777,8592192595';
const admin = {...teacher,telegram_id:'777'};
assert.equal(quizManager(admin),true);
assert.equal((await quizAction('quiz:list',{management:true},admin)).quizzes.length,1);
await assert.rejects(quizAction('quiz:list',{management:true},{...teacher,telegram_id:'8592192595'}),{status:403});
await quizAction('quiz:list',{},teacher);
assert.equal(quizFilter.get('owner_id'),'eq.'+id);
assert.ok(!quizFilter.get('select').includes('portal_profiles'));
const otherTeacher={...teacher,id:manager.id};
await assert.rejects(quizAction('quiz:groups',{},student),{status:403});
assert.deepEqual((await quizAction('quiz:group-save',{name:'گروه آمار',audience:'sample'},teacher)).group,{id:groupId,name:'گروه آمار'});
assert.deepEqual(group.student_ids,[memberId]);
assert.equal((await quizAction('quiz:groups',{},teacher)).groups.length,1);
assert.equal((await quizAction('quiz:groups',{},otherTeacher)).groups.length,0);
await assert.rejects(quizAction('quiz:group-members',{id:groupId},otherTeacher),{status:404});
await assert.rejects(quizAction('quiz:group-save',{id:groupId,name:'تغییر نام',audience:'sample'},otherTeacher),{status:404});
await quizAction('quiz:group-save',{id:groupId,name:'گروه جدید',audience:'unlinked'},teacher);
assert.equal((await quizAction('quiz:group-members',{id:groupId},teacher)).group.students[0].username,'unlinked');
await quizAction('quiz:create',{management:true,title:'نمونهٔ مدیر',courseName:'آمار',audience:'sample',questions:quiz.content},manager);
assert.equal(writeOwner,manager.id);
await quizAction('quiz:close',{management:true,id},manager);
assert.ok(Date.parse(quiz.deadline_at)<=Date.now());
quiz = { ...quiz, published:false, deadline_at:null, duration_minutes:null, content:[
  {prompt:'سؤال تستی',options:['الف','ب','پ','ت'],correct:1,points:6.25},
  {prompt:'سؤال تشریحی',options:[],type:'written',points:13.75,modelAnswer:'پاسخ خصوصی'},
] };
submission=undefined;
assert.equal((await quizAction('quiz:publish',{id,notifyTelegram:false},teacher)).notificationsSkipped,true);
assert.equal(messages.length,1);
const mixedQuiz = (await quizAction('quiz:list',{},student)).quizzes[0];
assert.equal(mixedQuiz.content[1].type,'written');
assert.equal(Object.hasOwn(mixedQuiz.content[1],'modelAnswer'),false);
assert.equal(Object.hasOwn(mixedQuiz.content[0],'correct'),false);
assert.equal(mixedQuiz.maxScore,20);
assert.deepEqual(await quizAction('quiz:submit',{id,answers:[1,'پاسخ دانشجو']},student),{
  score:6.25,pending:true,maxScore:20,choiceMax:6.25,
});
assert.equal((await quizAction('quiz:list',{},student)).results[0].pending,true);
assert.equal((await quizAction('quiz:grading',{id},teacher)).results[0].portal_profiles.student_number,'404111222');
const outcome = await quizAction('quiz:results',{id},teacher);
assert.equal(outcome.results[1].submitted_at,null);
assert.equal('written' in outcome.results[0],false);
assert.equal('student_number' in outcome.results[0].portal_profiles,false);
assert.equal(Object.hasOwn((await controlCenterQuizAction('quiz:results',{id},student)).results[0].portal_profiles,'student_number'),false);
await delegatedQuizDraftAction('quiz:students',{search:'404'},student);
assert.doesNotMatch(studentFilter ?? '',/student_number/);
await assert.rejects(quizAction('quiz:grade',{id,studentId:memberId,grades:[13.76]},teacher),{status:422});
assert.equal((await quizAction('quiz:grade',{id,studentId:memberId,grades:[12.5]},teacher)).score,18.75);
assert.equal((await quizAction('quiz:list',{},student)).results[0].score,18.75);
assert.equal((await quizAction('quiz:grading',{id},teacher)).results[0].written[0].grade,12.5);
assert.equal((await quizAction('quiz:submit',{id,answers:[0,'پاسخ دوم']},student)).score,18.75);
await assert.rejects(quizAction('quiz:report',{id},student),{status:409});
await assert.rejects(quizAction('quiz:finalize',{id},teacher),{status:409});
await quizAction('quiz:close',{id},teacher);
const report = await quizAction('quiz:report',{id},student);
assert.equal(report.questions[0].correct,true);
assert.equal(report.questions[0].correctAnswer,'ب');
assert.equal(report.questions[1].points,12.5);
const csv = await quizAction('quiz:csv',{id},teacher);
assert.match(csv.csv,/404111222.*18\.75.*6\.25.*12\.5/);
await assert.rejects(controlCenterQuizAction('quiz:csv',{id},student),{status:403});
assert.equal((await quizAction('quiz:finalize',{id},teacher)).delivery.sent,1);
assert.equal((await quizAction('quiz:finalize',{id},teacher)).alreadyConfirmed,true);
assert.equal(messages.length,2);
assert.match(messages.at(-1).text,/نمرهٔ نهایی آزمون/);
await assert.rejects(quizAction('quiz:grade',{id,studentId:memberId,grades:[11]},teacher),{status:409});
assert.equal(messages.at(-1).protect_content,true);
assert.equal(messages.at(-1).reply_markup.inline_keyboard[0][0].url,'https://ieaum.ir/panel/?report=1&quiz=' + id);

quiz.results_confirmed_at = undefined;
telegramFailures = [Response.json({ok:false,error_code:429,parameters:{retry_after:1}},{status:429})];
const beforeRetry = messages.length;
assert.equal((await quizAction('quiz:finalize',{id},teacher)).delivery.sent,1);
assert.equal(messages.length,beforeRetry+2);
assert.deepEqual(messages.slice(-2)[0],messages.at(-1));

quiz.results_confirmed_at = undefined;
telegramFailures = [new DOMException('Simulated timeout','TimeoutError')];
const beforeTimeout = messages.length;
const timeout = (await quizAction('quiz:finalize',{id},teacher)).delivery;
assert.equal(timeout.failed,1);
assert.match(timeout.failures[0].reason,/تأیید ارسال را برنگرداند/);
assert.equal((await quizAction('quiz:finalize',{id},teacher)).alreadyConfirmed,true);
assert.equal(messages.length,beforeTimeout+1);

quiz.deadline_at = '2026-01-01T00:00:00Z';
await assert.rejects(quizAction('quiz:report',{id},student),{status:410});
console.log('Quiz delivery links, grading, teacher-private student groups, and owner creation and moderation verified.');
