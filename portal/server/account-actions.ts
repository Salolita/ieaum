import { persianName } from './account-names.js';
import { botAllowed, botGrants } from './admin-grants.js';
import { admins, reviewStatusText, type ReviewCallback } from './account-review.js';
import { field, PortalError, query, rpc, uuidPattern, write } from './portal-store.js';
import { telegram } from './telegram-delivery.js';
import { jalaliDateLabel } from '../client/utils/jalali.js';
import { jetonGrantLabel } from '../jetons.js';
import { managementOwner } from './presence.js';

const protectedAdmins = () => [...new Set([managementOwner().telegram,...admins()])];

export const profileLabel = 'نمایه من';
export const statusLabel = 'وضعیت حساب و اتصال تلگرام';
export const resetLabel = 'فراموشی رمز عبور';
export const withdrawalLabel = 'حذف حساب';
const reasons = { disable: 'علت غیرفعال‌سازی حساب را در پاسخ به همین پیام بنویسید.',
  purge: 'علت حذف دائمی حساب را در پاسخ به همین پیام بنویسید.',
  withdraw: 'علت درخواست حذف حسابتان را در پاسخ به همین پیام بنویسید.' };
const operationLabels = { disable: 'غیرفعال‌سازی', enable: 'فعال‌سازی', purge: 'حذف دائمی', withdraw: 'درخواست حذف' };
type Operation = keyof typeof operationLabels;
type ReasonOperation = keyof typeof reasons;

export interface AccountDetails {
  id: string; username: string; first_name: string; last_name: string; role: 'student' | 'teacher';
  active: boolean; review_status: keyof typeof reviewStatusText; approved_at: string | null;
  telegram_id: string | null; former_telegram_id: string | null; phone: string | null; birth_date: string | null; student_number: string | null; course_name: string | null;
}
interface ActionRequest { id: string; actor_chat: string; profile_id: string; operation: Operation; reason: string }
const profileFields = 'id,username,first_name,last_name,role,active,review_status,approved_at,telegram_id,former_telegram_id,phone,birth_date,student_number,course_name';
const actionFields = 'id,actor_chat,profile_id,operation,reason';
const formatter = new Intl.DateTimeFormat('fa-IR-u-ca-persian', { timeZone: 'Asia/Tehran', dateStyle: 'long' });
const dateText = (date: string) => formatter.format(new Date(date));
const fullName = (account: AccountDetails) => `${account.first_name} ${account.last_name} (${account.username})`;
const send = (chat: string, text: string, reply_markup?: object) => telegram('sendMessage', { chat_id: chat, text, reply_markup, protect_content: true });
const asMessageId = (value: unknown) => typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : undefined;
const messageIdFrom = (value: string | undefined) => /^\d{1,16}$/.test(value ?? '') ? asMessageId(Number(value)) : undefined;
const noButtons = { inline_keyboard: [] };
const refreshButtons = (id: string) => ({ inline_keyboard: [[{ text: 'نمایش گزینه‌های حساب', callback_data: `acct:refresh:${id}` }]] });

function editCard(chat: string, messageId: number | undefined, text: string, reply_markup: object = noButtons) {
  if (!messageId) return Promise.resolve();
  return telegram('editMessageText', { chat_id: chat, message_id: messageId, text, reply_markup }).catch(() => {});
}

function managementButtons(account: AccountDetails) {
  const operation = account.active ? 'disable' : 'enable';
  return { inline_keyboard: [[{ text: operationLabels[operation], callback_data: `acct:${operation}:${account.id}` },
    { text: 'حذف دائمی', callback_data: `acct:purge:${account.id}` }],
    [{ text: 'لغو', callback_data: `acct:close:${account.id}` }]] };
}

export async function accountForChat(chat: string) {
  const [account] = await query<AccountDetails[]>('portal_profiles', { telegram_id: `eq.${chat}`, select: profileFields, limit: '1' });
  return account;
}

async function accountById(id: string) {
  const [account] = await query<AccountDetails[]>('portal_profiles', { id: `eq.${id}`, select: profileFields, limit: '1' });
  return account;
}

export async function changeAccountAccess(actor: string, id: string, action: 'enable' | 'disable', reason: string) {
  const target = await accountById(id);
  if (!target || target.review_status !== 'approved') throw new PortalError(409, 'این حساب از این بخش قابل تغییر نیست.');
  const protectedChats = [...new Set([actor, ...protectedAdmins()])];
  if ([target.telegram_id, target.former_telegram_id].some(chat => chat && protectedChats.includes(chat))) {
    throw new PortalError(403, 'حساب مدیر از این بخش قابل تغییر نیست.');
  }
  if (target.active === (action === 'enable')) return { outcome: 'unchanged', delivery: 'not-applicable' };
  await write('portal_account_actions', 'DELETE', undefined, {
    actor_chat: `eq.${actor}`, profile_id: `eq.${id}`, operation: `eq.${action}`, expires_at: `lte.${new Date().toISOString()}`,
  });
  const [task] = await write<{ id: string }[]>('portal_account_actions', 'POST', {
    actor_chat: actor, profile_id: id, operation: action, reason,
    expires_at: new Date(Date.now() + 60_000).toISOString(),
  }, { select: 'id' });
  if (!task) throw new PortalError(409, 'ثبت تغییر انجام نشد.');
  const outcome = await rpc<string>('portal_decide_account_action', { p_request: task.id, p_accept: true, p_protected: protectedChats });
  if (outcome !== action) throw new PortalError(409, 'وضعیت حساب تغییر کرده است. فهرست را تازه‌سازی کنید.');
  const delivery = target.telegram_id ? await send(target.telegram_id, action === 'enable'
    ? 'حساب شما فعال شد. می‌توانید دوباره وارد شوید.' : `حساب شما غیرفعال شد.\nعلت: ${reason}`).then(() => 'sent', () => 'failed') : 'unlinked';
  return { outcome, delivery };
}

export function statusMessage(account: AccountDetails, includeTelegram = true) {
  if (!account.active) return account.review_status === 'approved' ? 'حساب در حال حاضر غیرفعال است.' : reviewStatusText[account.review_status];
  const identity = includeTelegram ? 'حساب شما با آیدی عددی ('+account.telegram_id+')' : 'حساب شما';
  return account.approved_at
    ? `${identity} توسط مدیر در تاریخ (${dateText(account.approved_at)}) تأیید شده است، می‌توانید از سرویس‌ها استفاده نمایید.`
    : `${identity} تأیید شده است و می‌توانید از سرویس‌ها استفاده نمایید. تاریخ تأیید این حساب در سوابق قبلی ثبت نشده است.`;
}

export async function showProfile(chat: string, account: AccountDetails, editUrl: string) {
  const details = [profileLabel, `نام و نام خانوادگی: ${account.first_name} ${account.last_name}`, `نام کاربری: ${account.username}`,
    `نوع حساب: ${account.role === 'student' ? 'دانشجو' : 'استاد'}`, `شمارهٔ تماس: ${account.phone ?? 'ثبت نشده'}`,
    `تاریخ تولد (شمسی): ${jalaliDateLabel(account.birth_date) ?? 'ثبت نشده'}`,
    account.role === 'student' ? `شمارهٔ دانشجویی: ${account.student_number ?? 'ثبت نشده'}` : `نام درس: ${account.course_name ?? 'ثبت نشده'}`,
    'رمز عبور: فقط قابل تغییر', statusMessage(account,false)];
  const items = [{ text: statusLabel, callback_data: 'acct:status' }];
  const profileText = details.join('\n') + '\nشناسهٔ عددی تلگرام: ';
  await telegram('sendMessage', {chat_id:chat, text:profileText+chat, protect_content:true,
    entities:[{type:'code',offset:profileText.length,length:chat.length}], reply_markup:{inline_keyboard: [
    ...(account.active ? [[{ text: 'ویرایش اطلاعات حساب', web_app: { url: editUrl } }, { text: withdrawalLabel, callback_data: 'acct:withdraw' }]] : []),
    items,
    [{text:'کپی شناسهٔ عددی',copy_text:{text:chat}}],
    ...(account.active ? [[{ text: resetLabel, callback_data: 'acct:reset' }]] : []),
    ...(account.active && (chat===managementOwner().telegram || (await botGrants(chat)).some(right=>right.startsWith('jetons'))) ? [[{text:jetonGrantLabel,callback_data:'jeton:open'}]] : []),
  ] } });
}

export async function manageAccountRow(chat: string, id: string) {
  if (!uuidPattern.test(id) || !await botAllowed(chat,'accountEdit',admins().includes(chat))) return;
  const account = await accountById(id);
  if (!account) return send(chat, 'این حساب دیگر وجود ندارد. فهرست حساب‌ها را دوباره باز کنید.');
  if (account.telegram_id && admins().includes(account.telegram_id)) return send(chat, 'حساب مدیر از این منو قابل تغییر نیست.');
  await send(chat, `مدیریت حساب ${fullName(account)}`, managementButtons(account));
}

async function queueAction(chat: string, target: AccountDetails, operation: Operation, reason: string, source?: number) {
  const relevant = { actor_chat: `eq.${chat}`, profile_id: `eq.${target.id}`, operation: `eq.${operation}` };
  await write('portal_account_actions', 'DELETE', undefined, { ...relevant, expires_at: `lte.${new Date().toISOString()}` });
  const [existing] = await query<ActionRequest[]>('portal_account_actions', { ...relevant, select: actionFields, limit: '1' });
  const [created] = existing ? [existing] : await write<ActionRequest[]>('portal_account_actions', 'POST', {
    actor_chat: chat, profile_id: target.id, operation, reason,
    expires_at: new Date(Date.now() + (operation === 'withdraw' ? 7 * 86_400_000 : 900_000)).toISOString(),
  }, { select: actionFields });
  const message = `${operationLabels[operation]} حساب ${fullName(target)}${created.reason ? `\nعلت: ${created.reason}` : ''}`
    + (operation === 'purge' ? '\nحساب و داده‌های وابستهٔ آن برای همیشه حذف می‌شوند.' : '');
  const context = source ? `:${source}` : '';
  const keyboard = { inline_keyboard: [[{ text: operation === 'purge' ? 'تأیید حذف دائمی' : 'تأیید', callback_data: `acct:yes:${created.id}${context}` },
    { text: 'لغو', callback_data: `acct:no:${created.id}${context}` }]] };
  if (operation !== 'withdraw') { await send(chat, message, keyboard); return; }
  const deliveries = await Promise.allSettled(admins().map((admin) => send(admin, message, keyboard)));
  await send(chat, deliveries.some((delivery) => delivery.status === 'fulfilled')
    ? 'درخواست ثبت شد و در انتظار بررسی است.' : 'درخواست ثبت شد، اما اعلان به مدیر نرسید. بعداً دوباره درخواست را باز کنید.');
}

function reasonPrompt(operation: ReasonOperation, id: string, source?: number) {
  return `${reasons[operation]}\n${id}${source ? `:${source}` : ''}`;
}

export async function handleAccountReason(chat: string, prompt: string | undefined, text: string) {
  if (!prompt) return false;
  const [label, context, extra] = prompt.split('\n');
  const [id, sourceId] = context?.split(':') ?? [];
  const operation = (Object.keys(reasons) as ReasonOperation[]).find((key) => reasons[key] === label);
  if (!operation || extra || !uuidPattern.test(id ?? '')) return false;
  const target = await accountById(id);
  if (!target || (target.telegram_id && admins().includes(target.telegram_id))
    || (operation === 'withdraw' ? !target.active || target.telegram_id !== chat : !await botAllowed(chat,'accountEdit',admins().includes(chat)))) {
    await send(chat, 'این درخواست معتبر نیست.'); return true;
  }
  const source = operation === 'withdraw' ? undefined : messageIdFrom(sourceId);
  if (!text || text.length > 600) await send(chat, reasonPrompt(operation, id, source), { force_reply: true, selective: true });
  else {
    await queueAction(chat, target, operation, text, source);
    await editCard(chat, source, `${operationLabels[operation]} حساب ${fullName(target)} در انتظار تأیید است.`, refreshButtons(target.id));
  }
  return true;
}

export async function handleAccountCallback(callback: ReviewCallback, refresh: (chat: string, hasAccount: boolean) => Promise<void>, reset: (chat: string) => Promise<void>) {
  const privateChat = callback.message?.chat;
  if (privateChat?.type !== 'private' || !privateChat.id || privateChat.id !== callback.from?.id || typeof callback.id !== 'string') return;
  const chat = String(privateChat.id);
  const answer = (text: string) => telegram('answerCallbackQuery', { callback_query_id: callback.id, text });
  const [, operation, id, sourceId] = callback.data?.split(':') ?? [];
  const messageId = asMessageId(callback.message?.message_id);
  const isAdmin = await botAllowed(chat,'accountEdit',admins().includes(chat));
  if (operation === 'status' || operation === 'withdraw' || operation === 'reset') {
    const account = await accountForChat(chat);
    if (!account) return answer('حساب متصل پیدا نشد.');
    await answer('');
    if (operation === 'status') await send(chat, statusMessage(account));
    else if (operation === 'reset') await reset(chat);
    else if (account.active && !admins().includes(chat)) await send(chat, reasonPrompt('withdraw', account.id), { force_reply: true, selective: true });
    else await send(chat, 'این حساب امکان ارسال درخواست حذف ندارد.');
    return;
  }

  if (!uuidPattern.test(id ?? '')) return answer('درخواست معتبر نیست.');
  if (operation === 'close') {
    if (!isAdmin) return answer('اجازهٔ انجام این کار را ندارید.');
    const status = 'مدیریت حساب لغو شد.';
    await Promise.all([answer(status), editCard(chat, messageId, status)]);
    return;
  }
  if (operation === 'yes' || operation === 'no') {
    if (!isAdmin) return answer('اجازهٔ بررسی این درخواست را ندارید.');
    const [task] = await query<ActionRequest[]>('portal_account_actions', { id: `eq.${id}`, expires_at: `gt.${new Date().toISOString()}`, select: actionFields });
    if (!task) {
      const status = 'این درخواست قبلاً بررسی شده یا مهلتش گذشته است.';
      await Promise.all([answer(status), editCard(chat, messageId, status)]);
      return;
    }
    if (task.operation !== 'withdraw' && task.actor_chat !== chat) return answer('اجازهٔ بررسی این درخواست را ندارید.');
    const target = await accountById(task.profile_id);
    const outcome = await rpc<string>('portal_decide_account_action', { p_request: id, p_accept: operation === 'yes', p_protected: protectedAdmins() });
    if (outcome === 'gone' || outcome === 'protected') {
      const status = 'درخواست دیگر قابل انجام نیست.';
      await Promise.all([answer(status), editCard(chat, messageId, status)]);
      return;
    }
    const recipient = task.operation === 'withdraw' ? task.actor_chat
      : target?.telegram_id ?? (task.operation === 'purge' ? target?.former_telegram_id : null);
    const notice = outcome === 'purge' ? `حساب شما به‌طور کامل حذف شد.\nعلت: ${task.reason}\nبرای ساخت حساب جدید، از منوی ربات اقدام کنید.`
      : outcome === 'disable' ? `حساب شما غیرفعال شد.\nعلت: ${task.reason}`
        : outcome === 'enable' ? 'حساب شما فعال شد. می‌توانید دوباره وارد شوید.'
          : outcome === 'withdraw' ? 'درخواست حذف تأیید شد. حسابتان غیرفعال و اتصال آن به ربات قطع شد.'
            : task.operation === 'withdraw' ? 'مدیر درخواست حذف حسابتان را لغو کرد.' : '';
    const status = outcome === 'cancelled' ? 'درخواست لغو شد.' : outcome === 'purge' ? 'حساب برای همیشه حذف شد.'
      : outcome === 'enable' ? 'حساب فعال شد.' : 'حساب غیرفعال شد.';
    const source = task.operation !== 'withdraw' ? messageIdFrom(sourceId) : undefined;
    const updates = [answer(status), editCard(chat, messageId, `${status}${target ? `\n${fullName(target)}` : ''}`)];
    if (source && source !== messageId) {
      if (outcome === 'purge') updates.push(editCard(chat, source, `${status}${target ? `\n${fullName(target)}` : ''}`));
      else if (target) {
        const account = { ...target, active: outcome === 'enable' || (outcome === 'cancelled' && target.active) };
        updates.push(editCard(chat, source, `مدیریت حساب ${fullName(account)}\n${status}`, managementButtons(account)));
      }
    }
    await Promise.allSettled(updates);
    if (recipient && notice) {
      const [delivery] = await Promise.allSettled([send(recipient, notice)]);
      if (delivery.status === 'rejected') await send(chat, 'تغییر حساب ثبت شد، اما پیام به کاربر نرسید.');
      if (outcome === 'purge' || outcome === 'withdraw' || outcome === 'disable' || outcome === 'enable') {
        const current = await accountForChat(recipient).catch(() => undefined);
        await refresh(recipient, Boolean(current)).catch(() => {});
      }
    }
    return;
  }

  if (!isAdmin || (operation !== 'disable' && operation !== 'purge' && operation !== 'enable' && operation !== 'refresh')) return answer('اجازهٔ انجام این کار را ندارید.');
  const target = await accountById(id);
  if (!target || (target.telegram_id && admins().includes(target.telegram_id))) {
    const status = target ? 'این حساب قابل تغییر نیست.' : 'این حساب دیگر وجود ندارد.';
    await Promise.all([answer(status), editCard(chat, messageId, status)]);
    return;
  }
  await answer('');
  if (operation === 'refresh' || (operation === 'enable' && target.active) || (operation === 'disable' && !target.active)) {
    await editCard(chat, messageId, `مدیریت حساب ${fullName(target)}`, managementButtons(target));
  } else if (operation === 'enable') {
    await queueAction(chat, target, operation, '', messageId);
    await editCard(chat, messageId, `فعال‌سازی حساب ${fullName(target)} در انتظار تأیید است.`, refreshButtons(target.id));
  } else {
    await send(chat, reasonPrompt(operation, target.id, messageId), { force_reply: true, selective: true });
    await editCard(chat, messageId, `${operationLabels[operation]} حساب ${fullName(target)} در انتظار ثبت علت است.`, refreshButtons(id));
  }
}

const protectedStudent = (target: AccountDetails) => target.username === managementOwner().username ||
  [target.telegram_id, target.former_telegram_id].some(chat => chat !== null && protectedAdmins().includes(chat));

async function managedStudent(id: string) {
  const account = await accountById(id);
  if (!account || account.role !== 'student') throw new PortalError(404,'حساب دانشجو پیدا نشد.');
  return account;
}

export async function studentAccountDetail(id: string, actor: string, includeNumber: boolean) {
  const target = await managedStudent(id);
  return {student:{username:target.username,firstName:target.first_name,lastName:target.last_name,
    studentNumber:includeNumber ? target.student_number : undefined,active:target.active,linked:target.telegram_id !== null,
    approvedAt:target.approved_at,approved:target.review_status==='approved',
    manageable:id!==actor && target.review_status==='approved' && !protectedStudent(target)}};
}

export async function editStudentAccount(id: string, actor: string, body: Record<string,unknown>) {
  const target = await managedStudent(id);
  if (id === actor || target.review_status !== 'approved' || protectedStudent(target)) throw new PortalError(403,'این حساب قابل ویرایش نیست.');
  const first = persianName(field(body,'firstName'),'نام','firstName');
  const last = persianName(field(body,'lastName'),'نام خانوادگی','lastName');
  if (field(body,'expectedFirstName') !== target.first_name || field(body,'expectedLastName') !== target.last_name) {
    throw new PortalError(409,'اطلاعات حساب تغییر کرده است. پنجره را ببندید و دوباره باز کنید.');
  }
  const [changed] = await write<{id:string}[]>('portal_profiles','PATCH',{
    first_name:first,last_name:last,
  },{
    id:'eq.'+id, role:'eq.student', review_status:'eq.approved', first_name:'eq.'+target.first_name,last_name:'eq.'+target.last_name,
    telegram_id:target.telegram_id?'eq.'+target.telegram_id:'is.null',
    former_telegram_id:target.former_telegram_id?'eq.'+target.former_telegram_id:'is.null', select:'id',
  });
  if (!changed) throw new PortalError(409,'اطلاعات حساب تغییر کرده است. پنجره را ببندید و دوباره باز کنید.');
  return studentAccountDetail(id,actor,true);
}

export async function purgeStudentAccount(id: string, actor: string, body: Record<string,unknown>) {
  const target = await managedStudent(id);
  if (id === actor || target.review_status !== 'approved' || protectedStudent(target)) throw new PortalError(403,'حذف این حساب مجاز نیست.');
  if (field(body,'confirmUsername').trim() !== target.username) throw new PortalError(422,'نام کاربری همین دانشجو را برای تأیید وارد کنید.');
  const state = await rpc<string>('portal_purge_student_account',{
    p_id:id,p_actor:actor,p_confirm:target.username,p_protected:protectedAdmins(),p_owner_username:managementOwner().username,
  });
  if (state==='playing') throw new PortalError(409,'دانشجو در یک بازی فعال است. پس از پایان بازی دوباره اقدام کنید.');
  if (state!=='purged') throw new PortalError(409,'وضعیت حساب تغییر کرده است. پنجره را دوباره باز کنید.');
  return {outcome:'purged'};
}
