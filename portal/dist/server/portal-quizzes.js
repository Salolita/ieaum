import { siteAllowed } from "./admin-grants.js";
import { field, limit, PortalError, query, rpc, studentNumber, uuidPattern, write } from "./portal-store.js";
import { admins } from "./account-review.js";
import { ownerAccount, recordDeparture } from "./presence.js";
import { telegram, TelegramDeliveryError } from "./telegram-delivery.js";
import { csvText } from "../client/utils/csv.js";
import { endOfQuizDate, formatQuizTime, quizDate } from "../client/utils/quiz-time.js";
import { quizMaxScore, quizQuestionLimit, validQuizPoints } from "../quiz-questions.js";
import { generateQuizQuestions } from "./quiz-ai.js";
const quizFields = "id,title,published,content,audience,course_name,deadline_at,duration_minutes,quiz_version";
const usernamePattern = /^[a-z0-9_][a-z0-9_.-]{2,31}$/;
const weighted = (questions) => questions.some((q) => q.points !== void 0 || q.type === "written");
const writtenQuestions = (questions) => questions.flatMap((q, index) => q.type === "written" ? [{ ...q, index }] : []);
const studentQuestions = (questions) => questions.map(({ prompt, options, type, points }) => ({ prompt, options, ...type ? { type } : {}, ...points !== void 0 ? { points } : {} }));
const pointsAsInteger = (value) => Math.round(value * 100);
const retention = 72 * 60 * 60 * 1e3;
const reviewExpires = (quiz) => quiz.deadline_at ? Date.parse(quiz.deadline_at) + retention : null;
const choiceScore = (questions, answers) => questions.reduce((sum, question, index) => sum + (question.type !== "written" && question.correct === answers[index] ? pointsAsInteger(question.points ?? 1) : 0), 0);
function gradeSummary(questions, score, grades) {
  const pending = !grades && questions.some((q) => q.type === "written");
  return {
    score: weighted(questions) ? score / 100 : score,
    pending,
    maxScore: quizMaxScore(questions),
    choiceMax: quizMaxScore(questions.filter((q) => q.type !== "written"))
  };
}
function validatedQuestions(value) {
  if (!Array.isArray(value) || !value.length || value.length > quizQuestionLimit) {
    throw new PortalError(422, "\u062A\u0639\u062F\u0627\u062F \u0633\u0624\u0627\u0644\u200C\u0647\u0627 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F5 \u0628\u0627\u0634\u062F.");
  }
  return value.map((question, index) => {
    const invalid = (message) => {
      throw new PortalError(422, `\u0633\u0624\u0627\u0644 ${index + 1} \u2014 ${message}`);
    };
    if (!question || typeof question.prompt !== "string" || !question.prompt.trim() || question.prompt.length > 1e3) invalid("\u0645\u062A\u0646 \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    const prompt = question.prompt.trim();
    const points = question.points;
    if ((points !== void 0 || question.type === "written") && !validQuizPoints(points)) invalid("\u0628\u0627\u0631\u0645 \u0628\u0627\u06CC\u062F \u0645\u062B\u0628\u062A\u060C \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F0\u06F0 \u0648 \u0628\u0627 \u062D\u062F\u0627\u06A9\u062B\u0631 \u062F\u0648 \u0631\u0642\u0645 \u0627\u0639\u0634\u0627\u0631 \u0628\u0627\u0634\u062F.");
    if (question.type === "written") {
      if (question.modelAnswer !== void 0 && (typeof question.modelAnswer !== "string" || question.modelAnswer.length > 1200)) invalid("\u067E\u0627\u0633\u062E \u0646\u0645\u0648\u0646\u0647 \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F1\u06F2\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0627\u0633\u062A.");
      return { prompt, type: "written", options: [], points, modelAnswer: question.modelAnswer?.trim() ?? "" };
    }
    if (question.type !== void 0 || !Array.isArray(question.options) || question.options.length !== 4 || question.options.some((option) => typeof option !== "string" || !option.trim() || option.length > 200) || new Set(question.options.map((option) => option.trim())).size !== 4 || question.correct === void 0 || !Number.isInteger(question.correct) || question.correct < 0 || question.correct > 3) {
      invalid("\u0686\u0647\u0627\u0631 \u06AF\u0632\u06CC\u0646\u0647\u0654 \u0645\u062A\u0641\u0627\u0648\u062A \u0648 \u06AF\u0632\u06CC\u0646\u0647\u0654 \u0635\u062D\u06CC\u062D \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    }
    return {
      prompt,
      options: question.options.map((option) => option.trim()),
      correct: question.correct,
      ...points !== void 0 ? { points } : {}
    };
  });
}
async function activeStudents(usernames, extra = "") {
  if (!usernames.length) return [];
  return query("portal_profiles", {
    username: `in.(${usernames.map((username) => `"${username}"`).join(",")})`,
    role: "eq.student",
    active: "eq.true",
    select: "username,first_name,last_name" + extra
  });
}
async function validateAudience(raw, includeIds = false) {
  const audience = [...new Set(raw.toLowerCase().split(/[\s,،]+/).filter(Boolean))];
  if (audience.length < 1 || audience.length > 100 || audience.some((name) => !usernamePattern.test(name))) {
    throw new PortalError(422, "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u06F1 \u062A\u0627 \u06F1\u06F0\u06F0 \u062F\u0627\u0646\u0634\u062C\u0648 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  const students = await activeStudents(audience, includeIds ? ",id" : "");
  const found = new Set(students.map(({ username }) => username));
  const missing = audience.filter((username) => !found.has(username));
  if (missing.length) throw new PortalError(422, `\u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0641\u0639\u0627\u0644 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F: ${missing.join(", ")}`);
  return { audience, students };
}
async function studentGroups(action, body, ownerId) {
  const table = "portal_quiz_student_groups";
  const owner = { owner_id: "eq." + ownerId };
  if (action === "quiz:groups") {
    const groups = await query(table, { ...owner, select: "id,name", order: "name.asc,id.asc" });
    return { groups };
  }
  const id = field(body, "id");
  if ((action !== "quiz:group-save" || id) && !uuidPattern.test(id)) throw new PortalError(422, "\u06AF\u0631\u0648\u0647 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const scoped = { ...owner, id: "eq." + id };
  if (action === "quiz:group-members") {
    const [group2] = await query(table, { ...scoped, select: "id,name,student_ids", limit: "1" });
    if (!group2) throw new PortalError(404, "\u06AF\u0631\u0648\u0647 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
    const students2 = await query("portal_profiles", {
      id: "in.(" + group2.student_ids.join(",") + ")",
      role: "eq.student",
      active: "eq.true",
      select: "username,first_name,last_name",
      order: "username.asc"
    });
    return { group: { id: group2.id, name: group2.name, students: students2 } };
  }
  if (action !== "quiz:group-save") throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06AF\u0631\u0648\u0647 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const name = field(body, "name").trim();
  if (!name || name.length > 80 || /[\p{Cc}\p{Cf}]/u.test(name.replaceAll("\u200C", ""))) {
    throw new PortalError(422, "\u0628\u0631\u0627\u06CC \u06AF\u0631\u0648\u0647 \u0646\u0627\u0645\u06CC \u0645\u0639\u062A\u0628\u0631 \u0648 \u062D\u062F\u0627\u06A9\u062B\u0631 \u06F8\u06F0 \u0646\u0648\u06CC\u0633\u0647\u200C\u0627\u06CC \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  }
  const { students } = await validateAudience(field(body, "audience"), true);
  const values = { name, student_ids: students.map((student) => student.id) };
  const [group] = id ? await write(table, "PATCH", values, { ...scoped, select: "id,name" }) : await write(table, "POST", { owner_id: ownerId, ...values }, { select: "id,name" });
  if (!group) throw new PortalError(404, "\u06AF\u0631\u0648\u0647 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
  return { group };
}
const finalGradeTelegramTimeoutMs = 1e4;
async function sendFinalGrade(message) {
  const deadline = Date.now() + finalGradeTelegramTimeoutMs;
  try {
    await telegram("sendMessage", message, finalGradeTelegramTimeoutMs);
  } catch (error) {
    if (!(error instanceof TelegramDeliveryError) || !error.rejected || error.status !== 429 || error.retryAfter === void 0 || !Number.isInteger(error.retryAfter) || error.retryAfter < 1 || error.retryAfter > 2) throw error;
    const delay = error.retryAfter * 1e3;
    if (deadline - Date.now() - delay < 1e3) throw error;
    await new Promise((resolve) => setTimeout(resolve, delay));
    const remaining = deadline - Date.now();
    if (remaining < 1e3) throw error;
    await telegram("sendMessage", message, remaining);
  }
}
async function quizNotice(audience, makeText, link, kind = "invitation") {
  const students = new Map((await activeStudents(audience, ",telegram_id")).map((student) => [student.username, student]));
  const failures = [];
  const contacts = audience.flatMap((username) => {
    const student = students.get(username);
    if (student?.telegram_id) return [student];
    failures.push({ username, reason: student ? "\u062D\u0633\u0627\u0628 \u0628\u0647 \u0631\u0628\u0627\u062A \u0648\u0635\u0644 \u0646\u06CC\u0633\u062A." : "\u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u062F\u06CC\u06AF\u0631 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A." });
    return [];
  });
  let sent = 0;
  for (let index = 0; index < contacts.length; index += 25) {
    if (index) await new Promise((resolve) => setTimeout(resolve, 1050));
    await Promise.all(contacts.slice(index, index + 25).map(async (student) => {
      try {
        const message = { chat_id: student.telegram_id, text: makeText(student.username), reply_markup: { inline_keyboard: [[link]] } };
        if (kind === "final-grade") await sendFinalGrade({ ...message, protect_content: true });
        else await telegram("sendMessage", message);
        sent++;
      } catch (error) {
        const code = error instanceof TelegramDeliveryError ? error.status : 0;
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        if (kind === "final-grade") console.warn("quiz-final-grade-delivery", code || (timedOut ? "timeout" : "transport"));
        failures.push({ username: student.username, name: `${student.first_name} ${student.last_name}`, reason: code === 403 ? "\u06A9\u0627\u0631\u0628\u0631 \u0631\u0628\u0627\u062A \u0631\u0627 \u0645\u0633\u062F\u0648\u062F \u06A9\u0631\u062F\u0647 \u06CC\u0627 \u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." : code === 400 ? "\u06AF\u0641\u062A\u200C\u0648\u06AF\u0648 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F. \u062F\u0627\u0646\u0634\u062C\u0648 \u0628\u0627\u06CC\u062F \u0631\u0628\u0627\u062A \u0631\u0627 \u0628\u0627\u0632 \u06A9\u0646\u062F." : code === 429 ? "\u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0647 \u0633\u0642\u0641 \u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627 \u0631\u0633\u06CC\u062F\u0647 \u0627\u0633\u062A." : timedOut && kind === "final-grade" ? "\u062A\u0644\u06AF\u0631\u0627\u0645 \u062F\u0631 \u0645\u0647\u0644\u062A \u0645\u0642\u0631\u0631 \u062A\u0623\u06CC\u06CC\u062F \u0627\u0631\u0633\u0627\u0644 \u0631\u0627 \u0628\u0631\u0646\u06AF\u0631\u062F\u0627\u0646\u062F. \u0648\u0636\u0639\u06CC\u062A \u062F\u0631\u06CC\u0627\u0641\u062A \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A." : "\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u062A\u0644\u06AF\u0631\u0627\u0645 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F \u06CC\u0627 \u0646\u062A\u06CC\u062C\u0647\u0654 \u0627\u0631\u0633\u0627\u0644 \u0645\u0634\u062E\u0635 \u0646\u06CC\u0633\u062A." });
      }
    }));
  }
  return {
    sent,
    unlinked: students.size - contacts.length,
    failed: contacts.length - sent,
    inactive: audience.length - students.size,
    failures: failures.sort((a, b) => a.username.localeCompare(b.username))
  };
}
async function publishedNotice(quiz, teacher) {
  const course = quiz.course_name || teacher.course_name || "\u0646\u0627\u0645\u0631\u0627\u0644\u0628";
  const dueDate = quiz.deadline_at && new Date(Date.parse(quiz.deadline_at) - 1e3);
  const deadline = dueDate ? quizDate(dueDate) === quizDate() ? "\u067E\u0627\u06CC\u0627\u0646 \u0627\u0645\u0631\u0648\u0632 \u0628\u0647 \u0648\u0642\u062A \u062A\u0647\u0631\u0627\u0646" : formatQuizTime(dueDate.toISOString()) + " \u0628\u0647 \u0648\u0642\u062A \u062A\u0647\u0631\u0627\u0646" : null;
  const text = [
    `\u0622\u0632\u0645\u0648\u0646 \xAB${quiz.title}\xBB\u060C \u062A\u0648\u0633\u0637 \u0627\u0633\u062A\u0627\u062F ${teacher.first_name} ${teacher.last_name} \u0628\u0631\u0627\u06CC \u0634\u0645\u0627 \u062F\u0631 \u0633\u0627\u06CC\u062A \u062A\u0639\u0631\u06CC\u0641 \u0634\u062F.`,
    deadline ? `\u0645\u0647\u0644\u062A \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u0628\u0647 \u0622\u0632\u0645\u0648\u0646 \u062A\u0627 ${deadline} \u0627\u0633\u062A.` : "\u0622\u0632\u0645\u0648\u0646 \u0645\u0647\u0644\u062A \u062A\u0642\u0648\u06CC\u0645\u06CC \u0645\u0634\u062E\u0635\u06CC \u0646\u062F\u0627\u0631\u062F.",
    `\u062F\u0631\u0633 \xAB${course}\xBB \xB7 \u062A\u0639\u062F\u0627\u062F \u0633\u0624\u0627\u0644\u200C\u0647\u0627: ${quiz.content.length.toLocaleString("fa-IR")}`,
    quiz.duration_minutes ? `\u067E\u0633 \u0627\u0632 \u0634\u0631\u0648\u0639\u060C ${quiz.duration_minutes.toLocaleString("fa-IR")} \u062F\u0642\u06CC\u0642\u0647 \u0628\u0631\u0627\u06CC \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u062F\u0627\u0631\u06CC\u062F\u060C \u062A\u0627 \u0633\u0642\u0641 \u0645\u0647\u0644\u062A \u0622\u0632\u0645\u0648\u0646.` : ""
  ].filter(Boolean).join("\n");
  return quizNotice(quiz.audience, () => text, { text: "\u0648\u0631\u0648\u062F \u0628\u0647 \u0622\u0632\u0645\u0648\u0646", url: "https://ieaum.ir/panel/?quiz=" + quiz.id + "#quiz-" + quiz.id });
}
async function saveQuizDelivery(quiz, kind, work) {
  const delivery = await work.catch(() => null);
  await write("portal_quizzes", "PATCH", { [kind]: delivery ?? { unavailable: true } }, { id: "eq." + quiz.id, quiz_version: "eq." + quiz.quiz_version });
  return delivery;
}
function questionMarks(quiz, row) {
  let written = 0;
  return quiz.content.map((question, index) => question.type === "written" ? row.written_scores?.[written++] ?? null : row.archived_choice_points?.[index] ?? (question.correct === row.answers[index] ? pointsAsInteger(question.points ?? 1) : 0));
}
async function roster(quiz, select, includeNumbers = false) {
  if (!quiz.audience.length) return [];
  const [students, submissions] = await Promise.all([
    query("portal_profiles", {
      username: `in.(${quiz.audience.map((name) => `"${name}"`).join(",")})`,
      role: "eq.student",
      select: "id,username,first_name,last_name" + (includeNumbers ? ",student_number" : "")
    }),
    query("portal_submissions", { quiz_id: "eq." + quiz.id, select, limit: "100" })
  ]);
  const byUsername = new Map(students.map((student) => [student.username, student]));
  const byId = new Map(submissions.map((row) => [row.student_id, row]));
  return quiz.audience.map((username) => {
    const student = byUsername.get(username);
    return { username, student, submission: student ? byId.get(student.id) : void 0 };
  });
}
async function searchQuizStudents(body, canSeeNumber) {
  const term = studentNumber(field(body, "search")).toLowerCase().replace(/\s+/gu, " ");
  if (term.length > 80 || /[^\p{L}\p{M}\p{N} ._\u200c-]/u.test(term)) return { students: [], more: false };
  const offset = Number(body.offset ?? 0);
  if (!Number.isSafeInteger(offset) || offset < 0) throw new PortalError(422, "\u0635\u0641\u062D\u0647\u0654 \u0641\u0647\u0631\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const filters = term.split(" ").filter(Boolean).map((part) => {
    const match = `ilike.*${part.replaceAll("_", "\\_")}*`;
    return `or(username.${match},first_name.${match},last_name.${match}${canSeeNumber ? ",student_number." + match : ""})`;
  });
  const students = await query("portal_profiles", {
    role: "eq.student",
    active: "eq.true",
    select: "username,first_name,last_name" + (canSeeNumber ? ",student_number" : ""),
    order: "username.asc",
    ...filters.length ? { and: `(${filters.join(",")})` } : {},
    limit: "31",
    offset: String(offset)
  });
  return { students: students.slice(0, 30), more: students.length > 30 };
}
const quizManager = (profile) => Boolean(profile && (ownerAccount(profile) || profile.telegram_id && process.env.TELEGRAM_ADMIN_IDS?.trim() && admins().includes(profile.telegram_id)));
async function quizAction(action, body, profile) {
  const manager = body.management === true && await siteAllowed(profile, "legacy.quizzes", quizManager(profile));
  if (body.management === true && !manager) throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u062F\u06CC\u0631 IEAUM \u0644\u0627\u0632\u0645 \u0627\u0633\u062A.");
  return handleQuizAction(action, body, profile, manager);
}
function controlCenterQuizAction(action, body, profile) {
  return handleQuizAction(action, body, profile, true);
}
function delegatedQuizDraftAction(action, body, profile) {
  return handleQuizAction(action, body, profile, false, true);
}
async function handleQuizAction(action, body, profile, manager, delegatedDraft = false) {
  const teacher = profile.role === "teacher" || manager || delegatedDraft;
  const canSeeNumber = profile.role === "teacher" || ownerAccount(profile);
  const own = manager ? {} : { owner_id: `eq.${profile.id}` };
  const visible = { published: "eq.true", audience: `cs.{"${profile.username}"}` };
  if (action === "quiz:departure" && !teacher) {
    const id2 = field(body, "id");
    if (!uuidPattern.test(id2)) throw new PortalError(422, "\u0622\u0632\u0645\u0648\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    await limit("quiz-departure:" + profile.id, 40);
    const [quiz2] = await query(
      "portal_quizzes",
      { id: "eq." + id2, ...visible, select: "title,deadline_at,duration_minutes", limit: "1" }
    );
    if (!quiz2 || quiz2.deadline_at && Date.parse(quiz2.deadline_at) <= Date.now()) return { ok: true };
    const [submitted, starts] = await Promise.all([
      query("portal_submissions", { quiz_id: "eq." + id2, student_id: "eq." + profile.id, select: "quiz_id", limit: "1" }),
      quiz2.duration_minutes ? query("portal_quiz_starts", {
        quiz_id: "eq." + id2,
        student_id: "eq." + profile.id,
        expires_at: "gt." + (/* @__PURE__ */ new Date()).toISOString(),
        select: "quiz_id",
        limit: "1"
      }) : []
    ]);
    if (!submitted.length && (!quiz2.duration_minutes || starts.length)) {
      await recordDeparture("quiz", id2, profile.id, profile.first_name + " " + profile.last_name, quiz2.title).catch(() => {
      });
    }
    return { ok: true };
  }
  await limit(`quiz:${profile.id}`, 100);
  if (action === "quiz:generate") {
    if (!teacher) throw new PortalError(403, "\u0637\u0631\u062D \u0633\u0624\u0627\u0644 \u0641\u0642\u0637 \u0628\u0631\u0627\u06CC \u062D\u0633\u0627\u0628 \u0645\u062C\u0627\u0632 \u062A\u0639\u0631\u06CC\u0641 \u0622\u0632\u0645\u0648\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A.");
    return generateQuizQuestions(body, profile.id);
  }
  if (action.startsWith("quiz:group")) {
    if (!teacher) throw new PortalError(403, "\u06AF\u0631\u0648\u0647\u200C\u0647\u0627\u06CC \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u062F\u0631 \u067E\u0646\u0644 \u0627\u0633\u062A\u0627\u062F \u062F\u0631 \u062F\u0633\u062A\u0631\u0633\u200C\u0627\u0646\u062F.");
    return studentGroups(action, body, profile.id);
  }
  if (action === "quiz:students" && teacher) return searchQuizStudents(body, canSeeNumber);
  if (action === "quiz:student-lookup" && teacher) {
    const username = field(body, "username").trim().toLowerCase();
    if (!usernamePattern.test(username)) throw new PortalError(422, "\u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u062F\u0642\u06CC\u0642 \u062F\u0627\u0646\u0634\u062C\u0648 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    const [student] = await activeStudents([username]);
    if (!student) throw new PortalError(404, "\u062F\u0627\u0646\u0634\u062C\u0648\u06CC \u0641\u0639\u0627\u0644\u06CC \u0628\u0627 \u0627\u06CC\u0646 \u0646\u0627\u0645 \u06A9\u0627\u0631\u0628\u0631\u06CC \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
    return { student };
  }
  if (action === "quiz:list") {
    const offset = manager ? Number(body.offset ?? 0) : 0;
    if (!Number.isSafeInteger(offset) || offset < 0 || offset > 5e3) throw new PortalError(422, "\u0635\u0641\u062D\u0647\u0654 \u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const quizzes = await query("portal_quizzes", {
      ...teacher ? own : visible,
      select: quizFields + ",results_confirmed_at" + (teacher ? ",notify_telegram,invitation_delivery,result_delivery" : "") + (manager ? ",portal_profiles!portal_quizzes_owner_id_fkey(first_name,last_name)" : ""),
      order: manager ? "created_at.desc,id.desc" : "created_at.desc",
      limit: manager ? "51" : "50",
      ...offset ? { offset: String(offset) } : {}
    });
    if (teacher) return { quizzes: quizzes.slice(0, 50), results: [], courseName: profile.course_name ?? "", ...manager ? { more: quizzes.length > 50 && offset < 5e3 } : {} };
    const requested = field(body, "quiz");
    if (uuidPattern.test(requested) && !quizzes.some((quiz2) => quiz2.id === requested)) {
      const [linked] = await query("portal_quizzes", { id: "eq." + requested, ...visible, select: quizFields + ",results_confirmed_at", limit: "1" });
      if (linked) quizzes.unshift(linked);
    }
    const byId = new Map(quizzes.map((quiz2) => [quiz2.id, quiz2.content]));
    const submissions = quizzes.length ? await query("portal_submissions", {
      student_id: `eq.${profile.id}`,
      quiz_id: `in.(${quizzes.map(({ id: id2 }) => id2).join(",")})`,
      select: "quiz_id,score,written_scores"
    }) : [];
    const results = submissions.map(({ quiz_id, score, written_scores }) => ({
      quiz_id,
      ...gradeSummary(byId.get(quiz_id) ?? [], score, written_scores ?? null)
    }));
    const starts = quizzes.some((quiz2) => quiz2.duration_minutes) ? await query("portal_quiz_starts", {
      student_id: `eq.${profile.id}`,
      select: "quiz_id,expires_at",
      quiz_id: `in.(${quizzes.map(({ id: id2 }) => id2).join(",")})`
    }) : [];
    const now = Date.now();
    return { quizzes: quizzes.map(({ audience: _audience, content, ...quiz2 }) => {
      const expiresAt = starts.find((start) => start.quiz_id === quiz2.id)?.expires_at ?? null;
      const available = (!quiz2.deadline_at || Date.parse(quiz2.deadline_at) > now) && (!quiz2.duration_minutes || expiresAt && Date.parse(expiresAt) > now);
      return {
        ...quiz2,
        expiresAt,
        reviewExpiresAt: reviewExpires(quiz2),
        questionCount: content.length,
        maxScore: quizMaxScore(content),
        content: available ? studentQuestions(content) : []
      };
    }), results, serverNow: now };
  }
  if ((action === "quiz:create" || action === "quiz:update") && teacher) {
    const title = field(body, "title").trim();
    const course_name = field(body, "courseName").trim() || profile.course_name;
    if (!course_name || course_name.length > 120 || /[\p{Cc}\p{Cf}]/u.test(course_name.replaceAll("\u200C", ""))) {
      throw new PortalError(422, "\u0646\u0627\u0645 \u062F\u0631\u0633 \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    }
    const date = field(body, "dueDate");
    const deadline_at = date ? endOfQuizDate(date) : null;
    if (date && (!deadline_at || Date.parse(deadline_at) <= Date.now())) throw new PortalError(422, "\u0645\u0647\u0644\u062A \u0622\u0632\u0645\u0648\u0646 \u0628\u0627\u06CC\u062F \u062F\u0631 \u0622\u06CC\u0646\u062F\u0647 \u0628\u0627\u0634\u062F.");
    const duration = field(body, "durationMinutes");
    if (duration && (!/^\d{1,3}$/.test(duration) || Number(duration) < 1 || Number(duration) > 480)) {
      throw new PortalError(422, "\u0645\u062F\u062A \u0622\u0632\u0645\u0648\u0646 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F4\u06F8\u06F0 \u062F\u0642\u06CC\u0642\u0647 \u0628\u0627\u0634\u062F.");
    }
    const duration_minutes = duration ? Number(duration) : null;
    if (!title || title.length > 120) throw new PortalError(422, "\u0639\u0646\u0648\u0627\u0646 \u0622\u0632\u0645\u0648\u0646 \u0628\u0627\u06CC\u062F \u0628\u06CC\u0646 \u06F1 \u062A\u0627 \u06F1\u06F2\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0627\u0634\u062F.");
    const content = validatedQuestions(body.questions);
    const { audience } = await validateAudience(field(body, "audience"));
    const notification = typeof body.notifyTelegram === "boolean" ? { notify_telegram: body.notifyTelegram } : {};
    const draft = { title, audience, content, course_name, deadline_at, duration_minutes, ...notification };
    if (action === "quiz:update") {
      const id2 = field(body, "id");
      if (!uuidPattern.test(id2)) throw new PortalError(422, "\u0622\u0632\u0645\u0648\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      if (manager) {
        if (!await rpc("portal_edit_quiz_as_manager", { p_quiz: id2, p_values: draft })) {
          throw new PortalError(409, "\u0627\u06AF\u0631 \u0622\u0632\u0645\u0648\u0646 \u0634\u0631\u0648\u0639 \u0634\u062F\u0647 \u06CC\u0627 \u067E\u0627\u0633\u062E \u062F\u0627\u0631\u062F\u060C \u067E\u06CC\u0634 \u0627\u0632 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u0622\u0646 \u0631\u0627 \u0628\u0627\u0632\u0646\u0634\u0627\u0646\u06CC \u06A9\u0646\u06CC\u062F.");
        }
        return { ok: true, id: id2 };
      }
      const updated = await write("portal_quizzes", "PATCH", draft, {
        id: `eq.${id2}`,
        ...own,
        published: "eq.false",
        select: "id"
      });
      if (!updated.length) throw new PortalError(409, "\u0641\u0642\u0637 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633\u200C\u0647\u0627\u06CC \u062E\u0648\u062F\u062A\u0627\u0646 \u0642\u0627\u0628\u0644 \u0648\u06CC\u0631\u0627\u06CC\u0634\u200C\u0627\u0646\u062F.");
      return { ok: true, id: id2 };
    } else {
      const [saved] = await write("portal_quizzes", "POST", { owner_id: profile.id, ...draft }, { select: "id" });
      return { ok: true, id: saved?.id };
    }
  }
  const id = field(body, "id");
  if (!uuidPattern.test(id)) throw new PortalError(422, "\u0622\u0632\u0645\u0648\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const [quiz] = await query("portal_quizzes", {
    id: `eq.${id}`,
    ...teacher ? own : visible,
    select: quizFields + ",results_confirmed_at" + (teacher ? ",notify_telegram" : "")
  });
  if (!quiz) throw new PortalError(404, "\u0622\u0632\u0645\u0648\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  if (!teacher && (action === "quiz:start" || action === "quiz:submit") && body.version !== void 0 && body.version !== quiz.quiz_version) {
    throw new PortalError(409, "\u0622\u0632\u0645\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u0635\u0641\u062D\u0647 \u0631\u0627 \u062A\u0627\u0632\u0647\u200C\u0633\u0627\u0632\u06CC \u06A9\u0646\u06CC\u062F.");
  }
  if (action === "quiz:publish" && teacher) {
    if (quiz.deadline_at && Date.parse(quiz.deadline_at) <= Date.now()) throw new PortalError(422, "\u0645\u0647\u0644\u062A \u0622\u0632\u0645\u0648\u0646 \u06AF\u0630\u0634\u062A\u0647 \u0627\u0633\u062A. \u0627\u0628\u062A\u062F\u0627 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u0631\u0627 \u0648\u06CC\u0631\u0627\u06CC\u0634 \u06A9\u0646\u06CC\u062F.");
    const [published] = await write("portal_quizzes", "PATCH", { published: true }, {
      id: `eq.${id}`,
      ...own,
      published: "eq.false",
      select: manager ? quizFields + ",owner_id" : quizFields
    });
    if (!published) return { ok: true };
    if ((typeof body.notifyTelegram === "boolean" ? body.notifyTelegram : quiz.notify_telegram) === false) {
      return { ok: true, notificationsSkipped: true };
    }
    const author = manager && published.owner_id && published.owner_id !== profile.id ? (await query("portal_profiles", { id: "eq." + published.owner_id, select: "first_name,last_name,course_name", limit: "1" }).catch(() => []))[0] ?? profile : profile;
    return { ok: true, delivery: await saveQuizDelivery(published, "invitation_delivery", publishedNotice(published, author)) };
  }
  if (teacher && action === "quiz:close") {
    const now = (/* @__PURE__ */ new Date()).toISOString();
    const closed = await write("portal_quizzes", "PATCH", { deadline_at: now }, {
      id: "eq." + id,
      ...own,
      published: "eq.true",
      or: `(deadline_at.is.null,deadline_at.gt.${now})`,
      select: "id"
    });
    if (!closed.length) throw new PortalError(409, "\u0627\u06CC\u0646 \u0622\u0632\u0645\u0648\u0646 \u062F\u06CC\u06AF\u0631 \u0628\u0627\u0632 \u0646\u06CC\u0633\u062A.");
    return { ok: true };
  }
  if (manager && action === "quiz:reset") {
    if (!await rpc("portal_reset_quiz", { p_quiz: id })) throw new PortalError(404, "\u0622\u0632\u0645\u0648\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    return { ok: true };
  }
  if (manager && (action === "quiz:delete-draft" || action === "quiz:delete")) {
    const removed = await write("portal_quizzes", "DELETE", void 0, {
      id: "eq." + id,
      ...action === "quiz:delete-draft" ? { published: "eq.false" } : {},
      select: "id"
    });
    if (!removed.length) throw new PortalError(409, "\u0627\u06CC\u0646 \u0622\u0632\u0645\u0648\u0646 \u062F\u06CC\u06AF\u0631 \u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633 \u0646\u06CC\u0633\u062A.");
    return { ok: true };
  }
  if (action === "quiz:start" && !teacher) {
    const expiresAt = await rpc("portal_start_quiz", { p_quiz: id, p_student: profile.id });
    const serverNow = Date.now();
    if (!expiresAt || Date.parse(expiresAt) <= serverNow) throw new PortalError(409, "\u0622\u0632\u0645\u0648\u0646 \u0628\u0633\u062A\u0647 \u0627\u0633\u062A \u06CC\u0627 \u0645\u0647\u0644\u062A \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u062A\u0645\u0627\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A.");
    return { expiresAt, serverNow, content: studentQuestions(quiz.content) };
  }
  if (action === "quiz:report" && !teacher) {
    const expires = reviewExpires(quiz);
    if (!quiz.deadline_at || Date.parse(quiz.deadline_at) > Date.now()) throw new PortalError(409, "\u06A9\u0627\u0631\u0646\u0627\u0645\u0647\u0654 \u0633\u0624\u0627\u0644\u200C\u0647\u0627 \u067E\u0633 \u0627\u0632 \u067E\u0627\u06CC\u0627\u0646 \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u0628\u0627\u0632 \u0645\u06CC\u200C\u0634\u0648\u062F.");
    if (!expires || expires <= Date.now()) throw new PortalError(410, "\u0645\u0647\u0644\u062A \u0633\u0647\u200C\u0631\u0648\u0632\u0647\u0654 \u0645\u0634\u0627\u0647\u062F\u0647\u0654 \u067E\u0627\u0633\u062E\u200C\u0647\u0627 \u062A\u0645\u0627\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A.");
    const [submission] = await query("portal_submissions", {
      quiz_id: "eq." + id,
      student_id: "eq." + profile.id,
      select: "answers,score,written_scores,archived_choice_points",
      limit: "1"
    });
    if (!submission || submission.archived_choice_points) throw new PortalError(404, "\u067E\u0627\u0633\u062E \u0634\u0645\u0627 \u0628\u0631\u0627\u06CC \u0627\u06CC\u0646 \u0622\u0632\u0645\u0648\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    const marks = questionMarks(quiz, submission);
    return { questions: quiz.content.map((question, index) => {
      const answer = submission.answers[index];
      const points = marks[index];
      return {
        prompt: question.prompt,
        type: question.type ?? "choice",
        points: points === null ? null : points / 100,
        max: question.points ?? 1,
        ...question.type === "written" ? { answer, correctAnswer: question.modelAnswer } : { answer: typeof answer === "number" ? question.options[answer] : "", correctAnswer: question.options[question.correct], correct: answer === question.correct }
      };
    }) };
  }
  if (action === "quiz:results" && teacher) {
    const rows = await roster(quiz, "student_id,score,submitted_at,written_scores");
    return { confirmedAt: quiz.results_confirmed_at, canExport: canSeeNumber, results: rows.map(({ username, student, submission }) => ({
      username,
      portal_profiles: { first_name: student?.first_name ?? username, last_name: student?.last_name ?? "" },
      submitted_at: submission?.submitted_at ?? null,
      ...submission ? gradeSummary(quiz.content, submission.score, submission.written_scores ?? null) : {}
    })) };
  }
  if (action === "quiz:csv" && teacher) {
    if (!canSeeNumber) throw new PortalError(403, "\u062E\u0631\u0648\u062C\u06CC \u0634\u0627\u0645\u0644 \u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0641\u0642\u0637 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0627\u0633\u062A\u0627\u062F \u06CC\u0627 \u0645\u0627\u0644\u06A9 \u0633\u0627\u0645\u0627\u0646\u0647 \u0627\u0633\u062A.");
    const rows = await roster(quiz, "student_id,score,submitted_at,answers,written_scores,archived_choice_points", true);
    const headings = quiz.content.flatMap((_, i) => [`\u0633\u0624\u0627\u0644 ${i + 1}`, `\u0646\u0648\u0639 \u0633\u0624\u0627\u0644 ${i + 1}`, `\u0628\u0627\u0631\u0645 \u06A9\u0633\u0628\u200C\u0634\u062F\u0647\u0654 \u0633\u0624\u0627\u0644 ${i + 1}`]);
    return { csv: csvText([["\u0631\u062F\u06CC\u0641", "\u0646\u0627\u0645 \u0648 \u0646\u0627\u0645 \u062E\u0627\u0646\u0648\u0627\u062F\u06AF\u06CC", "\u0634\u0645\u0627\u0631\u0647 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC", "\u0648\u0636\u0639\u06CC\u062A", "\u0646\u0645\u0631\u0647", "\u0627\u0632", ...headings], ...rows.map(({ username, student, submission }, i) => {
      const marks = submission && questionMarks(quiz, submission);
      const grade = submission && gradeSummary(quiz.content, submission.score, submission.written_scores ?? null);
      return [
        i + 1,
        student ? `${student.first_name} ${student.last_name}` : username,
        student?.student_number ?? "",
        !submission ? "\u0634\u0631\u06A9\u062A \u0646\u06A9\u0631\u062F\u0647" : grade?.pending ? "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u062A\u0635\u062D\u06CC\u062D" : "\u067E\u0627\u0633\u062E \u062B\u0628\u062A \u0634\u062F\u0647",
        grade?.score ?? "",
        quizMaxScore(quiz.content),
        ...quiz.content.flatMap((question, index) => [
          question.prompt,
          question.type === "written" ? "\u062A\u0634\u0631\u06CC\u062D\u06CC" : "\u062A\u0633\u062A\u06CC",
          marks?.[index] == null ? "" : marks[index] / 100
        ])
      ];
    })]) };
  }
  if (action === "quiz:finalize" && teacher) {
    const state = await rpc("portal_confirm_quiz_results", { p_quiz: id, p_version: quiz.quiz_version });
    if (state === "open") throw new PortalError(409, "\u0627\u0628\u062A\u062F\u0627 \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u0628\u0647 \u0622\u0632\u0645\u0648\u0646 \u0631\u0627 \u067E\u0627\u06CC\u0627\u0646 \u062F\u0647\u06CC\u062F.");
    if (state === "pending") throw new PortalError(409, "\u0627\u0628\u062A\u062F\u0627 \u067E\u0627\u0633\u062E\u200C\u0647\u0627\u06CC \u062A\u0634\u0631\u06CC\u062D\u06CC \u0647\u0645\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u0627\u0646 \u0634\u0631\u06A9\u062A\u200C\u06A9\u0646\u0646\u062F\u0647 \u0631\u0627 \u062A\u0635\u062D\u06CC\u062D \u06A9\u0646\u06CC\u062F.");
    if (state !== "new") return { alreadyConfirmed: true };
    const messages = roster(quiz, "student_id,score,submitted_at,written_scores").then((rows) => {
      const scores = new Map(rows.flatMap(({ username, submission }) => submission ? [[username, gradeSummary(quiz.content, submission.score, submission.written_scores ?? null)]] : []));
      return quizNotice([...scores.keys()], (username) => {
        const score = scores.get(username);
        return `\u0646\u0645\u0631\u0647\u0654 \u0646\u0647\u0627\u06CC\u06CC \u0622\u0632\u0645\u0648\u0646 \xAB${quiz.title}\xBB
${score.score.toLocaleString("fa-IR")} \u0627\u0632 ${score.maxScore.toLocaleString("fa-IR")}`;
      }, { text: "\u06A9\u0627\u0631\u0646\u0627\u0645\u0647 \u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627\u06CC \u0645\u0646", url: "https://ieaum.ir/panel/?report=1&quiz=" + id }, "final-grade");
    });
    const delivery = await saveQuizDelivery(quiz, "result_delivery", messages);
    return { confirmed: true, delivery };
  }
  if (action === "quiz:grading" && teacher) {
    const written = writtenQuestions(quiz.content);
    const identity = "first_name,last_name" + (canSeeNumber ? ",student_number" : "");
    const expires = reviewExpires(quiz);
    const expired = expires !== null && expires <= Date.now();
    const rows = await query("portal_submissions", {
      quiz_id: `eq.${id}`,
      select: "score,submitted_at,student_id,written_scores" + (written.length && !expired ? ",answers" : "") + ",portal_profiles(" + identity + ")",
      order: "submitted_at.desc",
      limit: "100"
    });
    return { confirmedAt: quiz.results_confirmed_at, results: rows.map((row) => ({
      submitted_at: row.submitted_at,
      portal_profiles: row.portal_profiles,
      ...gradeSummary(quiz.content, row.score, row.written_scores ?? null),
      ...written.length ? { studentId: row.student_id, written: written.map((question, index) => ({
        prompt: question.prompt,
        modelAnswer: question.modelAnswer,
        answer: expired ? void 0 : row.answers[question.index],
        expired,
        points: question.points ?? 1,
        grade: row.written_scores ? row.written_scores[index] / 100 : void 0
      })) } : {}
    })) };
  }
  if (action === "quiz:grade" && teacher) {
    const student = field(body, "studentId");
    const questions = writtenQuestions(quiz.content);
    const grades = body.grades;
    if (!uuidPattern.test(student) || !questions.length || !Array.isArray(grades) || grades.length !== questions.length || grades.some((grade, index) => grade !== 0 && (!validQuizPoints(grade) || grade > (questions[index].points ?? 1)))) {
      throw new PortalError(422, "\u0646\u0645\u0631\u0647\u0654 \u0647\u0645\u0647\u0654 \u067E\u0627\u0633\u062E\u200C\u0647\u0627\u06CC \u062A\u0634\u0631\u06CC\u062D\u06CC \u0631\u0627 \u0628\u06CC\u0646 \u0635\u0641\u0631 \u0648 \u0628\u0627\u0631\u0645 \u0647\u0645\u0627\u0646 \u0633\u0624\u0627\u0644 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
    }
    const scope = { quiz_id: "eq." + id, student_id: "eq." + student };
    const [submission] = await query("portal_submissions", { ...scope, select: "answers,score,written_scores,submitted_at,archived_choice_points", limit: "1" });
    if (!submission || !quiz.published) throw new PortalError(404, "\u067E\u0627\u0633\u062E \u0622\u0632\u0645\u0648\u0646 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    const manual = grades.map(pointsAsInteger);
    const previous = submission.written_scores ?? null;
    const choices = submission.archived_choice_points?.reduce((sum, value) => sum + (value ?? 0), 0) ?? choiceScore(quiz.content, submission.answers);
    const score = choices + manual.reduce((sum, value) => sum + value, 0);
    const saved = await rpc("portal_save_quiz_grades", {
      p_quiz: id,
      p_version: quiz.quiz_version,
      p_student: student,
      p_submitted: submission.submitted_at,
      p_previous: previous,
      p_grades: manual,
      p_score: score
    });
    if (!saved) throw new PortalError(409, "\u0646\u062A\u06CC\u062C\u0647\u0654 \u0622\u0632\u0645\u0648\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0647 \u0627\u0633\u062A. \u0641\u0647\u0631\u0633\u062A \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0646\u06CC\u062F.");
    return { ok: true, ...gradeSummary(quiz.content, score, manual) };
  }
  if (action === "quiz:submit" && !teacher) {
    const answers = body.answers;
    if (!Array.isArray(answers) || answers.length !== quiz.content.length || answers.some((answer, index) => quiz.content[index].type === "written" ? typeof answer !== "string" || answer.length > 1200 : typeof answer !== "number" || !Number.isInteger(answer) || answer < 0 || answer > 3)) {
      throw new PortalError(422, "\u06AF\u0632\u06CC\u0646\u0647\u0654 \u0633\u0624\u0627\u0644\u200C\u0647\u0627\u06CC \u062A\u0633\u062A\u06CC \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F \u0648 \u067E\u0627\u0633\u062E \u062A\u0634\u0631\u06CC\u062D\u06CC \u0631\u0627 \u062D\u062F\u0627\u06A9\u062B\u0631 \u062F\u0631 \u06F1\u06F2\u06F0\u06F0 \u0646\u0648\u06CC\u0633\u0647 \u0628\u0646\u0648\u06CC\u0633\u06CC\u062F.");
    }
    const points = choiceScore(quiz.content, answers);
    const score = weighted(quiz.content) ? points : points / 100;
    const saved = await rpc("portal_submit_quiz_checked", {
      p_quiz: id,
      p_student: profile.id,
      p_answers: answers,
      p_score: score,
      p_version: quiz.quiz_version
    });
    if (saved === null) throw new PortalError(409, "\u0622\u0632\u0645\u0648\u0646 \u0634\u0631\u0648\u0639 \u0646\u0634\u062F\u0647 \u06CC\u0627 \u0645\u0647\u0644\u062A \u067E\u0627\u0633\u062E\u200C\u06AF\u0648\u06CC\u06CC \u062A\u0645\u0627\u0645 \u0634\u062F\u0647 \u0627\u0633\u062A.");
    if (quiz.content.some((question) => question.type === "written")) {
      const [result] = await query("portal_submissions", {
        quiz_id: "eq." + id,
        student_id: "eq." + profile.id,
        select: "score,written_scores",
        limit: "1"
      });
      return gradeSummary(quiz.content, result?.score ?? saved, result?.written_scores ?? null);
    }
    return { score: weighted(quiz.content) ? saved / 100 : saved };
  }
  throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0647 \u0627\u06CC\u0646 \u0639\u0645\u0644\u06CC\u0627\u062A \u0645\u062C\u0627\u0632 \u0646\u06CC\u0633\u062A.");
}
export {
  controlCenterQuizAction,
  delegatedQuizDraftAction,
  quizAction,
  quizManager,
  searchQuizStudents,
  studentGroups,
  validateAudience
};
