import { quizDraftBodyBytes, quizGenerationBodyBytes } from '../quiz-questions.js';
import { grantsForSite, manageAdminGrants } from './admin-grants.js';
import { brandHubStart } from './brand-hub.js';
import { canOpenDashboard, hasSitePermission, type SitePermission } from '../admin-permissions.js';
import { controlCenterPresentationRoster } from '../api/erae-tori.js';
import { attendanceAccountStatus, attendanceStatus } from '../client/utils/erae-attendance.js';
import { csvText } from '../client/utils/csv.js';
import { changeAccountAccess, studentAccountDetail, editStudentAccount, purgeStudentAccount } from './account-actions.js';
import { reviewAccountApplication } from './account-review.js';
import { andazReport } from './andaz-report.js';
import * as data from './control-center-data.js';
import { loadHomeContent, saveHomeContent } from './home-content.js';
import { readNotesLink, storeNotesLink, validNotesLink } from './notes-bot.js';
import { currentProfile, field, limit, PortalError, readBody, reply, rpc, setting, uuidPattern, type Profile } from './portal-store.js';
import { controlCenterQuizAction, delegatedQuizDraftAction, searchQuizStudents, studentGroups, validateAudience } from './portal-quizzes.js';
import { managementOwner } from './presence.js';
import { moderateComment } from './site-comments.js';
import { loadContactContent, saveContactContent } from './site-contacts.js';
import { moderatePresentation } from './site-management.js';
import { grantJetons } from './manual-jetons.js';
import { telegram } from './telegram-delivery.js';
import { addTalentTopic, publishedTalentTopics } from './talent-store.js';

const quizActions = new Set([
  'quiz:list','quiz:create','quiz:update','quiz:publish','quiz:close','quiz:reset','quiz:delete','quiz:delete-draft',
  'quiz:results','quiz:students','quiz:student-lookup','quiz:groups','quiz:group-members','quiz:group-save','quiz:generate','quiz:grade','quiz:grading','quiz:finalize','quiz:csv',
]);

const requiredPermissions: Record<string, SitePermission> = {
  overview:'overview', 'overview:activities':'overview', usage:'usage', 'usage:time':'usage',
  'home:read':'site-content','contacts:read':'site-content','home:save':'site-content.edit','contacts:save':'site-content.edit',
  comments:'comments','comment:reply':'comments.edit','comment:delete':'comments.edit',
  accounts:'accounts','account:student':'accounts','account:enable':'accounts.edit','account:disable':'accounts.edit','account-reviews':'account-reviews',
  'review:approve':'account-reviews.edit','review:reject':'account-reviews.edit',
  presentations:'presentations','presentation:participants':'presentations','presentation:attendance':'presentations',
  'presentation:remove':'presentations.edit','presentation:delete':'presentations.edit','presentation:disable':'presentations.edit','presentation:enable':'presentations.edit',
  departures:'departures','andaz:report':'andaz',talent:'talent','talent:topics':'talent','talent:topic-add':'talent.edit',
  'notes:read':'notes','notes:save':'notes.edit',menchak:'menchak','menchak:results':'menchak','menchak:ranking':'menchak',
  telegram:'telegram','telegram:channels':'telegram','telegram:announcements':'telegram','telegram:delivery':'telegram',
  'announcement:students':'telegram.broadcast','announcement:groups':'telegram.broadcast','announcement:group-members':'telegram.broadcast',
  'announcement:queue':'telegram.broadcast','announcement:status':'telegram.broadcast',
  'jetons:grant':'jetons.add','jetons:debit':'jetons.remove',
};
const quizRead = new Set(['quiz:list','quiz:results','quiz:students','quiz:student-lookup','quiz:groups','quiz:group-members','quiz:csv']);
function allowedAction(grants:SitePermission[], action:string, body:Record<string,unknown>) {
  if (action==='jetons:recipients') return grants.some(right=>right.startsWith('jetons.'));
  if (action==='health') return grants.includes('health') ||
    (body.service==='numeralab' && grants.includes('numeralab')) || (body.service==='live-code' && grants.includes('live-code'));
  if (quizActions.has(action)) {
    if (action==='quiz:create' || action==='quiz:generate') return grants.includes('quizzes.create');
    return quizRead.has(action) ? hasSitePermission(grants,'quizzes') : grants.includes('quizzes.edit');
  }
  return Object.hasOwn(requiredPermissions,action) && hasSitePermission(grants,requiredPermissions[action]);
}

export function controlCenterOrigin() {
  const configured = process.env.CONTROL_CENTER_ORIGIN?.trim();
  if (!configured) return 'https://ieaum.ir';
  const url = new URL(configured);
  if (url.origin !== configured || (url.protocol !== 'https:' &&
    !(url.protocol === 'http:' && ['localhost','127.0.0.1'].includes(url.hostname)))) {
    throw new PortalError(503, 'مبدأ داشبورد آماده نیست.');
  }
  return configured;
}

export async function controlCenter(request: Request): Promise<Response> {
  try {
    if (request.method !== 'POST' && request.method !== 'GET') throw new PortalError(405, 'روش درخواست معتبر نیست.');
    if (request.method === 'POST' && request.headers.get('origin') !== controlCenterOrigin()) {
      throw new PortalError(403, 'مبدأ درخواست معتبر نیست.');
    }
    if (setting('PORTAL_ENABLED') !== 'true') throw new PortalError(503,'سامانهٔ حساب‌ها در دسترس نیست.');
    const profile = await currentProfile(request, true);
    if (!profile) throw new PortalError(401, 'ابتدا وارد حساب IEAUM شوید.');
    const owner = profile.active && profile.telegram_id === managementOwner().telegram;
    const grants = owner ? [] : await grantsForSite(profile);
    if (!owner && !grants.length) {
      throw new PortalError(403, 'دسترسی مالک IEAUM لازم است.', undefined, 'control-center-access');
    }
    let response: Response;
    if (request.method === 'GET') {
      const brandHub = await brandHubStart(profile,owner,grants);
      response = reply(owner ? { authorized:true, brandHub } : { authorized:true, owner:false, permissions:grants, brandHub });
    } else {
      const larger = new URL(request.url).searchParams.get('quizBody');
      const input = await readBody(request, larger === 'generate' ? quizGenerationBodyBytes
        : larger === 'draft' ? quizDraftBodyBytes : 57_000);
      if (larger && (larger === 'generate' ? input.action !== 'quiz:generate'
        : larger !== 'draft' || (input.action !== 'quiz:create' && input.action !== 'quiz:update'))) {
        throw new PortalError(400,'درخواست آزمون معتبر نیست.');
      }
      response = await perform(profile, input, owner, grants);
    }
    response.headers.set('Cache-Control', 'private, no-store');
    response.headers.set('X-Content-Type-Options', 'nosniff');
    return response;
  } catch (error) {
    const response = error instanceof PortalError ? reply({ error:error.message, field:error.field, code:error.code },error.status)
      : reply({ error:'اطلاعات داشبورد در دسترس نیست. دوباره تلاش کنید.' },503);
    response.headers.set('Cache-Control','private, no-store');
    return response;
  }
}

async function perform(profile: Profile, body: Record<string, unknown>, owner: boolean, grants: SitePermission[]): Promise<Response> {
  const ownerTelegram = managementOwner().telegram;
  const includeNumbers = owner || profile.role === 'teacher';
  const action = field(body,'action');
  if (['admins:list','admins:search','admins:get','admins:save','admins:brand-catalog'].includes(action)) {
    if (!owner) throw new PortalError(403,'تعریف ادمین فقط در اختیار مالک IEAUM است.');
    return reply(await manageAdminGrants(profile,body));
  }
  if (!owner && action==='dashboard:entered' && canOpenDashboard(grants)) return reply({ok:true});
  if (!owner && !allowedAction(grants,action,body)) throw new PortalError(403,'مجوز این عملیات را ندارید.');
  if (quizActions.has(action)) {
    if (!owner && !grants.includes('quizzes') && !grants.includes('quizzes.edit')) {
      return reply(await delegatedQuizDraftAction(action,body,profile));
    }
    return reply(await controlCenterQuizAction(action,body,profile));
  }
  switch (action) {
    case 'announcement:students': return reply(await searchQuizStudents(body,includeNumbers));
    case 'announcement:groups': return reply(await studentGroups('quiz:groups',body,profile.id));
    case 'announcement:group-members': return reply(await studentGroups('quiz:group-members',body,profile.id));
    case 'announcement:queue': {
      const id = data.requireId(body);
      const message = field(body,'text').trim();
      if (!message || message.length > 3800) throw new PortalError(422,'پیام باید بین ۱ تا ۳۸۰۰ نویسه باشد.');
      const {audience} = await validateAudience(field(body,'audience'));
      await limit('selected-announcement:' + profile.id,10);
      const admin = profile.telegram_id || 'site:' + profile.id;
      const queued = await rpc<number | null>('portal_queue_selected_announcement',{p_id:id,p_admin:admin,p_body:message,p_usernames:audience});
      if (queued === null) {
        const [status] = await rpc<unknown[]>('portal_announcement_status',{p_admin:admin,p_id:id});
        if (!status) throw new PortalError(409,'این درخواست قبلاً ثبت شده است.');
        return reply({id,status});
      }
      return reply({id,queued,unlinked:audience.length-queued});
    }
    case 'announcement:status': {
      const [status] = await rpc<unknown[]>('portal_announcement_status',{p_admin:profile.telegram_id || 'site:' + profile.id,p_id:data.requireId(body)});
      if (!status) throw new PortalError(404,'وضعیت این اطلاع‌رسانی در دسترس نیست.');
      return reply({status});
    }
    case 'dashboard:entered':
      try {
        await limit('control-center-entry:'+profile.id,12);
        await telegram('sendMessage',{chat_id:ownerTelegram,text:'وارد داشبورد مدیریت جامع IEAUM شدید.',protect_content:true});
      } catch {
        // Opening the dashboard is independent of Telegram delivery.
      }
      return reply({ok:true});
    case 'usage': return reply(await data.serviceUsage(body.range));
    case 'usage:time': return reply(await data.serviceTimeUsage(body.range));
    case 'jetons:recipients':
      await limit('control-center-jeton-search:'+profile.id,40);
      return reply(await data.jetonRecipients(body.search,undefined,includeNumbers));
    case 'jetons:grant':
    case 'jetons:debit':
      if (typeof body.requestId !== 'string' || !uuidPattern.test(body.requestId)) {
        throw new PortalError(422,'شناسهٔ درخواست معتبر نیست.');
      }
      return reply(await grantJetons(owner ? ownerTelegram : profile.id,data.requireId(body),body.amount,'site',body.requestId,action==='jetons:debit'?'remove':'add',!owner));
    case 'overview': return reply(await data.overview(body.range));
    case 'overview:activities': return reply(await data.recentActivities(body.range));
    case 'home:read': return reply({ content:await loadHomeContent() });
    case 'home:save': return saveHomeContent(profile.id, body.content);
    case 'contacts:read': return reply({ content:await loadContactContent() });
    case 'contacts:save': return saveContactContent(profile.id, body.content);
    case 'comments': return reply(await data.comments(body));
    case 'comment:reply':
    case 'comment:delete': return moderateComment(profile.id,{ ...body, action: action.slice(8) });
    case 'accounts': return reply(await data.accountRows(body,false,includeNumbers));
    case 'account:student': return reply(await studentAccountDetail(data.requireId(body), profile.id, includeNumbers));
    case 'account:student-edit':
    case 'account:student-purge': {
      if (!owner) throw new PortalError(403,'ویرایش و حذف دائمی حساب فقط در اختیار مالک IEAUM است.');
      const id = data.requireId(body);
      if (id === profile.id) throw new PortalError(403,'حساب مالک قابل تغییر نیست.');
      await limit('control-center-account:' + profile.id,24);
      return reply(action==='account:student-edit' ? await editStudentAccount(id,profile.id,body) : await purgeStudentAccount(id,profile.id,body));
    }
    case 'account-reviews': return reply(await data.accountRows(body,true,includeNumbers));
    case 'account:enable':
    case 'account:disable': {
      const id = data.requireId(body);
      const reason = field(body,'reason').trim();
      if (id === profile.id || reason.length > 600 || (action === 'account:disable' && !reason)) {
        throw new PortalError(422,'حساب و علت تغییر را بررسی کنید.');
      }
      await limit('control-center-account:' + profile.id,24);
      return reply(await changeAccountAccess(ownerTelegram,id,action==='account:enable'?'enable':'disable',reason));
    }
    case 'review:approve':
    case 'review:reject': {
      const id = data.requireId(body);
      if (id === profile.id) throw new PortalError(403,'درخواست مالک از این صفحه قابل تغییر نیست.');
      await limit('control-center-review:' + profile.id,30);
      const result = await reviewAccountApplication(id,action==='review:approve'?'approve':'reject');
      if (!result.decided) throw new PortalError(409,result.status);
      return reply({ status:result.status, delivery:result.delivery });
    }
    case 'presentations': return reply(await data.presentations(body));
    case 'presentation:enable':
    case 'presentation:disable':
    case 'presentation:delete': return moderatePresentation(profile.id,{ ...body, action:action.slice(13) });
    case 'presentation:participants':
    case 'presentation:attendance':
    case 'presentation:remove': {
      await limit('erae-moderate-players:' + profile.id,100);
      const roster = await controlCenterPresentationRoster(data.requireId(body),action==='presentation:remove'?body:undefined);
      if (action !== 'presentation:attendance') return reply(includeNumbers ? roster : {
        ...roster, participants: roster.participants.map(({ studentNumber: _number, ...row }) => row),
      });
      const rows = roster.participants.map(row => [
        ...(includeNumbers ? [row.studentNumber ?? ''] : []),row.name,row.seconds??'',attendanceStatus(row.active),attendanceAccountStatus(row.accountStatus),
      ]);
      return new Response(csvText([[...(includeNumbers ? ['شمارهٔ دانشجویی'] : []),'نام','مدت حضور (ثانیه)','وضعیت','حساب در پلتفرم'],...rows]),{
        headers:{'Content-Type':'text/csv; charset=utf-8','Content-Disposition':'attachment; filename="erae-tori-attendance.csv"','Referrer-Policy':'no-referrer'},
      });
    }
    case 'departures': return reply(await data.departures(body));
    case 'andaz:report':
      await limit('site-andaz-report:' + profile.id,100);
      return andazReport(body,true,includeNumbers);
    case 'talent': return reply(await data.talent(body));
    case 'talent:topics': return reply({topics:await publishedTalentTopics()});
    case 'talent:topic-add':
      await limit('control-center-talent-topics:'+profile.id,24);
      await addTalentTopic(body);
      return reply({ok:true});
    case 'notes:read': {
      const url = await readNotesLink();
      return reply({ configured:Boolean(url), privateInvite:Boolean(url && /t\.me\/(?:\+|joinchat\/)/.test(url)) });
    }
    case 'notes:save': {
      const url = body.url === null ? null : validNotesLink(field(body,'url').trim());
      if (body.url !== null && !url) throw new PortalError(422,'نشانی لینک گروه معتبر نیست.');
      await limit('notes-link:' + ownerTelegram,15);
      if (!(await storeNotesLink(url)).length) throw new PortalError(503,'تنظیمات جزوه‌خونه آماده نیست.');
      return reply({ configured:Boolean(url), privateInvite:Boolean(url && /t\.me\/(?:\+|joinchat\/)/.test(url)) });
    }
    case 'menchak': return reply(await data.menchak(body));
    case 'menchak:results': return reply(await data.menchakResults(body));
    case 'menchak:ranking': return reply({ ranking:await rpc('portal_uniludo_leaderboard',{
      p_profile:profile.id,p_sort:['points','wins','games'].includes(String(body.sort))?body.sort:'points',
    }) });
    case 'telegram': return reply(await data.telegramStatus());
    case 'telegram:channels': return reply(await data.channels(body));
    case 'telegram:announcements': return reply(await data.announcements(body));
    case 'telegram:delivery': {
      const [delivery] = await rpc<unknown[]>('portal_announcement_status',{p_admin:ownerTelegram,p_id:data.requireId(body)});
      return reply({ delivery:delivery??null });
    }
    case 'health':
      await limit('control-center-health:' + profile.id,35);
      return reply(await data.serviceHealth(body.service));
    default: throw new PortalError(404,'این عملیات در داشبورد تعریف نشده است.');
  }
}
