import { digest } from '../../server/portal-store.ts';
import { ownerTelegram } from '../../server/presence.ts';

const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
export const fixtureIds = {pending:id(9),comment:id(10),room:id(11)};
export const fixtureSessions = Object.fromEntries(['owner','student','teacher','detached','inactive','expired'].map((role,index)=>
  [role,String.fromCharCode(65+index).repeat(32)]));
export function controlCenterFixture(origin = 'https://ieaum.ir') {
  const nativeFetch = globalThis.fetch;
  const original = {...process.env};
  Object.assign(process.env,{PORTAL_ENABLED:'true',CONTROL_CENTER_ORIGIN:origin,SUPABASE_URL:'https://control-center-fixture.invalid',
    SUPABASE_SECRET_KEY:'synthetic-secret',TELEGRAM_ADMIN_IDS:'9000000000',TELEGRAM_BOT_TOKEN:'test-only'});
  const grants = new Map<string,{subject:string;channel:string;permissions:string[];revision:string}>();
  const requests: { table:string; method:string; filters:URLSearchParams }[] = [];
  const profile = { id:id(1), role:'student', username:'owner_changed', first_name:'مدیر', last_name:'آزمایشی', active:true, telegram_id:ownerTelegram };
  let pending = { id:fixtureIds.pending,role:'teacher',username:'pendingfixture',first_name:'استاد',last_name:'آزمایشی',active:false,
    telegram_id:null,review_status:'pending',student_number:null,requested_at:'2026-12-06T09:00:00Z' };
  const comment = { id:fixtureIds.comment, author_name:'نویسنده آزمایشی', visibility:'private', message:'دیدگاه آزمایشی',admin_reply:null as string|null,
    created_at:'2026-12-06T09:00:00Z' };
  let notes = 'https://t.me/+fixturePrivate';
  const at='2026-12-06T09:00:00Z';
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if(url.hostname==='livecode.ieaum.ir') return Response.json({status:'online',engineReady:true});
    if(['ieaum.ir','numeralab.ieaum.ir','brand.ieaum.ir'].includes(url.hostname)) return new Response('fixture');
    if(url.hostname==='api.telegram.org') return Response.json({ok:true});
    if(url.hostname!=='control-center-fixture.invalid') throw Error('External call is blocked by the test fixture');
    const table = url.pathname.split('/').at(-1)!;
    const method = options?.method??'GET';
    const filters = url.searchParams;
    requests.push({table,method,filters});
    if(method==='HEAD')return new Response(null,{headers:{'Content-Range':'0-0/1'}});
    if(table==='portal_admin_grants'){
      const data=JSON.parse(String(options?.body??'null'));
      const channel=filters.get('channel')?.slice(3)??data?.channel;
      const subject=filters.get('subject')?.slice(3)??data?.subject;
      const key=channel+':'+subject;
      const previous=grants.get(key);
      if(method==='GET') return Response.json(subject?(previous?[previous]:[]):[...grants.values()].filter(row=>row.channel===channel));
      if(method==='POST') {
        if(previous) return Response.json({}, {status:409});
        grants.set(key,data);return Response.json([data]);
      }
      if(!previous||filters.get('revision')!=='eq.'+previous.revision) return Response.json([]);
      if(method==='DELETE') {grants.delete(key);return Response.json([previous]);}
      const next={...previous,...data};grants.set(key,next);return Response.json([next]);
    }
    if(table==='portal_sessions'){
      const session=Object.entries(fixtureSessions).find(([,token])=>filters.get('token_hash')==='eq.'+digest(token))?.[0];
      return Response.json(session && session!=='expired'?[{profile_id:id(Object.keys(fixtureSessions).indexOf(session)+1)}]:[]);
    }
    if(table==='portal_profiles' && filters.get('id')){
      const value=filters.get('id')!;
      if(value==='eq.'+id(1))return Response.json([profile]);
      if(value==='eq.'+id(2))return Response.json([{...profile,id:id(2),telegram_id:'9990000001'}]);
      if(value==='eq.'+id(3))return Response.json([{...profile,id:id(3),telegram_id:'9000000000',role:'teacher'}]);
      if(value==='eq.'+id(4))return Response.json([{...profile,id:id(4),telegram_id:null}]);
      if(value==='eq.'+id(5))return Response.json([{...profile,id:id(5),active:false}]);
    }
    if(table==='portal_profiles' && filters.get('select')?.includes('passed:'))return Response.json(
      filters.has('id')?[]:[{...profile,student_number:'404000001',passed:[{course_id:'16',credits:3}]}]);
    if(table==='portal_profiles' && filters.has('student_number'))return Response.json([{student_number:'404000001'}]);
    if(table==='portal_service_time_summary')return Response.json({presentation:{users:1,webSeconds:150,botSeconds:20,estimatedSeconds:300,attendances:2}});
    if(table==='portal_profiles')return Response.json(pending?[pending]:[]);
    if(table==='portal_reject_account_request'){ if(!pending)return Response.json([]); pending=null!;return Response.json([{recipient:null}]);}
    if(table==='portal_rate_limit')return Response.json(true);
    if(table==='portal_site_comments'){
      if(method==='PATCH')comment.admin_reply=JSON.parse(String(options?.body)).admin_reply;
      return Response.json([comment]);
    }
    if(table==='portal_bot_preferences'){
      if(method==='PATCH')notes=JSON.parse(String(options?.body)).notes_group_url;
      return Response.json([{id:1,notes_group_url:notes,birthday_enabled:true}]);
    }
    const rows:Record<string,object[]> = {
      portal_home_content:[{body:{heroTitle:'عنوان از پایگاه آزمایشی'}}], portal_site_contacts:[],
      erae_rooms:[{id:fixtureIds.room, owner_id:profile.id, title:'ارائه آزمایشی', owner:profile, published:true, moderation_disabled:false, page_count:2,
        body:{position:0,furthest:0,players:{},questions:[]}}],
      erae_attendance:[
        {run_id:'initial',student_key:'a',student_number:'404000001',name:'دانشجوی ثبت‌شده',seconds:120,active_since:null},
        {run_id:'initial',student_key:'b',student_number:'404000002',name:'دانشجوی مهمان',seconds:30,active_since:null},
        {run_id:'initial',student_key:'c',student_number:null,name:'بدون شماره',seconds:10,active_since:null},
      ], portal_presence_events:[{id:'presence-fixture',attendee_name:'آزمایشی',service:'quiz',session_title:'آزمون',created_at:at}],
      portal_quizzes:[], portal_quiz_student_groups:[], portal_submissions:[],
      portal_talent_requests:[{id:id(12),title:'پژوهش عملیاتی',state:'open',kind:'course',created_at:at}],
      portal_talent_skills:[{owner_id:id(2),topic_id:'test',title:'تحلیل داده',updated_at:at}],
      portal_talent_deliveries:[{id:id(13),state:'sent',kind:'matched',attempts:1,created_at:at}],
      portal_control_center_menchak_rooms:[{id:id(14),title:'میز آزمایشی',status:'waiting',mode:'ranked',capacity:2,touched_at:at,player_count:1}],
      portal_control_center_menchak_results:[{room_id:id(14),title:'میز آزمایشی',points:5,completed_at:at}],
      portal_uniludo_leaderboard:[{rank:1,name:'بازیکن آزمایشی',games:2,points:5}],
      portal_required_channels:[{chat_id:'-100900000001',title:'کانال آزمایشی',enabled:true}],
      portal_announcements:[{id:id(15),state:'sent',expires_at:at}], portal_announcement_status:[{delivered:1,failed:0,remaining:0}],
      portal_week_schedule:[{anchor:'2026-12-05',odd:true}],
      portal_bot_contacts:[{chat_id:'80000001',active:false,observed_at:'2026-12-06T09:05:00Z'}],
    };
    if(Object.hasOwn(rows,table))return Response.json(rows[table]);
    throw Error('Missing fixture for '+table);
  };
  return {requests, restore:()=>{
    globalThis.fetch = nativeFetch;
    for (const key of ['PORTAL_ENABLED','CONTROL_CENTER_ORIGIN','SUPABASE_URL','SUPABASE_SECRET_KEY','TELEGRAM_ADMIN_IDS','TELEGRAM_BOT_TOKEN']) {
      if(original[key]===undefined)delete process.env[key];else process.env[key]=original[key];
    }
  }};
}
