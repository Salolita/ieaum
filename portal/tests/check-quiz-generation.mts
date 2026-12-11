import assert from 'node:assert/strict';
import { controlCenterQuizAction, quizAction } from '../server/portal-quizzes.ts';
import { quizGenerationBodyBytes, quizGenerationSettings, quizMaxScore, quizNumber, quizSourceBytes } from '../quiz-questions.ts';

Object.assign(process.env, {
  SUPABASE_URL: 'https://test.example', SUPABASE_SECRET_KEY: 'fixture',
  GEMINI_QUIZ_ENABLED: 'true', GEMINI_QUIZ_API_KEY: 'fixture-key', GEMINI_QUIZ_MODEL: 'gemini-fixture',
});
const id = '00000000-0000-4000-8000-000000000001';
const teacher = { id, username: 'teacher', role: 'teacher', active: true, first_name: 'نام', last_name: 'استاد' };
const student = { ...teacher, role: 'student' };
const input = { difficulty: 'hard', choiceCount: 1, writtenCount: 1, totalPoints: 18.5,
  description: 'آزمون روش‌های پیش‌بینی در درس آمار', confirmShare: true };
const questions = [
  { type:'choice', prompt:'میانگین کدام است؟', options:['۳','۲','۵','۴'], correct:1, modelAnswer:'', weight:8 },
  { type:'written', prompt:'روش محاسبه را شرح دهید.', options:[], correct:-1, modelAnswer:'پاسخ نمونه', weight:12 },
];
let status = 200, call, calls = 0, output = questions;
let attempts: (number | Error)[] = [];
globalThis.fetch = async (target, options) => {
  const url = new URL(target);
  if (url.pathname.endsWith('/portal_rate_limit')) return Response.json(true);
  if (url.hostname !== 'generativelanguage.googleapis.com') throw new Error(url.href);
  assert.equal(url.pathname, '/v1/interactions');
  assert.equal(options.headers['x-goog-api-key'], 'fixture-key');
  assert.equal(url.search, '');
  calls++;
  call = JSON.parse(options.body);
  const attempt = attempts.shift() ?? status;
  if (attempt instanceof Error) throw attempt;
  return Response.json({ status:'completed', steps:[{type:'model_output',content:[{type:'text',text:JSON.stringify({questions:output})}]}] }, { status: attempt });
};
assert.deepEqual(['۰٫۲۵','٠٫٥','۰.۷۵','1.25','۱٫۵','۱.۷۵'].map(quizNumber), [0.25, 0.5, 0.75, 1.25, 1.5, 1.75]);
assert.ok(Number.isNaN(quizNumber('')));
assert.ok(Number.isNaN(quizNumber('۱٫۰۰۱')));
assert.equal(quizGenerationSettings(0,0,20).field,'question-count');
assert.equal(quizGenerationSettings(1,1,0.01).field,'total-points');
await assert.rejects(quizAction('quiz:generate',input,student),{status:403});
await assert.rejects(quizAction('quiz:generate',{ ...input,description:'سه کلمه کافی' },teacher),{status:422});
await assert.rejects(quizAction('quiz:generate',{ ...input,confirmShare:false },teacher),{status:422});
await assert.rejects(quizAction('quiz:generate',{ ...input,choiceCount:15 },teacher),{status:422});
assert.equal(calls,0);
const generated = await quizAction('quiz:generate',input,teacher);
assert.equal(quizMaxScore(generated.questions),18.5);
assert.ok(generated.questions[1].points > generated.questions[0].points);
assert.equal(generated.questions[0].correct,1);
assert.equal(call.store,false);
assert.doesNotMatch(JSON.stringify(call),new RegExp(id));
const mixedSchema = call.response_format.schema.properties.questions;
assert.equal(mixedSchema.minItems, 2);
assert.equal(mixedSchema.maxItems, 2);
assert.deepEqual(mixedSchema.items.properties.type.enum, ['choice', 'written']);
const enc = text => Buffer.from(text).toString('base64');
for (const [extension, data] of [
  ['pdf',enc('%PDF-1.6')], ['doc',Buffer.from('d0cf11e0a1b11ae1','hex').toString('base64')],
  ['docx',enc('PK\u0003\u0004')], ['pptx',enc('PK\u0003\u0004')], ['txt',enc('متن آزمون')],
]) {
  await controlCenterQuizAction('quiz:generate',{ ...input,description:'',source:{extension,data} },teacher);
  if (extension === 'txt') assert.match(call.input[0].text,/متن آزمون/);
  else assert.equal(call.input[0].data,data);
}
await assert.rejects(quizAction('quiz:generate',{ ...input,source:{extension:'exe',data:enc('bad')} },teacher),{status:422});
await assert.rejects(quizAction('quiz:generate',{ ...input,source:{extension:'pdf',data:enc('bad')} },teacher),{status:422});
const largeSource = Buffer.alloc(quizSourceBytes, 32);
largeSource.write('%PDF-1.6');
assert.ok(quizGenerationBodyBytes < 4_500_000);
await quizAction('quiz:generate',{ ...input,description:'PDF',source:{extension:'pdf',data:largeSource.toString('base64')} },teacher);
assert.equal(Buffer.from(call.input[0].data,'base64').length,quizSourceBytes);
await assert.rejects(quizAction('quiz:generate',{ ...input,source:{extension:'pdf',data:Buffer.concat([largeSource,Buffer.from(' ')]).toString('base64')} },teacher),{status:413,field:'source'});
output = [questions[0]];
const choiceOnly = await quizAction('quiz:generate',{ ...input,writtenCount:0 },teacher);
assert.equal(quizMaxScore(choiceOnly.questions),18.5);
const choiceSchema = call.response_format.schema.properties.questions;
assert.equal(choiceSchema.minItems, 1);
assert.equal(choiceSchema.maxItems, 1);
assert.deepEqual(choiceSchema.items.properties.type.enum, ['choice']);
await assert.rejects(quizAction('quiz:generate',input,teacher),{status:502});
output = questions;
let previousCalls = calls;
attempts = [503, 200];
const recovered = await quizAction('quiz:generate',{ ...input,totalPoints:1.75 },teacher);
assert.equal(quizMaxScore(recovered.questions),1.75);
assert.equal(calls,previousCalls+2);
previousCalls = calls;
attempts = [new DOMException('Time expired','TimeoutError'), 200];
await quizAction('quiz:generate',input,teacher);
assert.equal(calls,previousCalls+2);
status=429;
previousCalls = calls;
await assert.rejects(quizAction('quiz:generate',input,teacher),{status:429,code:'quiz-ai-quota'});
assert.equal(calls,previousCalls+1);
process.env.GEMINI_QUIZ_ENABLED='false';
await assert.rejects(quizAction('quiz:generate',input,teacher),{status:503});
console.log('Verified Gemini input validation, source formats, weighted score totals, response validation, errors and role checks using a mocked provider.');
