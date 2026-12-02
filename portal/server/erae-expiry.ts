import { query, reply, rpc, write } from './portal-store.js';
import { telegram } from './telegram-delivery.js';

type Notice = { room_id: string; expires_at: string; owner_id: string; title: string; kind: 'warning' | 'deleted' };

export async function deliverPresentationExpiry(request: Request) {
  const key = /^Bearer ([a-f0-9-]{72})$/.exec(request.headers.get('authorization') ?? '')?.[1];
  if (request.method !== 'POST' || !key || !await rpc<boolean>('portal_valid_week_worker', { p_key: key }).catch(() => false)) {
    return reply({ error: 'Unauthorized' }, 401);
  }
  const notices = await rpc<Notice[]>('erae_claim_expiry_notices', {});
  const results = await Promise.allSettled(notices.map(async notice => {
    const warning = notice.kind === 'warning';
    const [owner] = await query<{ telegram_id: string | null }[]>('portal_profiles', {
      id: 'eq.' + notice.owner_id, active: 'eq.true', select: 'telegram_id', limit: '1',
    });
    const current = !warning || (await query<{ id: string }[]>('erae_rooms', {
      id: 'eq.' + notice.room_id, expires_at: 'eq.' + notice.expires_at, select: 'id', limit: '1',
    })).length > 0;
    if (owner?.telegram_id && current) await telegram('sendMessage', {
      chat_id: owner.telegram_id,
      text: warning
        ? `ارائهٔ «${notice.title}» تا ۳ ساعت آینده به‌صورت خودکار حذف می‌شود.\n\nبرای تمدید زمان نگهداری به‌مدت ۳ روز، از دکمهٔ زیر وارد مدیریت ارائه شوید.`
        : `ارائهٔ «${notice.title}» به‌صورت خودکار حذف شد.`,
      ...(warning ? { reply_markup: { inline_keyboard: [[{
        text: 'مدیریت و تمدید ارائه', url: 'https://ieaum.ir/erae-tori/?edit=' + notice.room_id,
      }]] } } : {}),
    });
    await write('erae_expiry_notices', 'PATCH', { sent: true }, {
      room_id: 'eq.' + notice.room_id, expires_at: 'eq.' + notice.expires_at, kind: 'eq.' + notice.kind,
    });
    return Boolean(owner?.telegram_id && current);
  }));
  return reply({ sent: results.filter(result => result.status === 'fulfilled' && result.value).length });
}
