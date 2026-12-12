import { quizDraftBodyBytes, quizGenerationBodyBytes } from "../quiz-questions.js";
import { grantsForSite, manageAdminGrants } from "./admin-grants.js";
import { brandHubStart } from "./brand-hub.js";
import { canOpenDashboard, hasSitePermission } from "../admin-permissions.js";
import { controlCenterPresentationRoster } from "../api/erae-tori.js";
import { attendanceAccountStatus, attendanceStatus } from "../client/utils/erae-attendance.js";
import { csvText } from "../client/utils/csv.js";
import { changeAccountAccess, studentAccountDetail, editStudentAccount, purgeStudentAccount } from "./account-actions.js";
import { reviewAccountApplication } from "./account-review.js";
import { andazReport } from "./andaz-report.js";
import * as data from "./control-center-data.js";
import { loadHomeContent, saveHomeContent } from "./home-content.js";
import { readNotesLink, storeNotesLink, validNotesLink } from "./notes-bot.js";
import { currentProfile, field, limit, PortalError, readBody, reply, rpc, setting, uuidPattern } from "./portal-store.js";
import { controlCenterQuizAction, delegatedQuizDraftAction, searchQuizStudents, studentGroups, validateAudience } from "./portal-quizzes.js";
import { managementOwner } from "./presence.js";
import { moderateComment } from "./site-comments.js";
import { loadContactContent, saveContactContent } from "./site-contacts.js";
import { moderatePresentation } from "./site-management.js";
import { grantJetons } from "./manual-jetons.js";
import { telegram } from "./telegram-delivery.js";
import { addTalentTopic, publishedTalentTopics } from "./talent-store.js";
const quizActions = /* @__PURE__ */ new Set([
  "quiz:list",
  "quiz:create",
  "quiz:update",
  "quiz:publish",
  "quiz:close",
  "quiz:reset",
  "quiz:delete",
  "quiz:delete-draft",
  "quiz:results",
  "quiz:students",
  "quiz:student-lookup",
  "quiz:groups",
  "quiz:group-members",
  "quiz:group-save",
  "quiz:generate",
  "quiz:grade",
  "quiz:grading",
  "quiz:finalize",
  "quiz:csv"
]);
const requiredPermissions = {
  overview: "overview",
  "overview:activities": "overview",
  usage: "usage",
  "usage:time": "usage",
  "home:read": "site-content",
  "contacts:read": "site-content",
  "home:save": "site-content.edit",
  "contacts:save": "site-content.edit",
  comments: "comments",
  "comment:reply": "comments.edit",
  "comment:delete": "comments.edit",
  accounts: "accounts",
  "account:student": "accounts",
  "account:enable": "accounts.edit",
  "account:disable": "accounts.edit",
  "account-reviews": "account-reviews",
  "review:approve": "account-reviews.edit",
  "review:reject": "account-reviews.edit",
  presentations: "presentations",
  "presentation:participants": "presentations",
  "presentation:attendance": "presentations",
  "presentation:remove": "presentations.edit",
  "presentation:delete": "presentations.edit",
  "presentation:disable": "presentations.edit",
  "presentation:enable": "presentations.edit",
  departures: "departures",
  "andaz:report": "andaz",
  talent: "talent",
  "talent:topics": "talent",
  "talent:topic-add": "talent.edit",
  "notes:read": "notes",
  "notes:save": "notes.edit",
  menchak: "menchak",
  "menchak:results": "menchak",
  "menchak:ranking": "menchak",
  telegram: "telegram",
  "telegram:channels": "telegram",
  "telegram:announcements": "telegram",
  "telegram:delivery": "telegram",
  "announcement:students": "telegram.broadcast",
  "announcement:groups": "telegram.broadcast",
  "announcement:group-members": "telegram.broadcast",
  "announcement:queue": "telegram.broadcast",
  "announcement:status": "telegram.broadcast",
  "jetons:grant": "jetons.add",
  "jetons:debit": "jetons.remove"
};
const quizRead = /* @__PURE__ */ new Set(["quiz:list", "quiz:results", "quiz:students", "quiz:student-lookup", "quiz:groups", "quiz:group-members", "quiz:csv"]);
function allowedAction(grants, action, body) {
  if (action === "jetons:recipients") return grants.some((right) => right.startsWith("jetons."));
  if (action === "health") return grants.includes("health") || body.service === "numeralab" && grants.includes("numeralab") || body.service === "live-code" && grants.includes("live-code");
  if (quizActions.has(action)) {
    if (action === "quiz:create" || action === "quiz:generate") return grants.includes("quizzes.create");
    return quizRead.has(action) ? hasSitePermission(grants, "quizzes") : grants.includes("quizzes.edit");
  }
  return Object.hasOwn(requiredPermissions, action) && hasSitePermission(grants, requiredPermissions[action]);
}
function controlCenterOrigin() {
  const configured = process.env.CONTROL_CENTER_ORIGIN?.trim();
  if (!configured) return "https://ieaum.ir";
  const url = new URL(configured);
  if (url.origin !== configured || url.protocol !== "https:" && !(url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname))) {
    throw new PortalError(503, "\u0645\u0628\u062F\u0623 \u062F\u0627\u0634\u0628\u0648\u0631\u062F \u0622\u0645\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.");
  }
  return configured;
}
async function controlCenter(request) {
  try {
    if (request.method !== "POST" && request.method !== "GET") throw new PortalError(405, "\u0631\u0648\u0634 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    if (request.method === "POST" && request.headers.get("origin") !== controlCenterOrigin()) {
      throw new PortalError(403, "\u0645\u0628\u062F\u0623 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    }
    if (setting("PORTAL_ENABLED") !== "true") throw new PortalError(503, "\u0633\u0627\u0645\u0627\u0646\u0647\u0654 \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    const profile = await currentProfile(request, true);
    if (!profile) throw new PortalError(401, "\u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 IEAUM \u0634\u0648\u06CC\u062F.");
    const owner = profile.active && profile.telegram_id === managementOwner().telegram;
    const grants = owner ? [] : await grantsForSite(profile);
    if (!owner && !grants.length) {
      throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0627\u0644\u06A9 IEAUM \u0644\u0627\u0632\u0645 \u0627\u0633\u062A.", void 0, "control-center-access");
    }
    let response;
    if (request.method === "GET") {
      const brandHub = await brandHubStart(profile, owner, grants);
      response = reply(owner ? { authorized: true, brandHub } : { authorized: true, owner: false, permissions: grants, brandHub });
    } else {
      const larger = new URL(request.url).searchParams.get("quizBody");
      const input = await readBody(request, larger === "generate" ? quizGenerationBodyBytes : larger === "draft" ? quizDraftBodyBytes : 57e3);
      if (larger && (larger === "generate" ? input.action !== "quiz:generate" : larger !== "draft" || input.action !== "quiz:create" && input.action !== "quiz:update")) {
        throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0622\u0632\u0645\u0648\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      }
      response = await perform(profile, input, owner, grants);
    }
    response.headers.set("Cache-Control", "private, no-store");
    response.headers.set("X-Content-Type-Options", "nosniff");
    return response;
  } catch (error) {
    const response = error instanceof PortalError ? reply({ error: error.message, field: error.field, code: error.code }, error.status) : reply({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u062F\u0627\u0634\u0628\u0648\u0631\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." }, 503);
    response.headers.set("Cache-Control", "private, no-store");
    return response;
  }
}
async function perform(profile, body, owner, grants) {
  const ownerTelegram = managementOwner().telegram;
  const includeNumbers = owner || profile.role === "teacher";
  const action = field(body, "action");
  if (["admins:list", "admins:search", "admins:get", "admins:save", "admins:brand-catalog"].includes(action)) {
    if (!owner) throw new PortalError(403, "\u062A\u0639\u0631\u06CC\u0641 \u0627\u062F\u0645\u06CC\u0646 \u0641\u0642\u0637 \u062F\u0631 \u0627\u062E\u062A\u06CC\u0627\u0631 \u0645\u0627\u0644\u06A9 IEAUM \u0627\u0633\u062A.");
    return reply(await manageAdminGrants(profile, body));
  }
  if (!owner && action === "dashboard:entered" && canOpenDashboard(grants)) return reply({ ok: true });
  if (!owner && !allowedAction(grants, action, body)) throw new PortalError(403, "\u0645\u062C\u0648\u0632 \u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
  if (quizActions.has(action)) {
    if (!owner && !grants.includes("quizzes") && !grants.includes("quizzes.edit")) {
      return reply(await delegatedQuizDraftAction(action, body, profile));
    }
    return reply(await controlCenterQuizAction(action, body, profile));
  }
  switch (action) {
    case "announcement:students":
      return reply(await searchQuizStudents(body, includeNumbers));
    case "announcement:groups":
      return reply(await studentGroups("quiz:groups", body, profile.id));
    case "announcement:group-members":
      return reply(await studentGroups("quiz:group-members", body, profile.id));
    case "announcement:queue": {
      const id = data.requireId(body);
      const message = field(body, "text").trim();
      if (!message || message.length > 3800) throw new PortalError(422, "\u067E\u06CC\u0627\u0645 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F3\u06F8\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0627\u0634\u062F.");
      const { audience } = await validateAudience(field(body, "audience"));
      await limit("selected-announcement:" + profile.id, 10);
      const admin = profile.telegram_id || "site:" + profile.id;
      const queued = await rpc("portal_queue_selected_announcement", { p_id: id, p_admin: admin, p_body: message, p_usernames: audience });
      if (queued === null) {
        const [status] = await rpc("portal_announcement_status", { p_admin: admin, p_id: id });
        if (!status) throw new PortalError(409, "\u0627\u06CC\u0646 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0642\u0628\u0644\u0627\u064B \u062B\u0628\u062A \u0634\u062F\u0647 \u0627\u0633\u062A.");
        return reply({ id, status });
      }
      return reply({ id, queued, unlinked: audience.length - queued });
    }
    case "announcement:status": {
      const [status] = await rpc("portal_announcement_status", { p_admin: profile.telegram_id || "site:" + profile.id, p_id: data.requireId(body) });
      if (!status) throw new PortalError(404, "\u0648\u0636\u0639\u06CC\u062A \u0627\u06CC\u0646 \u0627\u0637\u0644\u0627\u0639\u200C\u0631\u0633\u0627\u0646\u06CC \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
      return reply({ status });
    }
    case "dashboard:entered":
      try {
        await limit("control-center-entry:" + profile.id, 12);
        await telegram("sendMessage", { chat_id: ownerTelegram, text: "\u0648\u0627\u0631\u062F \u062F\u0627\u0634\u0628\u0648\u0631\u062F \u0645\u062F\u06CC\u0631\u06CC\u062A \u062C\u0627\u0645\u0639 IEAUM \u0634\u062F\u06CC\u062F.", protect_content: true });
      } catch {
      }
      return reply({ ok: true });
    case "usage":
      return reply(await data.serviceUsage(body.range));
    case "usage:time":
      return reply(await data.serviceTimeUsage(body.range));
    case "jetons:recipients":
      await limit("control-center-jeton-search:" + profile.id, 40);
      return reply(await data.jetonRecipients(body.search, void 0, includeNumbers));
    case "jetons:grant":
    case "jetons:debit":
      if (typeof body.requestId !== "string" || !uuidPattern.test(body.requestId)) {
        throw new PortalError(422, "\u0634\u0646\u0627\u0633\u0647\u0654 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      }
      return reply(await grantJetons(owner ? ownerTelegram : profile.id, data.requireId(body), body.amount, "site", body.requestId, action === "jetons:debit" ? "remove" : "add", !owner));
    case "overview":
      return reply(await data.overview(body.range));
    case "overview:activities":
      return reply(await data.recentActivities(body.range));
    case "home:read":
      return reply({ content: await loadHomeContent() });
    case "home:save":
      return saveHomeContent(profile.id, body.content);
    case "contacts:read":
      return reply({ content: await loadContactContent() });
    case "contacts:save":
      return saveContactContent(profile.id, body.content);
    case "comments":
      return reply(await data.comments(body));
    case "comment:reply":
    case "comment:delete":
      return moderateComment(profile.id, { ...body, action: action.slice(8) });
    case "accounts":
      return reply(await data.accountRows(body, false, includeNumbers));
    case "account:student":
      return reply(await studentAccountDetail(data.requireId(body), profile.id, includeNumbers));
    case "account:student-edit":
    case "account:student-purge": {
      if (!owner) throw new PortalError(403, "\u0648\u06CC\u0631\u0627\u06CC\u0634 \u0648 \u062D\u0630\u0641 \u062F\u0627\u0626\u0645\u06CC \u062D\u0633\u0627\u0628 \u0641\u0642\u0637 \u062F\u0631 \u0627\u062E\u062A\u06CC\u0627\u0631 \u0645\u0627\u0644\u06A9 IEAUM \u0627\u0633\u062A.");
      const id = data.requireId(body);
      if (id === profile.id) throw new PortalError(403, "\u062D\u0633\u0627\u0628 \u0645\u0627\u0644\u06A9 \u0642\u0627\u0628\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0646\u06CC\u0633\u062A.");
      await limit("control-center-account:" + profile.id, 24);
      return reply(action === "account:student-edit" ? await editStudentAccount(id, profile.id, body) : await purgeStudentAccount(id, profile.id, body));
    }
    case "account-reviews":
      return reply(await data.accountRows(body, true, includeNumbers));
    case "account:enable":
    case "account:disable": {
      const id = data.requireId(body);
      const reason = field(body, "reason").trim();
      if (id === profile.id || reason.length > 600 || action === "account:disable" && !reason) {
        throw new PortalError(422, "\u062D\u0633\u0627\u0628 \u0648 \u0639\u0644\u062A \u062A\u063A\u06CC\u06CC\u0631 \u0631\u0627 \u0628\u0631\u0631\u0633\u06CC \u06A9\u0646\u06CC\u062F.");
      }
      await limit("control-center-account:" + profile.id, 24);
      return reply(await changeAccountAccess(ownerTelegram, id, action === "account:enable" ? "enable" : "disable", reason));
    }
    case "review:approve":
    case "review:reject": {
      const id = data.requireId(body);
      if (id === profile.id) throw new PortalError(403, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0627\u0644\u06A9 \u0627\u0632 \u0627\u06CC\u0646 \u0635\u0641\u062D\u0647 \u0642\u0627\u0628\u0644 \u062A\u063A\u06CC\u06CC\u0631 \u0646\u06CC\u0633\u062A.");
      await limit("control-center-review:" + profile.id, 30);
      const result = await reviewAccountApplication(id, action === "review:approve" ? "approve" : "reject");
      if (!result.decided) throw new PortalError(409, result.status);
      return reply({ status: result.status, delivery: result.delivery });
    }
    case "presentations":
      return reply(await data.presentations(body));
    case "presentation:enable":
    case "presentation:disable":
    case "presentation:delete":
      return moderatePresentation(profile.id, { ...body, action: action.slice(13) });
    case "presentation:participants":
    case "presentation:attendance":
    case "presentation:remove": {
      await limit("erae-moderate-players:" + profile.id, 100);
      const roster = await controlCenterPresentationRoster(data.requireId(body), action === "presentation:remove" ? body : void 0);
      if (action !== "presentation:attendance") return reply(includeNumbers ? roster : {
        ...roster,
        participants: roster.participants.map(({ studentNumber: _number, ...row }) => row)
      });
      const rows = roster.participants.map((row) => [
        ...includeNumbers ? [row.studentNumber ?? ""] : [],
        row.name,
        row.seconds ?? "",
        attendanceStatus(row.active),
        attendanceAccountStatus(row.accountStatus)
      ]);
      return new Response(csvText([[...includeNumbers ? ["\u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC"] : [], "\u0646\u0627\u0645", "\u0645\u062F\u062A \u062D\u0636\u0648\u0631 (\u062B\u0627\u0646\u06CC\u0647)", "\u0648\u0636\u0639\u06CC\u062A", "\u062D\u0633\u0627\u0628 \u062F\u0631 \u067E\u0644\u062A\u0641\u0631\u0645"], ...rows]), {
        headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": 'attachment; filename="erae-tori-attendance.csv"', "Referrer-Policy": "no-referrer" }
      });
    }
    case "departures":
      return reply(await data.departures(body));
    case "andaz:report":
      await limit("site-andaz-report:" + profile.id, 100);
      return andazReport(body, true, includeNumbers);
    case "talent":
      return reply(await data.talent(body));
    case "talent:topics":
      return reply({ topics: await publishedTalentTopics() });
    case "talent:topic-add":
      await limit("control-center-talent-topics:" + profile.id, 24);
      await addTalentTopic(body);
      return reply({ ok: true });
    case "notes:read": {
      const url = await readNotesLink();
      return reply({ configured: Boolean(url), privateInvite: Boolean(url && /t\.me\/(?:\+|joinchat\/)/.test(url)) });
    }
    case "notes:save": {
      const url = body.url === null ? null : validNotesLink(field(body, "url").trim());
      if (body.url !== null && !url) throw new PortalError(422, "\u0646\u0634\u0627\u0646\u06CC \u0644\u06CC\u0646\u06A9 \u06AF\u0631\u0648\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      await limit("notes-link:" + ownerTelegram, 15);
      if (!(await storeNotesLink(url)).length) throw new PortalError(503, "\u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0622\u0645\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.");
      return reply({ configured: Boolean(url), privateInvite: Boolean(url && /t\.me\/(?:\+|joinchat\/)/.test(url)) });
    }
    case "menchak":
      return reply(await data.menchak(body));
    case "menchak:results":
      return reply(await data.menchakResults(body));
    case "menchak:ranking":
      return reply({ ranking: await rpc("portal_uniludo_leaderboard", {
        p_profile: profile.id,
        p_sort: ["points", "wins", "games"].includes(String(body.sort)) ? body.sort : "points"
      }) });
    case "telegram":
      return reply(await data.telegramStatus());
    case "telegram:channels":
      return reply(await data.channels(body));
    case "telegram:announcements":
      return reply(await data.announcements(body));
    case "telegram:delivery": {
      const [delivery] = await rpc("portal_announcement_status", { p_admin: ownerTelegram, p_id: data.requireId(body) });
      return reply({ delivery: delivery ?? null });
    }
    case "health":
      await limit("control-center-health:" + profile.id, 35);
      return reply(await data.serviceHealth(body.service));
    default:
      throw new PortalError(404, "\u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u062F\u0631 \u062F\u0627\u0634\u0628\u0648\u0631\u062F \u062A\u0639\u0631\u06CC\u0641 \u0646\u0634\u062F\u0647 \u0627\u0633\u062A.");
  }
}
export {
  controlCenter,
  controlCenterOrigin
};
