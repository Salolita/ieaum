import { adminBotMessage, adminBotCallback, adminsLabel } from './admin-bot.js';
import { botGrants } from './admin-grants.js';
import type { BotPermission } from '../admin-permissions.js';
import { equalSecret, limit, PortalError, query, readBody, reply, setting, uuidPattern } from './portal-store.js';
import { admins, decideReview, notifyMembershipLogin, pendingReviews, reviewStatusText, type ReviewCallback } from './account-review.js';
import { telegram } from './telegram-delivery.js';
import { liveCodeContactUrl, liveCodeLabel, liveCodeOffline, liveCodeOnline, liveCodeUrl } from '../live-code.js';
import { issueLoginLink, issueResetCode } from './portal-entry.js';
import { announcementInput, announcementLabel, announcementPrompt, announcementStatusLabel, decideAnnouncement, openAnnouncement, showAnnouncementStatus } from './admin-announcements.js';
import { askWeekTime, legacyUsersLabel, listAccounts, sendAccountsCsv, manageListedUser, noticesLabel, setCustomWeekTime, setWeekAnchor, setWeekSubscription, showCurrentWeek, todayWeekLabel, usersLabel, weekLabel, weekMenu, weekPrompt, weekSettingsLabel, weekTimePrompt } from './bot-services.js';
import { accountForChat, handleAccountCallback, handleAccountReason, profileLabel, showProfile, statusMessage } from './account-actions.js';
import { handlePresentationCallback, handlePresentationEdit, myPresentationsLabel, presentationMenu, showPresentations } from './erae-bot.js';
import { presenceMenu, presenceMenuLabel, updatePresence } from './site-management.js';
import { ownerTelegram } from './presence.js';
import { notesLabel, notesMenu, openNotesSettings, saveNotesLink } from './notes-bot.js';
import { recordBotContact } from './bot-contacts.js';
import { channelCallback, channelMenu, channelsLabel, handleChannelReply, handleSharedChannel, requireMembership } from './required-channels.js';
import { birthdayLabel, birthdayMenu, birthdayPrompt, handleBirthdayCallback, saveBirthdayTemplate } from './bot-features.js';
import { roomIdPattern, uniLudoLabel, uniLudoUrl } from '../uniludo/service.js';
import {andazCallback, openAndaz} from './andaz-bot.js';
import {andazTitle} from '../andaz-courses.js';
import {talentChatPrefix, talentTitle} from '../talent/catalog.js';
import {handleTalentReply, openTalent, openTalentChat, talentCallback} from './talent-bot.js';
import {serviceAccessLabel, setServiceAccessPreference, showServiceAccessMenu} from './service-access-notices.js';
import { jetonBotCallback, jetonBotReply, openJetonBotMenu } from './manual-jetons.js';
import { cancelBotPrompt, cancelledBotPrompt, clearBotAccountList, isBotCancel, isBotWorkflow, isNativeCancel, validBotMessageId } from './bot-cancel.js';

const labels = {
  home: 'ورود به پنل', solver: 'نامرالب', quizzes: 'آزمون‌ها', student: 'ساخت حساب دانشجو', teacher: 'ساخت حساب استاد',
  status: 'وضعیت حساب و اتصال تلگرام', about: 'درباره ما', sizing: andazTitle, talent: talentTitle, requests: 'درخواست‌های ثبت‌نام',
  reset: 'فراموشی رمز عبور', services: 'سرویس‌ها', presentation: 'ارائه‌طوری', back: 'منوی اصلی',
};

const replyKeyboard = (rows: string[][]) => ({ keyboard: rows.map((row) => row.map((text) => ({ text }))),
  resize_keyboard: true, is_persistent: true, one_time_keyboard: false });

const link = (text: string, url: string) => ({ text, url });
const miniApp = (text: string, params: string) => ({
  text, web_app: { url: new URL('/account/?' + params, 'https://ieaum.ir').href },
});

function keyboard(chat: string, hasAccount: boolean, grants: readonly string[]) {
  const rows = [[labels.home, labels.services], [labels.quizzes, profileLabel], [noticesLabel, labels.about]];
  if (!hasAccount) rows.push([labels.student, labels.teacher]);
  const legacy=admins().includes(chat);
  const adminItems=[
    ...(legacy||grants.includes('reviews')?[labels.requests]:[]),
    ...(legacy||grants.some(right=>['accounts','accountsCsv','accountEdit'].includes(right))?[usersLabel]:[]),
  ];
  if (adminItems.length) rows.push(adminItems);
  if (legacy||grants.includes('channels')) rows.push([channelsLabel]);
  if (chat===ownerTelegram) rows.push([adminsLabel]);
  if (grants.some(right=>['jetonsAdd','jetonsRemove'].includes(right))) rows.push(['مدیریت ژتون‌ها']);
  return replyKeyboard(rows);
}

async function sendReset(chat: string) {
  const account = await accountForChat(chat);
  if (!account?.active) {
    await telegram('sendMessage', { chat_id: chat, text: 'برای بازیابی رمز، از تلگرامی استفاده کنید که به حساب فعال IEAUM متصل است.' });
    return;
  }
  const code = await issueResetCode(account.id, chat);
  await telegram('sendMessage', { chat_id: chat, text: 'برای تعیین رمز جدید، فرم بازیابی را باز کنید. دکمه تا ۱۰ دقیقه معتبر است.',
    reply_markup: { inline_keyboard: [[miniApp('تعیین رمز جدید', 'mode=reset&code=' + code)]] } });
}

export async function refreshPortalMenu(chat: string, hasAccount: boolean) {
  return telegram('sendMessage', { chat_id: chat, text: 'از منو می‌توانید وارد سایت شوید یا سرویس‌ها را انتخاب کنید.',
    reply_markup: keyboard(chat, hasAccount, await botGrants(chat)) });
}

async function returnToMenu(chat: string) {
  await refreshPortalMenu(chat, Boolean(await accountForChat(chat)));
}

export async function telegramWebhook(request: Request) {
  if (!equalSecret(request.headers.get('x-telegram-bot-api-secret-token') ?? '', setting('TELEGRAM_WEBHOOK_SECRET'))) {
    throw new PortalError(403, 'درخواست معتبر نیست.');
  }
  const update = await readBody(request);
  if (update.my_chat_member) {
    const membership = update.my_chat_member as { chat?: { type?: string; id?: number }; date?: number; new_chat_member?: { status?: string } };
    const chat = membership.chat;
    const status = membership.new_chat_member?.status;
    if (chat?.type === 'private' && typeof chat.id === 'number' && Number.isSafeInteger(chat.id) && chat.id > 0 && (status === 'member' || status === 'kicked')) {
      await recordBotContact(chat.id, status === 'member', membership.date);
    }
    return reply({ ok: true });
  }
  if (update.callback_query) {
    const callback = update.callback_query as ReviewCallback;
    const channel = callback.message?.chat;
    const data = callback.data;
    if (channel?.type === 'private' && channel.id === callback.from?.id && typeof callback.id === 'string' && typeof data === 'string') {
      const chat = String(channel.id);
      const messageId = callback.message?.message_id;
      if (isBotCancel(data) || isNativeCancel(data)) {
        await limit('bot-cancel:' + chat, 25);
        const promptId = data.startsWith('bot:cancel:') ? Number(data.slice('bot:cancel:'.length)) : messageId;
        if (isBotCancel(data) && validBotMessageId(promptId) && validBotMessageId(messageId) && promptId <= messageId) {
          await cancelBotPrompt(chat, promptId);
        }
        if (data.startsWith('acct:')) {
          await handleAccountCallback(callback, refreshPortalMenu, sendReset);
          await clearBotAccountList(chat);
        } else if (data.startsWith('announce-')) {
          await decideAnnouncement(callback);
        } else {
          if (data === 'bot:cancel' && callback.message?.text?.startsWith('برای مدیریت حساب، شمارهٔ ردیف')) await clearBotAccountList(chat);
          await telegram('answerCallbackQuery', { callback_query_id: callback.id, text: 'لغو شد.' }).catch(() => {});
          if (validBotMessageId(messageId)) await telegram('editMessageReplyMarkup', {
            chat_id: chat, message_id: messageId, reply_markup: { inline_keyboard: [] },
          }).catch(() => {});
        }
        await returnToMenu(chat);
        return reply({ ok: true });
      }
      if (isBotWorkflow(data) && await cancelledBotPrompt(chat, messageId)) {
        await telegram('answerCallbackQuery', { callback_query_id: callback.id, text: 'این عملیات لغو شده است.' }).catch(() => {});
        return reply({ ok: true });
      }
    }
    if (typeof callback.data==='string' && callback.data.startsWith('rights:')) {
      await adminBotCallback(callback);
      return reply({ok:true});
    }
    if (typeof callback.data === 'string' && callback.data.startsWith('membership:')) {
      try { await channelCallback(callback, async (chat) => refreshPortalMenu(chat, Boolean(await accountForChat(chat)))); }
      catch (error) {
        if (!(error instanceof PortalError) || error.status !== 429) throw error;
      }
      return reply({ ok: true });
    }
    if (channel?.type === 'private' && channel.id === callback.from?.id && typeof callback.id === 'string'
      && !await requireMembership(String(channel.id), admins().includes(String(channel.id)))) {
      await telegram('answerCallbackQuery', { callback_query_id: callback.id }).catch(() => {});
      return reply({ ok: true });
    }
    const rights = channel?.type==='private' && channel.id===callback.from?.id ? await botGrants(String(channel.id)) : [];
    if (typeof callback.data === 'string' && /^presence:(on|off|telegram|report)$/.test(callback.data)) {
      if (channel?.type === 'private' && (String(channel.id) === ownerTelegram || rights.includes('presence')) && channel.id === callback.from?.id && typeof callback.id === 'string') {
        await telegram('answerCallbackQuery', { callback_query_id: callback.id });
        await updatePresence(String(channel.id), callback.data.slice('presence:'.length), callback.message?.message_id);
      }
    } else if (typeof callback.data === 'string' && callback.data.startsWith('andaz:')) {
      await andazCallback(callback).catch(async () => {
        const chat = callback.message?.chat;
        if (chat?.type === 'private' && chat.id === callback.from?.id) {
          await telegram('sendMessage',{chat_id:chat.id,text:'دریافت اطلاعات انداز برانداز انجام نشد. دوباره تلاش کن.'}).catch(() => {});
        }
      });
    } else if (typeof callback.data === 'string' && callback.data.startsWith('tal:')) await talentCallback(callback);
    else if (callback.data === 'service-notice:on' || callback.data === 'service-notice:off') await setServiceAccessPreference(callback);
    else if (typeof callback.data === 'string' && callback.data.startsWith('jeton:')) await jetonBotCallback(callback);
    else if (callback.data === 'notes:link' || callback.data === 'notes:message' || callback.data === 'notes:title') await openNotesSettings(callback);
    else if (callback.data === 'accounts:csv') {
      if (channel?.type === 'private' && Number.isSafeInteger(channel.id) && channel.id === callback.from?.id && typeof callback.id === 'string') {
        const chat = String(channel.id);
        const allowed = admins().includes(chat) || rights.includes('accountsCsv');
        await telegram('answerCallbackQuery', { callback_query_id: callback.id, ...(allowed ? {} : { text: 'دسترسی مدیر لازم است.' }) });
        if (allowed) await sendAccountsCsv(chat).catch((error) =>
          telegram('sendMessage', { chat_id: chat, text: error instanceof PortalError ? error.message : 'ارسال فایل اعضا ممکن نشد. دوباره تلاش کنید.' }));
      }
    } else if (typeof callback.data === 'string' && callback.data.startsWith('acct:')) await handleAccountCallback(callback, refreshPortalMenu, sendReset);
    else if (typeof callback.data === 'string' && callback.data.startsWith('birthday:')) await handleBirthdayCallback(callback);
    else if (typeof callback.data === 'string' && callback.data.startsWith('erae:')) await handlePresentationCallback(callback);
    else if (typeof callback.data === 'string' && /^week:(on|off|fri|sat|custom)$/.test(callback.data)) {
      const chat = callback.message?.chat;
      if (chat?.type === 'private' && Number.isSafeInteger(chat.id) && chat.id === callback.from?.id && typeof callback.id === 'string') {
        const recipient = String(chat.id);
        await telegram('answerCallbackQuery', { callback_query_id: callback.id });
        if (callback.data === 'week:custom') await askWeekTime(recipient);
        else {
          const schedule = callback.data === 'week:fri' ? { weekday: 5, minute_of_day: 1260 }
            : callback.data === 'week:sat' ? { weekday: 6, minute_of_day: 360 } : undefined;
          await setWeekSubscription(recipient, callback.data !== 'week:off', schedule);
          await weekMenu(recipient);
        }
      }
    } else if (typeof callback.data === 'string' && callback.data.startsWith('announce-')) await decideAnnouncement(callback);
    else await decideReview(callback);
    return reply({ ok: true });
  }
  const message = update.message as {
    message_id?: number;
    date?: number;
    chat?: { id?: number; type?: string };
    from?: { id?: number };
    text?: string;
    chat_shared?: unknown;
    reply_to_message?: { message_id?: number; text?: string; from?: { is_bot?: boolean } };
  } | undefined;
  if (message?.chat?.type !== 'private' || !message.from || typeof message.from.id !== 'number' || !Number.isSafeInteger(message.from.id)
    || message.from.id <= 0 || message.chat.id !== message.from.id) return reply({ ok: true });

  const chat = String(message.from.id);
  const text = typeof message.text === 'string' ? message.text.trim() : '';
  const [command, input] = text.split(/\s+/, 2);
  const send = (text: string, reply_markup?: object) => telegram('sendMessage', { chat_id: chat, text, reply_markup, link_preview_options: { is_disabled: true } });
  try {
    await recordBotContact(chat, true, message.date).catch(() => {});
    const isAdmin = admins().includes(chat);
    const rights = isAdmin ? [] : await botGrants(chat);
    const can = (right:BotPermission) => isAdmin || rights.includes(right);
    const canSetPresence = chat===ownerTelegram || rights.includes('presence');
    if (can('channels') && message.chat_shared) {
      await limit(`telegram:${chat}`, 25);
      await handleSharedChannel(chat, message.chat_shared, async () => {
        await refreshPortalMenu(chat, Boolean(await accountForChat(chat)));
      });
      return reply({ ok: true });
    }
    const replied = message.reply_to_message?.from?.is_bot === true ? message.reply_to_message : undefined;
    if (isAdmin && (text === announcementLabel || command === '/announce')) {
      await limit(`telegram:${chat}`, 25);
      await openAnnouncement(chat);
      return reply({ ok: true });
    }
    if (!text) return reply({ ok: true });
    await limit(`telegram:${chat}`, 25);
    if (text === labels.back || text === 'لغو' || command === '/cancel') {
      await cancelBotPrompt(chat, message.message_id);
      if (can('accountEdit')) await clearBotAccountList(chat);
      if (can('broadcast')) await announcementInput(chat, message.message_id, '/cancel');
      await returnToMenu(chat);
      return reply({ ok: true });
    }
    if (!await requireMembership(chat, isAdmin || chat===ownerTelegram)) return reply({ ok: true });
    if (replied && await cancelledBotPrompt(chat, replied.message_id)) {
      await send('این مرحله لغو شده است. عملیات را از منوی اصلی دوباره آغاز کنید.');
      return reply({ ok: true });
    }
    if (await adminBotMessage(chat,text,replied?.text)) return reply({ok:true});
    if (!isAdmin && rights.includes('broadcast') && (text===announcementLabel || command==='/announce')) {
      await openAnnouncement(chat);return reply({ok:true});
    }
    if ((rights.includes('jetonsAdd')||rights.includes('jetonsRemove')) && (text==='مدیریت ژتون‌ها'||command==='/jetons')) {
      await openJetonBotMenu(chat);return reply({ok:true});
    }
    if (replied && await jetonBotReply(chat,text,replied.text)) return reply({ok:true});
    if (replied && await handleTalentReply(chat, text, replied)) return reply({ ok: true });
    if (replied && await saveNotesLink(chat, replied.text, text)) return reply({ ok: true });
    if (can('delivery') && (text === announcementStatusLabel || command === '/announcement_status')) {
      await showAnnouncementStatus(chat);
      return reply({ ok: true });
    }
    if (can('channels') && (text === channelsLabel || command === '/channels')) { await channelMenu(chat); return reply({ ok: true }); }
    if (replied && await handleChannelReply(chat, replied.text, text)) return reply({ ok: true });
    if (can('birthday') && (text === birthdayLabel || command === '/birthday')) { await birthdayMenu(chat); return reply({ ok: true }); }
    if (can('birthday') && replied?.text === birthdayPrompt) { await saveBirthdayTemplate(chat, text); return reply({ ok: true }); }
    if (message.reply_to_message?.from?.is_bot && await handleAccountReason(chat, message.reply_to_message.text, text)) return reply({ ok: true });
    if (message.reply_to_message?.from?.is_bot && await handlePresentationEdit(chat, message.reply_to_message.text, text)) return reply({ ok: true });
    if (message.reply_to_message?.from?.is_bot && message.reply_to_message.text === weekTimePrompt) {
      await setCustomWeekTime(chat, text); return reply({ ok: true });
    }
    if (text === myPresentationsLabel || command === '/presentations') { await showPresentations(chat); return reply({ ok: true }); }
    if (canSetPresence && (text === presenceMenuLabel || command === '/presence')) {
      await presenceMenu(chat);
      return reply({ ok: true });
    }
    if ((can('accounts') || can('accountsCsv') || can('accountEdit')) && (text === usersLabel || text === legacyUsersLabel || command === '/users')) {
      if (can('accounts') || can('accountEdit')) await listAccounts(chat);
      else await sendAccountsCsv(chat);
      return reply({ ok: true });
    }
    if (can('accountEdit') && /^\d{1,8}$/.test(text.replace(/[۰-۹٠-٩]/g, '0'))) {
      await manageListedUser(chat, text);
      return reply({ ok: true });
    }
    if (can('week') && (text === weekSettingsLabel || command === '/week_settings')) {
      await send(weekPrompt, { force_reply: true });
      return reply({ ok: true });
    }
    if (can('week') && message.reply_to_message?.from?.is_bot && message.reply_to_message.text === weekPrompt) {
      await setWeekAnchor(chat, text);
      return reply({ ok: true });
    }
    if (text === weekLabel || command === '/week') {
      await weekMenu(chat);
      return reply({ ok: true });
    }
    if (text === noticesLabel) {
      const rows = [[weekLabel, todayWeekLabel], [serviceAccessLabel]];
      const announcements = [...(can('broadcast')?[announcementLabel]:[]),...(can('delivery')?[announcementStatusLabel]:[])];
      const schedules = [...(can('week')?[weekSettingsLabel]:[]),...(can('birthday')?[birthdayLabel]:[])];
      if (announcements.length) rows.push(announcements);
      if (schedules.length) rows.push(schedules);
      if (canSetPresence) rows.push([presenceMenuLabel]);
      rows.push([labels.back]);
      await send('نوع اعلان را انتخاب کنید.', replyKeyboard(rows));
      return reply({ ok: true });
    }
    if (text === serviceAccessLabel) { await showServiceAccessMenu(chat); return reply({ ok: true }); }
    if (text === todayWeekLabel) {
      await showCurrentWeek(chat);
      return reply({ ok: true });
    }
    if (can('broadcast') && text !== labels.back && await announcementInput(chat, message.message_id, text, replied?.text === announcementPrompt ? replied.message_id : undefined)) return reply({ ok: true });
    if (text === notesLabel || text === 'جزوات' || command === '/notes') { await notesMenu(chat); return reply({ ok: true }); }
    const [account] = await query<{ id: string; active: boolean; role: 'student'|'teacher'; review_status: keyof typeof reviewStatusText }[]>('portal_profiles', {
      telegram_id: `eq.${chat}`, select: 'id,active,review_status,role', limit: '1',
    });
    const menu = keyboard(chat, Boolean(account),rights);
    const login = async (target: 'panel' | 'solver', linkAccount = false) => {
      if (command === '/start') await refreshPortalMenu(chat, Boolean(account)).catch(() => {});
      if (account?.review_status === 'pending' && !linkAccount) await notifyMembershipLogin(account.id).catch(() => {});
      if (account?.active && !linkAccount) {
        const button = target === 'solver' ? 'ورود به نامرالب' : labels.home;
        const url = await issueLoginLink(account.id, chat, target);
        await send('برای ورود کلیک نمایید.', { inline_keyboard: [[link(button, url)]] });
        return;
      }
      if (account && !account.active) {
        await send(account.review_status === 'approved' ? 'حساب در حال حاضر غیرفعال است.' : reviewStatusText[account.review_status], menu);
        return;
      }
      const route = target === 'solver' ? setting('PORTAL_ORIGIN') : 'https://ieaum.ir/panel/';
      const button = link('ورود', route);
      await send('برای ورود کلیک نمایید.', { inline_keyboard: [[linkAccount ? miniApp('اتصال حساب تلگرام', 'mode=link&to=panel') : button]] });
    };
    const signup = async (role: 'student' | 'teacher') => {
      if (account) {
        await send('قبلاً حساب IEAUM ساخته‌اید. از گزینهٔ ورود استفاده کنید.', menu);
        return;
      }
      if (command === '/start') await refreshPortalMenu(chat, false).catch(() => {});
      await send('فرم ساخت حساب را در مینی‌اپ باز کنید.', { inline_keyboard: [[miniApp(labels[role], 'role=' + role)]] });
    };

    if (can('reviews') && (command === '/requests' || text === labels.requests || text === 'دعوت دانشجو' || command === '/student')) {
      await pendingReviews(chat);
    } else if (command === '/start' && input === 'signup') {
      if (account) await send('قبلاً حساب IEAUM ساخته‌اید. از گزینهٔ ورود استفاده کنید.', menu);
      else {
        await refreshPortalMenu(chat, false).catch(() => {});
        await send('نوع حساب را انتخاب کنید تا فرم مستقیم در تلگرام باز شود.', {
          inline_keyboard: [[miniApp(labels.student, 'role=student')], [miniApp(labels.teacher, 'role=teacher')]],
        });
      }
    } else if (text === labels.teacher || text === 'فعال‌سازی حساب استاد' || text === 'دعوت استاد' || command === '/teacher' || (command === '/start' && input === 'teacher')) {
      await signup('teacher');
    } else if (text === labels.student || (command === '/start' && input === 'student')) {
      await signup('student');
    } else if (text === labels.home || text === 'ورود به سایت' || command === '/site' || (command === '/start' && input === 'home')) {
      await login('panel');
    } else if (text === labels.services || command === '/services') {
      await send('یک سرویس را انتخاب کنید.', replyKeyboard([[labels.solver, labels.presentation], [labels.sizing, labels.talent], [liveCodeLabel, notesLabel], [uniLudoLabel, labels.back]]));
    } else if (text === uniLudoLabel || text === 'منچ صنایع' || command === '/uniludo' || (command === '/start' && (input === 'uniludo' || (input?.startsWith('uniludo_') && roomIdPattern.test(input.slice(8)))))) {
      if (account?.active) {
        const invited = command === '/start' && input?.startsWith('uniludo_');
        const url = invited ? uniLudoUrl + '?room=' + input.slice(8) : uniLudoUrl;
        await send(invited ? 'برای ورود به جلسهٔ بازی، دعوت را تأیید و مینی‌اپ را باز کنید.' : `مینی‌اپ ${uniLudoLabel} را باز کنید.`, {
          inline_keyboard: [[{text: invited ? 'تأیید و ورود به جلسه' : 'باز کردن ' + uniLudoLabel, web_app: {url}}]],
        });
      } else {
        await send('برای بازی، حساب فعال IEAUM را به همین تلگرام متصل کنید.', {
          inline_keyboard: [[miniApp('ورود و اتصال حساب', 'mode=link&to=panel')],
            [miniApp(labels.student, 'role=student'), miniApp(labels.teacher, 'role=teacher')]],
        });
      }
    } else if (text === liveCodeLabel) {
      if (await liveCodeOnline()) await send(liveCodeLabel, {inline_keyboard: [[link('ورود به اجرای زنده کد', liveCodeUrl)]]});
      else await telegram('sendMessage', { chat_id: chat, parse_mode: 'HTML',
        text: `${liveCodeOffline}\n\nبرای فعال‌سازی این بخش با <a href="${liveCodeContactUrl}">مدیر</a> هماهنگ کنید.`,
        link_preview_options: { is_disabled: true },
      });
    } else if (text === labels.presentation || command === '/presentation' || (command === '/start' && input === 'presentation')) {
      if (command === '/start') await refreshPortalMenu(chat, Boolean(account)).catch(() => {});
      await presentationMenu(chat, account);
    } else if ([labels.solver, 'نامرالَب'].includes(text) || command === '/numralab' || (command === '/start' && input === 'solver')) {
      await login('solver');
    } else if (chat === ownerTelegram && account?.active && (text === labels.quizzes || command === '/quizzes')) {
      const panel = new URL(await issueLoginLink(account.id, chat, 'panel'));
      panel.searchParams.set('quizzes', 'manage');
      await send('مدیریت آزمون‌ها در پنل IEAUM در دسترس است.', { inline_keyboard: [[link('مدیریت آزمون‌ها', panel.href)]] });
    } else if ([labels.quizzes, 'ورود به پنل'].includes(text) || ['/panel', '/quizzes'].includes(command) || (command === '/start' && input === 'login')) {
      await login('panel');
    } else if (text === labels.reset || command === '/reset' || (command === '/start' && input === 'reset')) {
      if (command === '/start') await refreshPortalMenu(chat, Boolean(account)).catch(() => {});
      await sendReset(chat);
    } else if (text === labels.sizing || (command === '/start' && input === 'andaz')) {
      await openAndaz(chat);
    } else if (command === '/start' && input?.startsWith(talentChatPrefix)) {
      const id=input.slice(talentChatPrefix.length);
      if (!uuidPattern.test(id) || !await openTalentChat(chat,id)) await send('این گفت‌وگو در دسترس نیست.');
    } else if (text === labels.talent || command === '/talent' || (command === '/start' && input === 'talent')) {
      await openTalent(chat, account);
    } else if (text === labels.about || text === 'راهنما' || command === '/about') {
      await send('دستیار مهندسان صنایع دانشگاه آزاد مشهد', { inline_keyboard: [[link('ورود به کانال تلگرام', 'https://t.me/ieaum_club')]] });
    } else if (text === profileLabel || command === '/profile') {
      const profile = await accountForChat(chat);
      if (profile) await showProfile(chat, profile, miniApp('', 'mode=profile').web_app.url);
      else await send('هنوز حسابی به این تلگرام متصل نیست.', { inline_keyboard: [[miniApp('ورود و اتصال حساب', 'mode=link&to=panel')],
        [miniApp(labels.student, 'role=student'), miniApp(labels.teacher, 'role=teacher')]] });
    } else if (command === '/status' || text === labels.status || (command === '/start' && input === 'link')) {
      if (!account) await login('panel', true);
      else {
        if (command === '/start') await refreshPortalMenu(chat, true).catch(() => {});
        const profile = await accountForChat(chat);
        if (profile) await send(statusMessage(profile));
      }
    } else if (command === '/id' || text === 'شناسهٔ تلگرام من') {
      await send(`شناسهٔ عددی تلگرام شما: ${chat}`, menu);
    } else {
      await send('به ربات دستیار مهندسان صنایع خوش آمدید.', menu);
    }
  } catch (error) {
    if (error instanceof PortalError && error.status === 429) await send(error.message);
    else throw error;
  }
  return reply({ ok: true });
}

export function eligibleStudent(number: string) {
  return /^[0-9]{6,20}$/.test(number) && number.startsWith(setting('STUDENT_NUMBER_PREFIX'));
}
