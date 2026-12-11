import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import account from '../api/erae-session.ts';
import portal from '../api/portal.ts';
import {deliverWeekNotices} from '../server/bot-services.ts';
import {digest} from '../server/portal-store.ts';
import {ownerTelegram} from '../server/presence.ts';
import {courses} from '../andaz-courses.ts';
import {normalizeTopic, talentTopicsById, talentTopics} from '../talent/catalog.ts';

const origin='https://ieaum.ir';
const solver='https://numeralab.ieaum.ir';
Object.assign(process.env,{PORTAL_ENABLED:'true',PORTAL_ORIGIN:solver,SUPABASE_URL:'https://talent-fixture.test',
  SUPABASE_SECRET_KEY:'fixture-only',TELEGRAM_BOT_TOKEN:'fixture-only',TELEGRAM_WEBHOOK_SECRET:'fixture-webhook',
  TELEGRAM_ADMIN_IDS:'8400000',CRON_SECRET:'fixture-cron'});
const db=new PGlite();
const [mentor,learner,other,teacher,outsider]=[0,1,2,3,4].map(index=>({
  id:'10000000-0000-4000-8000-00000000000'+index, chat:String(8300000+index),
  session:String(index).repeat(32), role:index===3?'teacher':'student',
}));
const accounts=[mentor,learner,other,teacher,outsider];
const migration=(name:string)=>readFile(new URL('../supabase/migrations/'+name,import.meta.url),'utf8');
const rpcRows=new Set(['portal_talent_claim','portal_talent_peer']);
type BotCall={method:string; chat_id?:string; text?:string; message_id?:number; callback_query_id?:string;
  reply_markup?:{inline_keyboard?:{text:string;callback_data?:string;url?:string}[][];force_reply?:boolean}};
const delivered:BotCall[]=[];
let nextTelegramMessage=50;
let rejectNextOffer=0;
let networkFailure=false;
let start=0;

function webhook(update:object,secret='fixture-webhook') {
  return portal.fetch(new Request(solver+'/api/portal?telegram=1',{method:'POST',
    headers:{'content-type':'application/json','x-telegram-bot-api-secret-token':secret},body:JSON.stringify(update)}));
}
function message(who:typeof mentor,text:string,replied?:BotCall) {
  const chat={type:'private',id:Number(who.chat)};
  return webhook({message:{chat,from:{id:chat.id},text,message_id:++start,
    reply_to_message:replied && {from:{is_bot:true},text:replied.text,message_id:replied.message_id}}});
}
function callback(who:typeof mentor,data:string,from=who) {
  return webhook({callback_query:{id:'cb'+ ++start,data,from:{id:Number(from.chat)},
    message:{message_id:16,chat:{id:Number(who.chat),type:'private'}}}});
}
function post(action:string,input:object={},who?:typeof mentor,caller=origin,talent=true) {
  return account.fetch(new Request(origin+'/api/account'+(talent?'?talent=1':''),{method:'POST',
    headers:{'content-type':'application/json', origin:caller,...(who?{cookie:'__Host-ieaum='+who.session}:{})},
    body:JSON.stringify({action,...input})}));
}
const talent=(who:typeof mentor,action:string,input={})=>post('talent:'+action,input,who);
const board=async (who:typeof mentor)=> (await (await talent(who,'get')).json()).data;
const worker=(authorized=true)=>deliverWeekNotices(new Request(solver+'/api/week?talent=1',{
  headers:authorized?{authorization:'Bearer fixture-cron'}:{},
}));
const record=(topic:string,extra={})=>({topic,level:'advanced', duration:8,unit:'month',
  experience:'کار خصوصی برای نمونه',portfolio:'https://example.test/work',resume:'https://example.test/resume',...extra});
const interest=(topic:string|undefined,extra={})=>({topic,level:'new',focus:'practice',goal:'یادگیری برای پروژه',
  need:'متن خصوصی @private_handle و example@test.invalid',preference:'پنج‌شنبه آنلاین',...extra});
const offers=()=>delivered.filter(call=>call.reply_markup?.inline_keyboard?.flat().some(button=>button.callback_data?.startsWith('tal:yes:')));
const notices=()=>delivered.filter(call=>call.text?.includes('پذیرفته شد. می‌توانید'));
const lastAnswer=()=>delivered.findLast(call=>call.method==='answerCallbackQuery')?.text;

try {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth;
    create table auth.users(id uuid primary key,raw_app_meta_data jsonb default '{}'::jsonb);`);
  for (const file of ['202611130001_portal.sql','202611140001_student_review.sql']) await db.exec(await migration(file));
  await db.exec(`alter table portal_profiles add column course_name text;
    create table portal_bot_contacts(chat_id text primary key,active boolean not null,observed_at timestamptz not null);
    create table portal_required_channels(chat_id text);
    grant select,insert,update on portal_bot_contacts to service_role;`);
  for (const [index,person] of accounts.entries()) {
    await db.query('insert into auth.users(id) values($1)',[person.id]);
    await db.query(`insert into portal_profiles(id,role,username,first_name,last_name,student_number,birth_date,telegram_id)
      values($1,$2,$3,'نام','آزمایشی',$4,'2000-01-01',$5)`,[person.id,person.role,'private_'+index,'404000'+index,person===learner?null:person.chat]);
    await db.query('insert into portal_sessions(token_hash,profile_id) values($1,$2)',[digest(person.session),person.id]);
    if (person!==learner) await db.query('insert into portal_bot_contacts values($1,true,now())',[person.chat]);
  }
  await db.exec(await migration('202611290001_talent.sql'));
  for (const file of ['202611280001_uniludo_ranked.sql','202612070001_service_usage_and_jetons.sql','202612070002_talent_topics_and_jeton_debits.sql'])
    await db.exec(await migration(file));
  await db.exec('set role service_role');

  const fixtureFetch:typeof fetch=async (url,options)=>{
    const addr=new URL(String(url));
    const name=addr.pathname.split('/').at(-1)!;
    const body=JSON.parse(String(options?.body??'null'));
    if (addr.hostname==='api.telegram.org') {
      const call={method:name,...body} as BotCall;
      if (name==='getChat') return Response.json({ok:true,result:{id:Number(body.chat_id),type:'private',
        ...(body.chat_id===mentor.chat?{username:'fixture_mentor'}:{})}});
      if (name==='sendMessage') {
        const offer=body.reply_markup?.inline_keyboard?.flat().some((button:{callback_data?:string})=>button.callback_data?.startsWith('tal:yes:'));
        if (offer && rejectNextOffer) {
          const status=rejectNextOffer;rejectNextOffer=0;
          return Response.json({ok:false,error_code:status,parameters:{retry_after:1}},{status});
        }
        if (offer && networkFailure) { networkFailure=false;throw new Error('fixture transport timeout'); }
        call.message_id=++nextTelegramMessage;
      }
      delivered.push(call);
      return Response.json({ok:true,result:name==='sendMessage'?{message_id:call.message_id}:true});
    }
    assert.equal(addr.hostname,'talent-fixture.test');
    if (addr.pathname.includes('/rpc/')) {
      if (name==='portal_record_bot_contact') {
        await db.query(`insert into portal_bot_contacts values($1,$2,$3) on conflict(chat_id)
          do update set active=excluded.active,observed_at=excluded.observed_at where portal_bot_contacts.observed_at<=excluded.observed_at`,
          [body.p_chat,body.p_active,body.p_observed]);
        return Response.json(null);
      }
      assert.match(name,/^portal_(talent_\w+|add_talent_topic|open_session|rate_limit)$/);
      const args=Object.values(body).map(value=>value && typeof value==='object'?JSON.stringify(value):value);
      const placeholders=args.map((_,index)=>'$'+(index+1)).join(',');
      const {rows}=await db.query<{value:unknown}>(rpcRows.has(name)?`select * from ${name}(${placeholders})`:`select ${name}(${placeholders}) as value`,args);
      return Response.json(rpcRows.has(name)?rows:rows[0].value ?? null);
    }
    if (name==='portal_required_channels' || name==='portal_bot_cancelled_prompts') return Response.json([]);
    if (name==='portal_talent_custom_topics') return Response.json((await db.query('select id,title,kind,category from portal_talent_custom_topics')).rows);
    if (options?.method==='POST') {
      if (name==='portal_tickets') await db.query('insert into portal_tickets(token_hash,profile_id,telegram_id,expires_at) values($1,$2,$3,$4)',
        [body.token_hash,body.profile_id,body.telegram_id,body.expires_at]);
      else if (name==='portal_talent_prompts') await db.query('insert into portal_talent_prompts(chat_id,message_id,request_id,sender_id) values($1,$2,$3,$4)',
        [body.chat_id,body.message_id,body.request_id,body.sender_id]);
      else assert.fail('Unexpected write '+name);
      return Response.json([]);
    }
    const search=addr.searchParams;
    assert.ok(['portal_sessions','portal_profiles','portal_tickets'].includes(name),name);
    const cols=['id','active','telegram_id','token_hash'].filter(key=>search.has(key));
    const where=cols.map((key,index)=>key+'=$'+(index+1)).join(' and ');
    const args=cols.map(key=>key==='active'?search.get(key)==='eq.true':search.get(key)!.slice(3));
    const {rows}=await db.query(`select * from ${name} where ${where}`,args);
    return Response.json(rows);
  };
  globalThis.fetch=fixtureFetch;

  assert.equal(talentTopics.filter(topic=>topic.kind==='course').length,courses.length);
  for (const course of courses) assert.equal(talentTopicsById.get('course:'+course.id)?.title,course.title);
  assert.equal(new Set(talentTopics.map(topic=>topic.id)).size,talentTopics.length);
  assert.equal(normalizeTopic('آمـوزشِ\u200c ٣ ي و ك'),'آموزش3یوک');
  assert.equal((await post('talent:get')).status,401);
  assert.equal((await talent(teacher,'get')).status,403);
  assert.equal((await post('talent:get',{},mentor,'https://elsewhere.invalid')).status,403);
  assert.equal((await worker(false)).status,401);
  assert.equal((await webhook({},'incorrect')).status,403);
  for (const role of ['anon','authenticated']) {
    const {rows:[permissions]}=await db.query(`select has_table_privilege($1,'portal_talent_skills','select') as table,
      has_table_privilege($1,'portal_talent_candidates','select') as view,
      has_function_privilege($1,'portal_talent_dashboard(uuid)','execute') as dashboard`,[role]);
    assert.deepEqual(permissions,{table:false,view:false,dashboard:false});
  }

  assert.equal((await talent(mentor,'save',{items:[record('made-up')]})).status,422);
  assert.equal((await talent(mentor,'save',{items:[record('skill:guitar',{resume:'javascript:alert(1)'})]})).status,422);
  assert.equal((await talent(mentor,'save',{items:[record('skill:guitar'),record('skill:excel')]})).status,200);
  assert.equal((await talent(mentor,'save',{items:[record('skill:guitar',{duration:2,unit:'year'})]})).status,200);
  assert.equal((await board(mentor)).talents.find(item=>item.topic_id==='skill:guitar').details.unit,'year');
  assert.equal((await talent(learner,'remove',{id:'skill:guitar',owner_id:mentor.id})).status,409);
  assert.equal((await board(learner)).talents.length,0);
  const publicProfile=await account.fetch(new Request(origin+'/api/account',{headers:{cookie:'__Host-ieaum='+mentor.session}}));
  assert.equal((await publicProfile.text()).includes('example.test/resume'),false);
  assert.equal((await talent(learner,'save',{items:[record('skill:video')]})).status,200);
  assert.equal((await talent(learner,'remove',{id:'skill:video'})).status,200);

  const request=await talent(learner,'interest',{items:[interest(undefined,{title:'گـي تار',kind:'skill'})]});
  assert.equal(request.status,200);
  const initial=(await request.json()).data;
  assert.equal(initial.telegramConnected,false);
  assert.equal(initial.interests[0].title,'گیتار');
  assert.equal(initial.interests[0].status,'telegram');
  const requestId=initial.interests[0].id;
  const repeat=await talent(learner,'interest',{items:[interest('skill:guitar')]});
  assert.equal((await repeat.json()).existing,true);
  assert.equal((await board(learner)).interests.length,1);
  await worker();
  assert.equal(offers().length,0);

  // Reuse the real handoff endpoint and the existing atomic ticket RPC.
  assert.equal((await message(mentor,'استعدادتو')).status,200);
  const ticket=new URL(delivered.findLast(call=>call.reply_markup?.inline_keyboard?.[0]?.[0]?.text==='ورود به استعدادتو')!
    .reply_markup!.inline_keyboard![0][0].url!);
  assert.equal(ticket.pathname,'/talent/');
  const redemption={ticket:new URLSearchParams(ticket.hash.slice(1)).get('ticket')};
  const session=await post('redeem-login',redemption,undefined,origin,false);
  assert.equal(session.status,200);
  assert.match(session.headers.get('set-cookie') ?? '',/^__Host-ieaum=[\w-]{32};/);
  assert.equal((await post('redeem-login',redemption,undefined,origin,false)).status,401);

  await db.query('update portal_profiles set telegram_id=$2 where id=$1',[learner.id,learner.chat]);
  await message(learner,'/start talent');
  rejectNextOffer=429;
  assert.equal((await worker()).status,200);
  assert.equal(offers().length,0);
  await db.exec("update portal_talent_deliveries set available_at=now() where state='pending'");
  await Promise.all([worker(),worker()]);
  assert.equal(offers().length,1);
  assert.equal(offers()[0].chat_id,mentor.chat);
  assert.doesNotMatch(offers()[0].text!,/private_handle|example@test|private_1/);
  const offerCode=offers()[0].reply_markup!.inline_keyboard![0][0].callback_data!;
  assert.equal((await board(learner)).interests[0].status,'notified');
  await callback(outsider,offerCode);
  assert.match(lastAnswer()!,/دیگر قابل پذیرش نیست/);
  await callback(mentor,offerCode,outsider);
  assert.equal((await board(learner)).interests[0].status,'notified');
  await callback(mentor,'tal:yes:invalid');
  assert.match(lastAnswer()!,/معتبر نیست/);

  await talent(other,'save',{items:[record('skill:guitar')]});
  await worker();
  const competing=offers().at(-1)!.reply_markup!.inline_keyboard![0][0].callback_data!;
  await Promise.all([callback(mentor,offerCode),callback(other,competing)]);
  assert.equal((await board(learner)).interests[0].status,'matched');
  const [{data:mentorData},{data:otherData}]=await Promise.all([talent(mentor,'get').then(r=>r.json()),talent(other,'get').then(r=>r.json())]);
  assert.equal(mentorData.connections.length+otherData.connections.length,1);
  const accepted=mentorData.connections.length?mentor:other;
  assert.equal((await talent(learner,'cancel',{id:requestId})).status,409);
  await callback(accepted,accepted===mentor?offerCode:competing);
  await Promise.all([worker(),worker()]);
  assert.equal(notices().length,2);
  const ownerNotice=notices().find(call=>call.chat_id===learner.chat)!;
  const acceptedNotice=notices().find(call=>call.chat_id===accepted.chat)!;
  assert.ok(acceptedNotice.reply_markup!.inline_keyboard!.flat().every(button=>!button.url));
  if (accepted===mentor) assert.ok(ownerNotice.reply_markup!.inline_keyboard!.flat().some(button=>button.url==='https://t.me/fixture_mentor'));
  const pickChat=ownerNotice.reply_markup!.inline_keyboard!.flat().find(button=>button.callback_data)!.callback_data!;
  await callback(outsider,pickChat);
  assert.match(lastAnswer()!,/در دسترس نیست/);
  await callback(learner,pickChat);
  const prompt=delivered.findLast(call=>call.reply_markup?.force_reply)!;
  assert.equal(prompt.chat_id,learner.chat);
  await message(learner,'این پیام عادی در گفت‌وگو نیست.');
  await message(learner,'سلام برای تمرین',prompt);
  await message(learner,'سلام برای تمرین',prompt);
  await worker();
  assert.equal(delivered.filter(call=>call.chat_id===accepted.chat && call.text?.endsWith('سلام برای تمرین')).length,1);
  assert.ok(delivered.every(call=>!call.text?.startsWith('پیام استعدادتو') || !call.text.includes('پیام عادی')));
  assert.equal((await db.query("select count(*)::int as count from portal_talent_deliveries where kind='relay' and body is not null")).rows[0].count,0);
  await message(learner,'/start talchat_'+requestId);
  assert.equal(delivered.findLast(call=>call.reply_markup?.force_reply)?.chat_id,learner.chat);

  await talent(learner,'interest',{items:[interest(undefined,{title:'نظریه ناشناختهٔ ٣',kind:'course'}),interest('skill:excel')]});
  await worker();
  const items=(await board(learner)).interests;
  const unlisted=items.find(item=>item.title==='نظریه ناشناختهٔ ٣');
  assert.equal(unlisted.status,'unlisted');
  assert.equal((await talent(outsider,'cancel',{id:unlisted.id,owner:learner.id})).status,409);
  assert.equal((await talent(learner,'cancel',{id:unlisted.id})).status,200);
  assert.equal((await board(learner)).interests.find(item=>item.id===unlisted.id).status,'cancelled');
  const excel=offers().at(-1)!;
  await callback(mentor,excel.reply_markup!.inline_keyboard![0][1].callback_data!);
  assert.match(lastAnswer()!,/برای شما بسته شد/);
  await talent(other,'save',{items:[record('skill:excel')]});
  await worker();
  const secondExcel=offers().at(-1)!;
  assert.equal(secondExcel.chat_id,other.chat);
  const excelId=items.find(item=>item.title==='اکسل').id;
  await talent(learner,'cancel',{id:excelId});
  await callback(other,secondExcel.reply_markup!.inline_keyboard![0][0].callback_data!);
  assert.match(lastAnswer()!,/دیگر قابل پذیرش نیست/);

  await talent(outsider,'interest',{items:[interest('skill:python')]});
  assert.equal((await board(outsider)).interests[0].status,'waiting');
  await talent(outsider,'save',{items:[record('skill:python')]});
  const before=offers().length;
  await worker();
  assert.equal(offers().length,before);
  await talent(mentor,'save',{items:[record('skill:python')]});
  rejectNextOffer=403;
  await worker();
  assert.equal((await board(outsider)).interests[0].status,'telegram');
  await db.query("update portal_bot_contacts set observed_at=now()+interval '1 second' where chat_id=$1",[mentor.chat]);
  await worker();
  assert.equal(offers().length,before+1);

  await talent(outsider,'interest',{items:[interest('skill:guitar')]});
  networkFailure=true;
  await worker();
  const after=offers().length;
  await worker();
  assert.equal(offers().length,after);
  assert.equal((await db.query("select count(*)::int as count from portal_talent_deliveries where state='uncertain'")).rows[0].count,1);
  const manualTitle='مدل‌سازی زنجیره';
  const manualRecord=record('',{kind:'skill',title:manualTitle});
  const manualInterest=interest(undefined,{kind:'skill',title:manualTitle,need:undefined});
  assert.equal((await talent(mentor,'save',{items:[manualRecord]})).status,200);
  const saved=(await board(mentor)).talents.find(item=>item.title===manualTitle);
  assert.match(saved.topic_id,/^skill:custom-/);
  assert.equal((await talent(mentor,'save',{items:[{...manualRecord,duration:12}]})).status,200);
  assert.equal((await board(mentor)).talents.find(item=>item.topic_id===saved.topic_id).details.duration,12);
  assert.equal((await talent(learner,'interest',{items:[manualInterest]})).status,200);
  const pending=(await board(learner)).interests.find(item=>item.title===manualTitle);
  assert.equal(pending.details.need,'');
  assert.equal(pending.status,'unlisted');
  await db.query('update portal_profiles set telegram_id=$1 where id=$2',[ownerTelegram,teacher.id]);
  function addTopic(who:typeof mentor,title:string) {
    return account.fetch(new Request(origin+'/api/account?controlCenter=1',{
      method:'POST',headers:{'content-type':'application/json',origin,Cookie:'__Host-ieaum='+who.session},
      body:JSON.stringify({action:'talent:topic-add',kind:'skill',category:'engineering',title}),
    }));
  }
  assert.equal((await addTopic(mentor,manualTitle)).status,403);
  assert.equal((await addTopic(teacher,manualTitle)).status,200);
  assert.equal((await addTopic(teacher,'مدلسازی  زنجيره')).status,409);
  const catalog=await (await talent(mentor,'get')).json();
  assert.ok(catalog.topics.some(topic=>topic.id===saved.topic_id));
  assert.notEqual((await board(learner)).interests.find(item=>item.id===pending.id).status,'unlisted');
  assert.equal((await talent(learner,'interest',{items:[{...manualInterest,topic:saved.topic_id}]})).status,200);
  assert.equal((await board(learner)).interests.filter(item=>item.title===manualTitle).length,1);
  assert.equal((await talent(mentor,'remove',{id:saved.topic_id})).status,200);
  console.log('Talent: catalog, private student data, ticket, unlinked and late matching, retries, reject/cancel, concurrent acceptance and explicit bot relay verified.');
} finally {
  await db.close();
}
