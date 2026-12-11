import { botAllowed, grantsForSite } from './admin-grants.js';
import { hasSitePermission } from '../admin-permissions.js';
import { availableRoom } from './erae-owner.js';
import { currentProfile, limit, PortalError, query, reply, uuidPattern, write } from './portal-store.js';
import { ownerAccount, ownerTelegram, presenceDay, presenceSettings } from './presence.js';
import { telegram, TelegramDeliveryError } from './telegram-delivery.js';
import { quizManager } from './portal-quizzes.js';
import { andazReport } from './andaz-report.js';

export const presenceMenuLabel = 'اعلان خروج از جلسه';

export async function presenceMenu(chat: string, messageId?: number) {
  if (!await botAllowed(chat,'presence',chat===ownerTelegram)) return;
  const setting = await presenceSettings();
  const enabled = setting.active_day === presenceDay();
  const message = {
    chat_id: chat,
    text: `اعلان خروج از جلسه برای امروز ${enabled ? 'فعال' : 'خاموش'} است.\n\nشیوهٔ اطلاع‌رسانی: ${setting.mode === 'telegram' ? 'پیام تلگرام' : 'گزارش سایت'}\nفعال‌سازی تا پایان روز به وقت تهران معتبر است.`,
    reply_markup: { inline_keyboard: [
      [{ text: 'فعال برای امروز', callback_data: 'presence:on' }, { text: 'غیرفعال', callback_data: 'presence:off' }],
      [{ text: 'پیام تلگرام', callback_data: 'presence:telegram' }, { text: 'گزارش سایت', callback_data: 'presence:report' }],
      [{ text: 'مشاهدهٔ گزارش خروج', url: 'https://ieaum.ir/management/?view=report' }],
    ] },
  };
  if (messageId) await telegram('editMessageText', { ...message, message_id: messageId })
    .catch((error) => { if (!(error instanceof TelegramDeliveryError && error.status === 400)) throw error; });
  else await telegram('sendMessage', message);
}

export async function updatePresence(chat: string, action: string, messageId?: number) {
  if (!['on', 'off', 'telegram', 'report'].includes(action) || !await botAllowed(chat,'presence',chat===ownerTelegram)) return;
  await limit('presence-setting:' + chat, 30);
  const values = action === 'on' || action === 'off'
    ? { active_day: action === 'on' ? presenceDay() : null }
    : { mode: action };
  await write('portal_presence_settings', 'PATCH', values, { id: 'eq.1' });
  await presenceMenu(chat, messageId);
}

export async function manageSite(request: Request, body?: Record<string, unknown>) {
  const profile = await currentProfile(request);
  const manager = ownerAccount(profile);
  const params = new URL(request.url).searchParams;
  const grants = manager ? [] : await grantsForSite(profile);
  const scope = params.get('scope');
  const roomsAllowed = hasSitePermission(grants,'legacy.rooms');
  const canManageQuizzes = quizManager(profile) || grants.includes('legacy.quizzes');
  if (!body && scope === 'access') return reply(manager ? {canManage:true,canManageQuizzes} : {
    canManage:false,canManageQuizzes,...(grants.length?{sections:grants.filter(right=>right.startsWith('legacy.'))}:{}),
  });
  const allowed = body ? grants.includes(body.action==='andaz:report'?'legacy.andaz':'legacy.rooms.edit')
    : scope==='rooms' ? roomsAllowed : scope==='report' && grants.includes('legacy.report');
  if (!profile || (!manager && !allowed)) throw new PortalError(403, 'مجوز این بخش را ندارید.');
  if (body) {
    if (body.action === 'andaz:report') {
      await limit('site-andaz-report:' + profile.id, 100);
      return andazReport(body,false,manager || profile.role === 'teacher');
    }
    return moderatePresentation(profile.id, body);
  }
  const page = Number(params.get('page') ?? 1);
  if (!Number.isInteger(page) || page < 1 || page > 1000) throw new PortalError(422, 'شمارهٔ صفحه معتبر نیست.');
  if (scope === 'report') {
    const day = params.get('day') ?? presenceDay();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(Date.parse(day)) ||
        new Date(day).toISOString().slice(0, 10) !== day) throw new PortalError(422, 'تاریخ گزارش معتبر نیست.');
    const rows = await query('portal_presence_events', {
      day: 'eq.' + day, mode: 'eq.report', select: 'service,session_title,attendee_name,created_at',
      limit: '26', offset: String((page - 1) * 25), order: 'created_at.desc,id.desc',
    }) as unknown[];
    return reply({ rows: rows.slice(0, 25), more: rows.length > 25 && page < 1000, day });
  }
  if (scope !== 'rooms') throw new PortalError(404, 'این بخش در دسترس نیست.');
  const rooms = await query('erae_rooms', {
    ...availableRoom(), select: 'id,title,published,moderation_disabled,owner:portal_profiles(first_name,last_name)',
    limit: '26', offset: String((page - 1) * 25), order: 'created_at.desc,id.desc',
  }) as unknown[];
  return reply({ rooms: rooms.slice(0, 25), more: rooms.length > 25 && page < 1000 });
}

export async function moderatePresentation(admin: string, body: Record<string, unknown>) {
  const id = typeof body.id === 'string' ? body.id : '';
  if (!uuidPattern.test(id) || !['delete', 'disable', 'enable'].includes(String(body.action))) {
    throw new PortalError(422, 'درخواست مدیریت ارائه معتبر نیست.');
  }
  await limit('site-presentations:' + admin, 50);
  const [room] = body.action === 'delete'
    ? await write<{ id: string }[]>('erae_rooms', 'DELETE', undefined, { id: 'eq.' + id, select: 'id' })
    : await write<{ id: string }[]>('erae_rooms', 'PATCH', { moderation_disabled: body.action === 'disable' },
      { ...availableRoom(), id: 'eq.' + id, select: 'id' });
  if (!room) throw new PortalError(404, 'ارائه دیگر در دسترس نیست.');
  return reply({ ok: true });
}
