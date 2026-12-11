import { siteAllowed } from '../server/admin-grants.js';
import { createHmac } from 'node:crypto';
import { currentProfile, digest, equalSecret, field, limit, PortalError, query, readBody, reply, rpc, setting, studentNumber, supabase, token, tokenPattern, uuidPattern, write } from '../server/portal-store.js';
import { maxImageBytes, maxPages, ranking, readQuestions, timeline, visibleStep, type Player, type RoomState } from '../client/utils/erae-model.js';
import { availableRoom, deletePresentation, editPresentation, expiration, ownedPresentations, retention } from '../server/erae-owner.js';
import { ownerAccount, recordDeparture } from '../server/presence.js';
import { automationReady } from '../server/weekly-worker.js';
import { deliverPresentationExpiry } from '../server/erae-expiry.js';
import type { Attendee, ManagedAttendee } from '../client/utils/erae-attendance.js';

interface Room {
  id: string; owner_id: string; join_code: string; admin_digest: string; title: string; caption: string;
  page_count: number; published: boolean; moderation_disabled: boolean; revision: number; body: RoomState;
}
const fail = (status: number, message: string): never => { throw new PortalError(status, message); };
const roomFields = 'id,owner_id,join_code,admin_digest,title,caption,page_count,published,moderation_disabled,revision,body';
const runId = (room: Room) => room.body.runKey ? digest(room.body.runKey).slice(0, 32) : 'initial';
const roomInfo = (room: Room) => ({
  title: room.title, caption: room.caption, pageCount: room.page_count, studentEntry: true, runId: runId(room),
});
function assertRun(current: Room, loaded: Room, requested?: unknown) {
  if (runId(current) !== runId(loaded) || (requested !== undefined && requested !== runId(current))) {
    return fail(409, 'اجرا بازنشانی شده است. دوباره اقدام کنید.');
  }
}
const playerFor = (room: Room, key: string): Player | undefined => Object.hasOwn(room.body.players, key) ? room.body.players[key] : undefined;
const inProgress = (room: Room) => room.body.position >= 0
  && room.body.position < timeline(room.page_count, room.body.questions).length - 1;

async function attendancePulse(room: Room, playerKey: string, number: string | null = null) {
  await rpc('erae_attendance_pulse', {
    p_room: room.id, p_run: runId(room), p_run_key: room.body.runKey ?? null, p_player: playerKey, p_number: number,
  }).catch(() => undefined);
}

async function roster(room: Room) {
  const run = runId(room);
  const players = new Map(Object.entries(room.body.players).map(([key, player]) => [player.studentKey ?? key, {
    id: digest(key), name: player.name, answered: Object.keys(player.answers).length,
  }]));
  const people = new Map<string, Attendee & { studentNumber: string | null }>();
  const cutoff = Date.now() - 20_000;
  const activeRun = inProgress(room) && !room.moderation_disabled;
  for (let offset = 0; ; offset += 500) {
    const observed = await query<{ run_id: string; student_key: string; student_number: string | null; name: string;
      active_since: string | null; seconds: number }[]>('erae_attendance', {
      room_id: 'eq.' + room.id, select: 'run_id,student_key,student_number,name,active_since,seconds',
      order: 'run_id.asc,student_key.asc', limit: '500', offset: String(offset),
    });
    for (const row of observed) {
      const currentPlayer = players.get(row.student_key);
      const prior = people.get(row.student_key);
      const active = row.run_id === run && Boolean(currentPlayer) && activeRun &&
        row.active_since !== null && Date.parse(row.active_since) > cutoff;
      people.set(row.student_key, {
        id: currentPlayer?.id ?? null,
        name: currentPlayer?.name ?? row.name,
        studentNumber: prior?.studentNumber ?? row.student_number,
        seconds: (prior?.seconds ?? 0) + row.seconds,
        active: prior?.active || active,
        answered: currentPlayer?.answered ?? null,
      });
    }
    if (observed.length < 500) break;
  }
  for (const [key, player] of players) {
    if (!people.has(key)) people.set(key, { ...player, studentNumber: null, seconds: null, active: null });
  }
  return { runId: run, participants: [...people.values()].sort((a,b) => a.studentNumber && b.studentNumber
    ? a.studentNumber.length - b.studentNumber.length || a.studentNumber.localeCompare(b.studentNumber)
    : a.studentNumber ? -1 : b.studentNumber ? 1 : a.name.localeCompare(b.name, 'fa')) };
}

function view(room: Room, player?: Player, admin = false) {
  const steps = timeline(room.page_count, room.body.questions);
  const step = visibleStep(room.body, steps, player);
  const question = step.type === 'question' ? room.body.questions[step.index] : undefined;
  return { ...roomInfo(room), revision: room.revision, step, resumeAt: player?.resumeAt,
    stepPosition: step.type === 'waiting' ? -1 : steps.findIndex((item) => item === step),
    ...(question ? { question: { text: question.text, options: question.options }, answer: player?.answers[step.type === 'question' ? step.index : -1] } : {}),
    ...(step.type === 'ranking' ? { ranking: ranking(room.body), questionCount: room.body.questions.length } : {}),
    ...(admin ? { published: room.published, position: room.body.position, total: steps.length, participants: Object.keys(room.body.players).length,
      questions: room.body.questions, lastShownPage: Math.max(0, ...steps.slice(0, room.body.furthest + 1).map((item) => item.type === 'slide' ? item.page : 0)),
      joinCode: room.join_code, answered: step.type === 'question' ? Object.values(room.body.players).filter((p) => p.answers[step.index] !== undefined).length : null } : {}),
  };
}

async function load(filters: Record<string, string>) {
  const [room] = await query<Room[]>('erae_rooms', { ...availableRoom(), ...filters, select: roomFields, limit: '1' });
  return room ?? fail(404, 'ارائه پیدا نشد یا دیگر در دسترس نیست.');
}

async function update(room: Room, change: (room: Room) => Partial<Room>) {
  for (let attempt = 0; attempt < 8; attempt++) {
    if (room.moderation_disabled) return fail(403, 'این ارائه توسط مدیر غیرفعال شده است.');
    const [saved] = await write<Room[]>('erae_rooms', 'PATCH', { ...change(room), revision: room.revision + 1 }, {
      ...availableRoom(), id: `eq.${room.id}`, moderation_disabled: 'eq.false', revision: `eq.${room.revision}`, select: roomFields,
    });
    if (saved) return saved;
    room = await load({ id: `eq.${room.id}` });
  }
  return fail(409, 'وضعیت ارائه تغییر کرد. دوباره تلاش کنید.');
}

async function presentationRoster(room: Room, data?: Record<string, unknown>) {
  if (!data) return roster(room);
  const participantId = field(data, 'participantId');
  if (!/^[a-f0-9]{64}$/.test(participantId) || typeof data.runId !== 'string') return fail(422, 'شرکت‌کننده معتبر نیست.');
  const saved = await update(room, (next) => {
    assertRun(next, room, data.runId);
    const entry = Object.entries(next.body.players).find(([key]) => digest(key) === participantId);
    if (!entry) return fail(404, 'این شرکت‌کننده دیگر در فهرست نیست.');
    const [key, participant] = entry;
    const removed = next.body.removedPlayers ?? [];
    if (removed.length >= 150) return fail(409, 'سقف حذف شرکت‌کنندگان در این اجرا تکمیل شده است.');
    next.body.removedPlayers = [...removed, participant.studentKey ?? key];
    delete next.body.players[key];
    return { body: next.body };
  });
  return roster(saved);
}

export async function controlCenterPresentationRoster(id: string, data?: Record<string, unknown>) {
  if (!uuidPattern.test(id)) return fail(404, 'ارائه پیدا نشد.');
  const room = await load({ id: 'eq.' + id });
  const result = await presentationRoster(room, data);
  const numbers = [...new Set(result.participants.flatMap(row => {
    const number = studentNumber(row.studentNumber ?? '');
    return /^[0-9]{6,20}$/.test(number) ? [number] : [];
  }))];
  const matched = new Set<string>();
  for (let offset = 0; offset < numbers.length; offset += 100) {
    const students = await query<{student_number: string}[]>('portal_profiles', {
      role: 'eq.student', student_number: 'in.(' + numbers.slice(offset, offset + 100).join(',') + ')',
      select: 'student_number',
    });
    for (const student of students) matched.add(student.student_number);
  }
  return {
    runId: result.runId,
    participants: result.participants.map((row): ManagedAttendee => {
      const number = studentNumber(row.studentNumber ?? '');
      return { ...row, accountStatus: !/^[0-9]{6,20}$/.test(number) ? 'unknown' : matched.has(number) ? 'found' : 'missing' };
    }),
  };
}

async function image(roomId: string, page: number) {
  const [record] = await query<{ jpeg: string }[]>('erae_images', { room_id: `eq.${roomId}`, page: `eq.${page}`, select: 'jpeg' });
  if (!record?.jpeg.startsWith('\\x')) return fail(404, 'تصویر آماده نیست.');
  return new Response(new Uint8Array(Buffer.from(record.jpeg.slice(2), 'hex')), { headers: {
    'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff',
  } });
}

async function upload(request: Request, room: Room, page: number, replaceCover = false, batch = '') {
  if (!Number.isInteger(page) || page < 0 || page > room.page_count) return fail(409, 'اسلاید قابل بارگذاری نیست.');
  if (room.published && !replaceCover && !batch) return reply({ ok: true });
  if (request.headers.get('content-type') !== 'image/jpeg' || Number(request.headers.get('content-length')) > maxImageBytes) {
    return fail(413, 'حجم تصویر بیش از حد است یا قالب آن معتبر نیست.');
  }
  const bytes = Buffer.from(await request.arrayBuffer());
  if (bytes.length > maxImageBytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes.at(-2) !== 0xff || bytes.at(-1) !== 0xd9) {
    return fail(400, 'تصویر JPEG معتبر نیست.');
  }
  const endpoint = batch ? 'erae_replacement_images?on_conflict=room_id,batch_id,page' : 'erae_images?on_conflict=room_id,page';
  await supabase(`/rest/v1/${endpoint}&select=page`, 'POST', {
    room_id: room.id, page, jpeg: `\\x${bytes.toString('hex')}`, ...(batch ? { batch_id: batch } : {}),
  }, false, undefined, replaceCover || batch ? 'resolution=merge-duplicates' : 'resolution=ignore-duplicates');
  return reply({ ok: true });
}

export default {
  async fetch(request: Request) {
    try {
      const params = new URL(request.url).searchParams;
      const action = params.get('action');
      if (action === 'expiry-worker') return await deliverPresentationExpiry(request);
      const get = request.method === 'GET';
      if (!get && request.method !== 'POST') return fail(405, 'درخواست معتبر نیست.');
      const origin = request.headers.get('origin');
      if (!get && origin !== 'https://ieaum.ir' && origin !== setting('PORTAL_ORIGIN')) return fail(403, 'درخواست معتبر نیست.');
      const key = request.headers.get('authorization')?.match(/^Bearer ([\w-]{32})$/)?.[1] ?? '';
      const roomId = params.get('id') ?? '';
      const joinCode = params.get('s') ?? '';
      const ip = request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || 'unknown';

      if (joinCode) {
        if (!tokenPattern.test(joinCode)) return fail(404, 'لینک ارائه معتبر نیست.');
        const room = await load({ join_code: `eq.${joinCode}`, published: 'eq.true', moderation_disabled: 'eq.false' });
        if (get && action === 'info') return reply(roomInfo(room));
        if (get && action === 'cover') return image(room.id, 0);
        if (!get && action === 'join') {
          await limit(`erae-join:${ip}`, 200);
          const data = await readBody(request, 2000);
          const name = field(data, 'name').trim();
          if (!name || name.length > 60 || /\p{Cc}/u.test(name)) return fail(422, 'نام را تا ۶۰ نویسه وارد کنید.');
          const number = studentNumber(field(data, 'studentNumber'));
          if (!/^[0-9]{6,20}$/.test(number)) return fail(422, 'شمارهٔ دانشجویی را با ۶ تا ۲۰ رقم وارد کنید.');
          const provided = field(data, 'recovery').trim();
          const studentKey = digest(room.id + ':' + number);
          const requestedAccess = field(data, 'attempt');
          const attempt = tokenPattern.test(requestedAccess) ? requestedAccess : token();
          const access = room.body.runKey
            ? createHmac('sha256', room.body.runKey).update(attempt).digest('base64url').slice(0, 32) : attempt;
          const recovery = tokenPattern.test(provided) ? provided : token();
          const playerKey = digest(access);
          let newPlayer = false;
          const saved = await update(room, (next) => {
            assertRun(next, room, data.runId);
            if (next.body.removedPlayers?.some((removed) => removed === studentKey || removed === playerKey)) {
              return fail(403, 'مدیر دسترسی شما به این اجرای ارائه را بسته است.');
            }
            const previous = Object.entries(next.body.players).find(([, p]) => p.studentKey === studentKey);
            if (previous) {
              const [oldKey, player] = previous;
              if (!tokenPattern.test(provided) || !player.recoveryDigest || !equalSecret(digest(provided), player.recoveryDigest)) {
                return fail(409, 'برای ادامهٔ این نشست، کد بازیابی همان ارائه را وارد کنید.');
              }
              if (oldKey === playerKey) return {};
              if (Object.hasOwn(next.body.players, playerKey)) return fail(409, 'دوباره برای ورود اقدام کنید.');
              if ((player.entries ?? 1) >= 3) return fail(403, 'سقف سه ورود با این شمارهٔ دانشجویی در این ارائه تکمیل شده است.');
              player.entries = (player.entries ?? 1) + 1;
              const checkpoint = typeof data.lastSeen === 'number' && Number.isInteger(data.lastSeen) ? data.lastSeen : player.lastSeen;
              if (checkpoint !== undefined && checkpoint >= player.firstPosition
                && checkpoint < next.body.position && checkpoint <= next.body.furthest) player.resumeAt = checkpoint;
              delete next.body.players[oldKey];
              next.body.players[playerKey] = player;
              newPlayer = false;
            } else {
              if (next.body.position >= timeline(next.page_count, next.body.questions).length - 1) return fail(409, 'ارائه به پایان رسیده است.');
              if (Object.hasOwn(next.body.players, playerKey)) return fail(409, 'دوباره برای ورود اقدام کنید.');
              if (Object.keys(next.body.players).length >= 150) return fail(409, 'ظرفیت جلسه تکمیل است.');
              next.body.players[playerKey] = { name, answers: {}, firstPosition: Math.max(0, next.body.position),
                studentKey, recoveryDigest: digest(recovery), entries: 1, lastSeen: next.body.position };
              newPlayer = true;
            }
            return { body: next.body };
          });
          await attendancePulse(saved, playerKey, number);
          return reply({ access, ...(newPlayer ? { recovery } : {}), view: view(saved, playerFor(saved, playerKey)) });
        }
        const playerKey = digest(key);
        const player = key && playerFor(room, playerKey);
        if (!player) return fail(401, 'از لینک شرکت‌کنندگان دوباره وارد شوید.');
        if (!get && action === 'departure') {
          if (room.body.position >= 0 && room.body.position < timeline(room.page_count, room.body.questions).length - 1) {
            await recordDeparture('presentation', room.id + ':' + runId(room), player.studentKey ?? playerKey, player.name, room.title).catch(() => {});
          }
          return reply({ ok: true });
        }
        if (get && action === 'state') {
          if (params.get('pulse') === '1') await attendancePulse(room, playerKey);
          return reply(view(room, player));
        }
        if (get && action === 'image') {
          const step = visibleStep(room.body, timeline(room.page_count, room.body.questions), player);
          if (step.type === 'slide' && String(step.page) === params.get('page')) return image(room.id, step.page);
          return fail(404, 'این اسلاید در حال نمایش نیست.');
        }
        if (!get && action === 'checkpoint') {
          const data = await readBody(request, 2000);
          if (typeof data.position !== 'number' || !Number.isInteger(data.position)) return fail(422, 'مرحله معتبر نیست.');
          const position = data.position;
          await update(room, (next) => {
            const current = playerFor(next, playerKey) ?? fail(401, 'دوباره وارد شوید.');
            const steps = timeline(next.page_count, next.body.questions);
            if (visibleStep(next.body, steps, current) !== steps[position]) return {};
            current.lastSeen = position;
            return { body: next.body };
          });
          return reply({ ok: true });
        }
        if (!get && action === 'resume-next') {
          const data = await readBody(request, 2000);
          const saved = await update(room, (next) => {
            const current = playerFor(next, playerKey) ?? fail(401, 'دوباره وارد شوید.');
            const steps = timeline(next.page_count, next.body.questions);
            const step = visibleStep(next.body, steps, current);
            if (current.resumeAt === undefined || data.position !== current.resumeAt || step !== steps[current.resumeAt]) return {};
            if (step.type === 'question' && current.answers[step.index] === undefined) return fail(409, 'ابتدا به این سؤال پاسخ دهید.');
            current.lastSeen = Math.min(next.body.position, current.resumeAt + 1);
            if (current.resumeAt + 1 >= next.body.position) delete current.resumeAt;
            else current.resumeAt++;
            return { body: next.body };
          });
          return reply(view(saved, playerFor(saved, playerKey)));
        }
        if (!get && action === 'answer') {
          const data = await readBody(request, 2000);
          const saved = await update(room, (next) => {
            const current = playerFor(next, playerKey) ?? fail(401, 'دوباره وارد شوید.');
            const step = visibleStep(next.body, timeline(next.page_count, next.body.questions), current);
            if (step.type !== 'question' || step.index !== data.index) return fail(409, 'این سؤال در حال نمایش نیست.');
            const choice = data.choice;
            if (typeof choice !== 'number' || !Number.isInteger(choice) || choice < 0 || choice >= next.body.questions[step.index].options.length) return fail(422, 'گزینه معتبر نیست.');
            if (current.answers[step.index] !== undefined) return fail(409, 'این پاسخ قبلاً ثبت شده است.');
            current.answers[step.index] = choice;
            current.lastSeen = timeline(next.page_count, next.body.questions).findIndex((item) => item.type === 'question' && item.index === step.index);
            return { body: next.body };
          });
          return reply(view(saved, playerFor(saved, playerKey)));
        }
        return fail(404, 'این بخش در دسترس نیست.');
      }

      const profile = await currentProfile(request) ?? fail(401, 'ابتدا وارد حساب IEAUM شوید.');
      if (get && action === 'list') {
        const [rooms, autoDelete] = await Promise.all([ownedPresentations(profile.id), automationReady()]);
        return reply({ rooms, autoDelete });
      }
      if (!get && action === 'create') {
        await limit(`erae-create:${profile.id}`, 12);
        const data = await readBody(request, 4000);
        const title = field(data, 'title').trim();
        const caption = field(data, 'caption').trim();
        const pageCount = data.pageCount;
        if (!title || title.length > 120 || caption.length > 800 || typeof pageCount !== 'number' || !Number.isInteger(pageCount) || pageCount < 1 || pageCount > maxPages) {
          return fail(422, 'عنوان، کپشن و تعداد اسلایدها را بررسی کنید.');
        }
        const days = retention(data.retention);
        if (days && !await automationReady()) return fail(503, 'حذف خودکار هنوز فعال نشده است. می‌توانید ارائه را بدون زمان حذف بسازید.');
        const code = token();
        const id = await rpc<string | null>('erae_create_room', { p_owner: profile.id, p_title: title, p_caption: caption,
          p_page_count: pageCount, p_join: token(), p_admin: digest(code), p_days: days });
        if (!id) return fail(409, 'حداکثر ۳ ارائه می‌توانید داشته باشید. برای ارائهٔ جدید یکی را حذف کنید.');
        return reply({ id, code }, 201);
      }
      if (!uuidPattern.test(roomId)) return fail(404, 'ارائه پیدا نشد.');
      if (action === 'participants' || action === 'remove-participant') {
        if (get !== (action === 'participants')) return fail(405, 'درخواست معتبر نیست.');
        await limit(`erae-moderate-players:${profile.id}`, 100);
        const room = await load({ id: `eq.${roomId}` });
        if (!(get && room.owner_id===profile.id) && !await siteAllowed(profile,get?'legacy.rooms':'legacy.rooms.edit',ownerAccount(profile))) return fail(403, 'دسترسی به فهرست شرکت‌کنندگان مجاز نیست.');
        const { runId, participants } = await presentationRoster(room, get ? undefined : await readBody(request, 2000));
        const includeNumbers = get && params.get('rosterDetails') === '1' &&
          (ownerAccount(profile) || (room.owner_id === profile.id && profile.role === 'teacher'));
        return reply({ runId, participants: participants.map(({ id, name, seconds, active, answered, studentNumber }) => ({
          id, name, seconds, active, answered, ...(includeNumbers ? { studentNumber } : {}),
        })) });
      }
      const room = await load({ id: `eq.${roomId}`, owner_id: `eq.${profile.id}` });
      if (!get && action === 'delete') return reply({ ok: Boolean((await deletePresentation(profile.id, roomId)).length) });
      if (room.moderation_disabled) return fail(403, 'این ارائه توسط مدیر غیرفعال شده است.');
      if (!get && action === 'extend') {
        await limit(`erae-extend:${profile.id}`, 30);
        const expected = field(await readBody(request, 1000), 'expiresAt');
        if (!expected || !Number.isFinite(Date.parse(expected))) return fail(422, 'زمان حذف معتبر نیست.');
        const expiresAt = await rpc<string | null>('erae_extend_retention', { p_room: room.id, p_owner: profile.id, p_expected: expected });
        if (!expiresAt) return fail(409, 'زمان حذف تغییر کرده است. صفحه را تازه‌سازی کنید.');
        return reply({ expiresAt });
      }
      if (!get && action === 'metadata') {
        const data = await readBody(request, 4000);
        const title = field(data, 'title').trim();
        const caption = field(data, 'caption').trim();
        if (!title || title.length > 120 || caption.length > 800) return fail(422, 'عنوان و کپشن را بررسی کنید.');
        const expires = expiration(data.retention);
        if (expires && !await automationReady()) return fail(503, 'حذف خودکار هنوز فعال نشده است.');
        const saved = await editPresentation(profile.id, roomId, { title, caption,
          ...(Object.hasOwn(data, 'retention') ? { expires_at: expires } : {}) });
        if (!saved.length) return fail(404, 'ارائه دیگر در دسترس نیست.');
        return reply({ ok: true });
      }
      if (!get && action === 'cover-update') return upload(request, room, 0, true);
      if (!get && (action === 'stage-slide' || action === 'replace-slides')) {
        const batch = params.get('batch') ?? '';
        if (!uuidPattern.test(batch) || room.body.furthest >= 0) return fail(409, 'فایل ارائه فقط پیش از شروع جلسه قابل جایگزینی است.');
        if (action === 'stage-slide') {
          const page = Number(params.get('page'));
          if (page < 1) return fail(422, 'شمارهٔ اسلاید معتبر نیست.');
          await limit(`erae-stage:${profile.id}`, 180);
          return upload(request, room, page, false, batch);
        }
        if (!await rpc<boolean>('erae_replace_slides', { p_room: room.id, p_owner: profile.id, p_batch: batch, p_count: room.page_count })) {
          return fail(409, 'جایگزینی اسلایدها کامل نشد. فایل را دوباره انتخاب کنید.');
        }
        return reply({ ok: true });
      }
      if (!get && action === 'delete-draft' && !room.published) {
        await write('erae_rooms', 'DELETE', undefined, { id: `eq.${room.id}`, published: 'eq.false', owner_id: `eq.${profile.id}` });
        return reply({ ok: true });
      }
      if (!get && action === 'new-code') {
        await limit(`erae-code:${profile.id}`, 15);
        const code = token();
        await update(room, () => ({ admin_digest: digest(code) }));
        return reply({ code });
      }
      const isAdmin = (row: Room) => {
        if (key && !equalSecret(digest(key), row.admin_digest)) return fail(401, 'کد مدیر معتبر نیست.');
      };
      isAdmin(room);
      if (get && action === 'state') return reply(view(room, undefined, true));
      if (!get && action === 'reset') {
        const data = await readBody(request, 2000);
        if (typeof data.runId !== 'string') return fail(422, 'برای بازنشانی، وضعیت ارائه را دوباره باز کنید.');
        if (!room.published) return fail(409, 'ابتدا ارائه را آماده کنید.');
        const runKey = token();
        const saved = await update(room, (next) => {
          isAdmin(next);
          assertRun(next, room, data.runId);
          return { body: { position: -1, furthest: -1, players: {}, questions: next.body.questions, runKey } };
        });
        return reply(view(saved, undefined, true));
      }
      if (get && action === 'image') {
        const step = timeline(room.page_count, room.body.questions)[room.body.position];
        if (step?.type === 'slide' && String(step.page) === params.get('page')) return image(room.id, step.page);
        return fail(404, 'این اسلاید در حال نمایش نیست.');
      }
      if (!get && action === 'upload') return upload(request, room, Number(params.get('page') ?? 'NaN'));
      if (!get && action === 'publish') {
        const data = await readBody(request, 70_000);
        let questions;
        try { questions = readQuestions(data.questions, room.page_count).sort((a, b) => a.after - b.after); }
        catch (error) { return fail(422, (error as Error).message); }
        const pages = await query<{ page: number }[]>('erae_images', { room_id: `eq.${room.id}`, select: 'page' });
        if (pages.length !== room.page_count + 1) return fail(409, 'همهٔ اسلایدها و جلد هنوز بارگذاری نشده‌اند.');
        const saved = await update(room, (next) => {
          isAdmin(next);
          if (next.published) return {};
          return { published: true, body: { ...next.body, questions } };
        });
        return reply({ joinCode: saved.join_code });
      }
      if (!get && action === 'questions') {
        const data = await readBody(request, 70_000);
        let questions;
        try { questions = readQuestions(data.questions, room.page_count).sort((a, b) => a.after - b.after); }
        catch (error) { return fail(422, (error as Error).message); }
        const saved = await update(room, (next) => {
          isAdmin(next);
          assertRun(next, room, data.runId);
          const steps = timeline(next.page_count, next.body.questions);
          const shown = Math.max(0, ...steps.slice(0, next.body.furthest + 1).map((step) => step.type === 'slide' ? step.page : 0));
          const fixed = next.body.questions.filter((question) => question.after <= shown);
          if (!next.published || questions.some((question) => question.after <= shown) || questions.length + fixed.length > 20) {
            return fail(409, 'فقط سؤال‌های بعد از اسلایدهای نمایش‌داده‌نشده را می‌توان ویرایش کرد.');
          }
          return { body: { ...next.body, questions: [...fixed, ...questions] } };
        });
        return reply(view(saved, undefined, true));
      }
      if (!get && action === 'move') {
        const data = await readBody(request, 2000);
        const saved = await update(room, (next) => {
          isAdmin(next);
          assertRun(next, room, data.runId);
          if (!next.published || data.position !== next.body.position || (data.delta !== -1 && data.delta !== 1)) return fail(409, 'وضعیت جلسه تغییر کرده است.');
          const position = Math.max(-1, Math.min(timeline(next.page_count, next.body.questions).length - 1, next.body.position + data.delta));
          return { body: { ...next.body, position, furthest: Math.max(position, next.body.furthest) } };
        });
        return reply(view(saved, undefined, true));
      }
      return fail(404, 'این بخش در دسترس نیست.');
    } catch (error) {
      return error instanceof PortalError ? reply({ error: error.message }, error.status) : reply({ error: 'ارتباط با ارائه‌طوری برقرار نشد.' }, 500);
    }
  },
};
