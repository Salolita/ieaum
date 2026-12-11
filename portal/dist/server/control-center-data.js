import { availableRoom } from "./erae-owner.js";
import { currentWeek } from "./bot-services.js";
import { liveCodeUrl } from "../live-code.js";
import { managementOwner, presenceDay } from "./presence.js";
import { digest, PortalError, query, rpc, setting, studentNumber, uuidPattern } from "./portal-store.js";
import { usageServices } from "./service-access-notices.js";
const pageSize = 25;
const roles = { student: "\u062F\u0627\u0646\u0634\u062C\u0648", teacher: "\u0627\u0633\u062A\u0627\u062F" };
const services = { presentation: "\u0627\u0631\u0627\u0626\u0647\u200C\u0637\u0648\u0631\u06CC", quiz: "\u0622\u0632\u0645\u0648\u0646", livecode: "\u0627\u062C\u0631\u0627\u06CC \u0632\u0646\u062F\u0647 \u06A9\u062F" };
const states = {
  approved: "\u062A\u0623\u06CC\u06CC\u062F\u0634\u062F\u0647",
  pending: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631",
  rejected: "\u0631\u062F\u0634\u062F\u0647",
  public: "\u0639\u0645\u0648\u0645\u06CC",
  private: "\u062E\u0635\u0648\u0635\u06CC",
  draft: "\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633",
  sending: "\u062F\u0631 \u0635\u0641",
  sent: "\u0627\u0631\u0633\u0627\u0644\u200C\u0634\u062F\u0647",
  failed: "\u0646\u0627\u0645\u0648\u0641\u0642",
  unavailable: "\u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A",
  uncertain: "\u0646\u0627\u0645\u0634\u062E\u0635",
  open: "\u0628\u0627\u0632",
  matched: "\u062A\u0637\u0628\u06CC\u0642\u200C\u0634\u062F\u0647",
  cancelled: "\u0644\u063A\u0648\u0634\u062F\u0647",
  waiting: "\u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631 \u0628\u0627\u0632\u06CC\u06A9\u0646",
  playing: "\u062F\u0631 \u062D\u0627\u0644 \u0628\u0627\u0632\u06CC",
  finished: "\u067E\u0627\u06CC\u0627\u0646\u200C\u06CC\u0627\u0641\u062A\u0647",
  closed: "\u0628\u0633\u062A\u0647",
  ranked: "\u0627\u0645\u062A\u06CC\u0627\u0632\u06CC",
  casual: "\u062F\u0648\u0631\u0647\u0645\u06CC",
  skill: "\u0645\u0647\u0627\u0631\u062A",
  course: "\u062F\u0631\u0633"
};
const label = (value) => states[value] ?? value;
const fullName = (record) => record ? [record.first_name, record.last_name].filter(Boolean).join(" ") : null;
const timestamp = new Intl.DateTimeFormat("fa-IR", { timeZone: "Asia/Tehran", dateStyle: "medium", timeStyle: "short" });
const localStamp = (value) => value && Number.isFinite(Date.parse(value)) ? timestamp.format(new Date(value)) : null;
const dayValid = (day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0, 10) === day;
function shift(day, delta) {
  const date = /* @__PURE__ */ new Date(day + "T00:00:00Z");
  date.setUTCDate(date.getUTCDate() + delta);
  return date.toISOString().slice(0, 10);
}
const rangeDays = { today: 1, "7d": 7, "30d": 30, "90d": 90 };
async function serviceUsage(range) {
  if (typeof range !== "string" || !Object.hasOwn(rangeDays, range)) throw new PortalError(422, "\u0628\u0627\u0632\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const { eligible, counts } = await rpc("portal_student_service_usage", {
    p_days: rangeDays[range]
  });
  return { eligible, services: usageServices.map(([service, label2]) => ({ service, label: label2, users: counts[service] ?? 0 })) };
}
async function serviceTimeUsage(range) {
  const days = range === "all" ? null : typeof range === "string" && Object.hasOwn(rangeDays, range) ? rangeDays[range] : void 0;
  if (days === void 0) throw new PortalError(422, "\u0628\u0627\u0632\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const counts = await rpc("portal_service_time_summary", { p_days: days });
  const empty = { users: 0, webSeconds: 0, botSeconds: 0, estimatedSeconds: 0, attendances: 0 };
  return { services: usageServices.map(([service, label2]) => ({ service, label: label2, ...counts[service] ?? empty })) };
}
function rangeFilter(value, column) {
  const days = rangeDays[value];
  if (!Number.isInteger(days)) throw new PortalError(422, "\u0628\u0627\u0632\u0647\u0654 \u06AF\u0632\u0627\u0631\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const day = presenceDay();
  return { and: `(${column}.gte.${shift(day, 1 - days)}T00:00:00+03:30,${column}.lt.${shift(day, 1)}T00:00:00+03:30)` };
}
function paginate(input) {
  const page = input.page ?? 1;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 1 || page > 1e3) {
    throw new PortalError(422, "\u0634\u0645\u0627\u0631\u0647\u0654 \u0635\u0641\u062D\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  return { size: pageSize, limit: String(pageSize + 1), offset: String((page - 1) * pageSize), page };
}
function search(input, fields) {
  if (input.search === void 0 || input.search === "") return {};
  if (typeof input.search !== "string" || input.search.length > 100) throw new PortalError(422, "\u0639\u0628\u0627\u0631\u062A \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  const term = studentNumber(input.search.normalize("NFKC")).trim().replace(/\s+/gu, " ");
  if (!term) return {};
  if (!/^[\p{L}\p{M}\p{N}\s._\-\u200c]+$/u.test(term)) throw new PortalError(422, "\u0628\u0631\u0627\u06CC \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u0646\u0627\u0645 \u06CC\u0627 \u0634\u0645\u0627\u0631\u0647\u0654 \u0645\u0639\u062A\u0628\u0631 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  const pattern = (value) => JSON.stringify("%" + value.replaceAll("_", "\\_") + "%");
  const parts = term.split(" ");
  const combined = fields.includes("first_name") && parts.length <= 8 ? parts.slice(1).map((_, index) => `and(first_name.ilike.${pattern(parts.slice(0, index + 1).join(" "))},last_name.ilike.${pattern(parts.slice(index + 1).join(" "))})`) : [];
  return { or: "(" + [...fields.map((key) => `${key}.ilike.${pattern(term)}`), ...combined].join(",") + ")" };
}
function choice(input, key, allowed, column = key) {
  const value = input[key];
  if (value === void 0 || value === "") return {};
  if (typeof value !== "string" || !allowed.includes(value)) throw new PortalError(422, "\u0641\u06CC\u0644\u062A\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  return { [column]: "eq." + value };
}
async function pageRows(table, filters, input, project) {
  const { size, limit, offset, page } = paginate(input);
  const rows = await query(table, { ...filters, limit, offset });
  return { rows: rows.slice(0, size).map(project), more: rows.length > size && page < 1e3 };
}
async function jetonRecipients(term, id, includeNumbers = true) {
  const searchable = ["username", "first_name", "last_name", ...includeNumbers ? ["student_number"] : []];
  const rows = await query("portal_profiles", {
    select: "id," + searchable.join(","),
    active: "eq.true",
    review_status: "eq.approved",
    order: "last_name.asc,first_name.asc,id.asc",
    limit: id ? "1" : "13",
    ...id ? { id: "eq." + id } : search({ search: term }, searchable)
  });
  return {
    rows: rows.slice(0, 12).map((row) => ({ id: row.id, name: fullName(row) ?? row.username, username: row.username, studentNumber: includeNumbers ? row.student_number : null })),
    more: rows.length > 12
  };
}
async function accountRows(input, pending, includeNumbers = true) {
  const ownerTelegram = managementOwner().telegram;
  const searchable = ["username", "first_name", "last_name", ...includeNumbers ? ["student_number"] : []];
  return pageRows("portal_profiles", {
    select: "id," + searchable.join(",") + ",active,role,review_status,telegram_id,requested_at",
    order: "requested_at.desc,id.desc",
    ...search(input, searchable),
    ...choice(input, "role", ["student", "teacher"]),
    ...pending ? { active: "eq.false", review_status: "eq.pending", ...input.range ? rangeFilter(input.range, "requested_at") : {} } : { ...choice(input, "active", ["true", "false"]), ...choice(input, "review_status", ["approved", "pending", "rejected"]) }
  }, input, (row) => ({
    id: row.id,
    cells: [
      fullName(row),
      row.username,
      includeNumbers ? row.student_number : null,
      roles[row.role],
      label(row.review_status),
      row.active ? "\u0641\u0639\u0627\u0644" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644",
      row.telegram_id ? "\u0645\u062A\u0635\u0644" : "\u062C\u062F\u0627",
      localStamp(row.requested_at)
    ],
    actions: pending ? ["approve", "reject"] : row.review_status === "approved" && row.telegram_id !== ownerTelegram ? [row.active ? "disable" : "enable"] : []
  }));
}
async function comments(input) {
  return pageRows(
    "portal_site_comments",
    {
      select: "id,author_name,visibility,message,admin_reply,created_at",
      order: "created_at.desc,id.desc",
      ...search(input, ["author_name", "message"]),
      ...choice(input, "visibility", ["public", "private"]),
      ...input.range ? rangeFilter(input.range, "created_at") : {},
      ...input.unanswered === true ? { admin_reply: "is.null" } : {}
    },
    input,
    (row) => ({
      id: row.id,
      cells: [row.author_name, label(row.visibility), row.message, row.admin_reply, localStamp(row.created_at)],
      actions: ["reply", "delete"]
    })
  );
}
function presentations(input) {
  return pageRows("erae_rooms", {
    ...availableRoom(),
    select: "id,title,owner:portal_profiles(first_name,last_name),published,moderation_disabled,page_count,expires_at",
    order: "created_at.desc,id.desc",
    ...input.search ? { title: "ilike." + textPattern(input.search) } : {},
    ...choice(input, "published", ["true", "false"]),
    ...choice(input, "moderation_disabled", ["true", "false"])
  }, input, (row) => ({
    id: row.id,
    cells: [
      row.title,
      fullName(row.owner),
      row.published ? "\u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647" : "\u067E\u06CC\u0634\u200C\u0646\u0648\u06CC\u0633",
      row.moderation_disabled ? "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644" : "\u0641\u0639\u0627\u0644",
      row.page_count,
      localStamp(row.expires_at)
    ],
    actions: [...row.published ? ["participants"] : [], row.moderation_disabled ? "enable" : "disable", "delete"]
  }));
}
function textPattern(value) {
  if (typeof value !== "string" || value.length > 100 || !/^[\p{L}\p{M}\p{N}\s._\-\u200c]+$/u.test(value)) {
    throw new PortalError(422, "\u0639\u0628\u0627\u0631\u062A \u062C\u0633\u062A\u200C\u0648\u062C\u0648 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  return "%" + value.trim().replaceAll("_", "\\_") + "%";
}
function departures(input) {
  const day = input.day ?? presenceDay();
  if (typeof day !== "string" || !dayValid(day)) throw new PortalError(422, "\u062A\u0627\u0631\u06CC\u062E \u06AF\u0632\u0627\u0631\u0634 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  return pageRows(
    "portal_presence_events",
    {
      day: "eq." + day,
      mode: "eq.report",
      select: "id,attendee_name,service,session_title,created_at",
      order: "created_at.desc,id.desc",
      ...choice(input, "service", ["presentation", "quiz", "livecode"])
    },
    input,
    (row) => ({ id: row.id, cells: [row.attendee_name, services[row.service], row.session_title, localStamp(row.created_at)] })
  );
}
function talent(input) {
  if (input.kind === "delivery") return pageRows(
    "portal_talent_deliveries",
    {
      select: "id,state,kind,attempts,created_at",
      order: "created_at.desc,id.desc",
      ...input.range ? rangeFilter(input.range, "created_at") : {}
    },
    input,
    (row) => ({
      id: row.id,
      cells: [{ offer: "\u067E\u06CC\u0634\u0646\u0647\u0627\u062F", matched: "\u062A\u0637\u0628\u06CC\u0642", relay: "\u0627\u0631\u0633\u0627\u0644 \u067E\u06CC\u0627\u0645" }[row.kind] ?? row.kind, label(row.state), row.attempts, localStamp(row.created_at)]
    })
  );
  if (input.kind === "skills") return pageRows(
    "portal_talent_skills",
    {
      select: "owner_id,topic_id,title,updated_at",
      order: "updated_at.desc,owner_id.asc,topic_id.asc",
      ...input.range ? rangeFilter(input.range, "updated_at") : {}
    },
    input,
    (row) => ({ id: digest([row.owner_id, row.topic_id].join(":")), cells: [row.title, localStamp(row.updated_at)] })
  );
  return pageRows("portal_talent_requests", {
    select: "id,title,state,kind,created_at",
    order: "created_at.desc,id.desc",
    ...search(input, ["title"]),
    ...choice(input, "state", ["open", "matched", "cancelled"]),
    ...input.range ? rangeFilter(input.range, "created_at") : {}
  }, input, (row) => ({ id: row.id, cells: [row.title, label(row.kind), label(row.state), localStamp(row.created_at)] }));
}
function menchak(input) {
  return pageRows(
    "portal_control_center_menchak_rooms",
    {
      select: "id,title,status,mode,capacity,touched_at,player_count",
      order: "touched_at.desc,id.desc",
      ...choice(input, "status", ["waiting", "playing", "finished", "closed"]),
      ...choice(input, "mode", ["casual", "ranked"]),
      ...input.range ? rangeFilter(input.range, "touched_at") : {}
    },
    input,
    (row) => ({
      id: row.id,
      cells: [row.title, label(row.mode), label(row.status), row.player_count, row.capacity, localStamp(row.touched_at)]
    })
  );
}
function menchakResults(input) {
  return pageRows(
    "portal_control_center_menchak_results",
    {
      select: "room_id,title,points,completed_at",
      order: "completed_at.desc,room_id.asc",
      ...input.range ? rangeFilter(input.range, "completed_at") : {}
    },
    input,
    (row) => ({ id: row.room_id, cells: [row.title, row.points, localStamp(row.completed_at)] })
  );
}
function channels(input) {
  return pageRows("portal_required_channels", {
    select: "chat_id,title,enabled",
    order: "chat_id.asc"
  }, input, (row) => ({ id: digest(row.chat_id), cells: [row.title, row.enabled ? "\u0627\u0644\u0632\u0627\u0645\u06CC" : "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644"] }));
}
async function count(table, filters) {
  const key = setting("SUPABASE_SECRET_KEY");
  const response = await fetch(setting("SUPABASE_URL").replace(/\/$/, "") + "/rest/v1/" + table + "?" + new URLSearchParams({ ...filters, limit: "1" }), {
    method: "HEAD",
    headers: { apikey: key, Prefer: "count=exact", ...key.startsWith("eyJ") ? { Authorization: "Bearer " + key } : {} },
    signal: AbortSignal.timeout(4200),
    redirect: "error",
    cache: "no-store"
  });
  const total = response.headers.get("Content-Range")?.match(/\/(\d+)$/)?.[1];
  if (!response.ok || total === void 0) throw new PortalError(503, "\u0634\u0645\u0627\u0631\u0634 \u0645\u0646\u0628\u0639 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
  return Number(total);
}
async function overview(range) {
  const date = rangeFilter(range, "created_at");
  const definitions = [
    { key: "account-reviews", label: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0639\u0636\u0648\u06CC\u062A \u062F\u0631 \u0627\u0646\u062A\u0638\u0627\u0631", window: "current", job: count("portal_profiles", { select: "id", review_status: "eq.pending", active: "eq.false" }) },
    { key: "comments", label: "\u062F\u06CC\u062F\u06AF\u0627\u0647 \u0628\u06CC\u200C\u067E\u0627\u0633\u062E \u062F\u0631 \u0628\u0627\u0632\u0647", window: "range", job: count("portal_site_comments", { select: "id", ...date, admin_reply: "is.null" }) },
    { key: "quizzes", label: "\u0622\u0632\u0645\u0648\u0646 \u0645\u0646\u062A\u0634\u0631\u0634\u062F\u0647 \u0628\u0627 \u0645\u0647\u0644\u062A \u0628\u0627\u0632", window: "current", job: count("portal_quizzes", { select: "id", published: "eq.true", or: `(deadline_at.is.null,deadline_at.gt.${(/* @__PURE__ */ new Date()).toISOString()})` }) },
    { key: "talent", label: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648 \u062B\u0628\u062A\u200C\u0634\u062F\u0647 \u062F\u0631 \u0628\u0627\u0632\u0647", window: "range", job: count("portal_talent_requests", { select: "id", ...date }) },
    { key: "telegram", label: "\u062A\u0639\u062F\u0627\u062F \u0645\u062E\u0627\u0637\u0628\u0627\u0646 \u0641\u0639\u0627\u0644 \u0631\u0628\u0627\u062A", window: "current", job: count("portal_bot_contacts", { select: "chat_id", active: "eq.true" }) },
    { key: "telegram-inactive", label: "\u062A\u0639\u062F\u0627\u062F \u0645\u062E\u0627\u0637\u0628\u0627\u0646 \u063A\u06CC\u0631\u0641\u0639\u0627\u0644 \u0631\u0628\u0627\u062A", window: "current", job: count("portal_bot_contacts", { select: "chat_id", active: "eq.false" }) }
  ];
  const results = await Promise.allSettled(definitions.map((item) => item.job));
  const metrics = definitions.map(({ key, label: label2, window }, i) => ({
    key,
    label: label2,
    window,
    value: results[i].status === "fulfilled" ? results[i].value : null
  }));
  return { metrics, observedAt: (/* @__PURE__ */ new Date()).toISOString() };
}
async function recentActivities(range) {
  const limit = "12";
  const date = rangeFilter(range, "created_at");
  const sourceResults = await Promise.allSettled([
    query("portal_profiles", {
      select: "id,role,first_name,last_name,requested_at",
      ...rangeFilter(range, "requested_at"),
      order: "requested_at.desc,id.desc",
      limit
    }).then((rows) => rows.map((row) => ({
      id: "membership:" + row.id,
      section: "account-reviews",
      label: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A\u200C\u0647\u0627\u06CC \u0639\u0636\u0648\u06CC\u062A",
      message: "\u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u062D\u0633\u0627\u0628 " + roles[row.role],
      actor: fullName(row),
      at: row.requested_at
    }))),
    query("portal_site_comments", {
      select: "id,visibility,author_name,created_at",
      ...date,
      order: "created_at.desc,id.desc",
      limit
    }).then((rows) => rows.map((row) => ({
      id: "comment:" + row.id,
      section: "comments",
      label: "\u062F\u06CC\u062F\u06AF\u0627\u0647\u200C\u0647\u0627",
      message: row.visibility === "private" ? "\u062B\u0628\u062A \u062F\u06CC\u062F\u06AF\u0627\u0647 \u062E\u0635\u0648\u0635\u06CC" : "\u062B\u0628\u062A \u062F\u06CC\u062F\u06AF\u0627\u0647 \u0639\u0645\u0648\u0645\u06CC",
      actor: row.author_name,
      at: row.created_at
    }))),
    query("portal_quizzes", {
      select: "id,title,owner:portal_profiles!portal_quizzes_owner_id_fkey(first_name,last_name),created_at",
      ...date,
      order: "created_at.desc,id.desc",
      limit
    }).then((rows) => rows.map((row) => ({
      id: "quiz:" + row.id,
      section: "quizzes",
      label: "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0622\u0632\u0645\u0648\u0646\u200C\u0647\u0627",
      message: "\u0633\u0627\u062E\u062A \u0622\u0632\u0645\u0648\u0646 \xAB" + row.title + "\xBB",
      actor: fullName(row.owner),
      at: row.created_at
    }))),
    query("portal_talent_requests", {
      select: "id,title,created_at",
      ...date,
      order: "created_at.desc,id.desc",
      limit
    }).then((rows) => rows.map((row) => ({
      id: "talent:" + row.id,
      section: "talent",
      label: "\u0627\u0633\u062A\u0639\u062F\u0627\u062F\u062A\u0648",
      message: "\u062B\u0628\u062A \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u06CC\u0627\u062F\u06AF\u06CC\u0631\u06CC \xAB" + row.title + "\xBB",
      at: row.created_at
    }))),
    query("portal_bot_contacts", {
      select: "chat_id,observed_at",
      ...rangeFilter(range, "observed_at"),
      active: "eq.false",
      order: "observed_at.desc,chat_id.desc",
      limit
    }).then((rows) => rows.map((row) => ({
      id: "bot:" + digest(row.chat_id),
      section: "telegram",
      label: "\u0631\u0628\u0627\u062A \u062A\u0644\u06AF\u0631\u0627\u0645",
      message: "\u063A\u06CC\u0631\u0641\u0639\u0627\u0644\u200C\u0634\u062F\u0646 \u0645\u062E\u0627\u0637\u0628 \u0631\u0628\u0627\u062A \u062B\u0628\u062A \u0634\u062F",
      at: row.observed_at
    })))
  ]);
  const events = sourceResults.flatMap((source) => source.status === "fulfilled" ? source.value : []);
  events.sort((left, right) => Date.parse(right.at) - Date.parse(left.at) || left.id.localeCompare(right.id));
  return { events: events.slice(0, Number(limit)), partial: sourceResults.some((source) => source.status === "rejected") };
}
async function telegramStatus() {
  const results = await Promise.allSettled([
    count("portal_profiles", { select: "id", active: "eq.true", telegram_id: "not.is.null" }),
    count("portal_bot_contacts", { select: "chat_id", active: "eq.true" }),
    query("portal_week_schedule", { select: "anchor,odd", id: "eq.1" }),
    query("portal_bot_preferences", { select: "birthday_enabled", id: "eq.1" })
  ]);
  const week = results[2].status === "fulfilled" ? results[2].value[0] ?? null : null;
  return {
    linked: results[0].status === "fulfilled" ? results[0].value : null,
    contacts: results[1].status === "fulfilled" ? results[1].value : null,
    week,
    currentWeek: week ? currentWeek(week.anchor, week.odd, presenceDay()) : null,
    birthday: results[3].status === "fulfilled" ? results[3].value[0]?.birthday_enabled ?? null : null
  };
}
async function announcements(input) {
  const rows = await pageRows("portal_announcements", {
    admin_telegram_id: "eq." + managementOwner().telegram,
    select: "id,state,expires_at",
    order: "expires_at.desc,id.desc",
    ...choice(input, "state", ["draft", "sending", "sent", "cancelled"])
  }, input, (row) => ({ id: row.id, cells: [label(row.state), localStamp(row.expires_at)], actions: ["delivery"] }));
  return rows;
}
function requireId(input) {
  if (typeof input.id !== "string" || !uuidPattern.test(input.id)) throw new PortalError(422, "\u0634\u0646\u0627\u0633\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  return input.id;
}
const serviceProbes = {
  site: "https://ieaum.ir/",
  numeralab: "https://numeralab.ieaum.ir/",
  "live-code": liveCodeUrl + "/",
  brand: "https://brand.ieaum.ir/"
};
async function serviceHealth(service) {
  if (typeof service !== "string" || !Object.hasOwn(serviceProbes, service)) throw new PortalError(422, "\u0627\u06CC\u0646 \u0633\u0631\u0648\u06CC\u0633 \u0633\u06CC\u06AF\u0646\u0627\u0644 \u0642\u0627\u0628\u0644 \u0628\u0631\u0631\u0633\u06CC \u0646\u062F\u0627\u0631\u062F.");
  const id = service;
  const checkedAt = (/* @__PURE__ */ new Date()).toISOString();
  const probe = (url) => fetch(url, { signal: AbortSignal.timeout(3500), redirect: "manual", cache: "no-store", credentials: "omit" });
  const state = (response) => response.ok ? "reachable" : response.status >= 500 ? "unavailable" : "unknown";
  const frontend = probe(serviceProbes[id]).then(async (response) => {
    await response.body?.cancel();
    return state(response);
  }).catch(() => "unknown");
  const backend = id === "live-code" ? probe(liveCodeUrl + "/api/status").then(async (response) => {
    if (!response.ok) {
      await response.body?.cancel();
      return { backend: state(response), engine: null };
    }
    const data = await response.json();
    return {
      backend: data.status === "online" ? "reachable" : data.status === "offline" ? "unavailable" : "unknown",
      engine: typeof data.engineReady === "boolean" ? data.engineReady : data.status === "online" ? true : null
    };
  }).catch(() => ({ backend: "unknown", engine: null })) : { backend: "unknown", engine: null };
  const [ui, status] = await Promise.all([frontend, backend]);
  return { ui, ...status, checkedAt };
}
export {
  accountRows,
  announcements,
  channels,
  comments,
  departures,
  jetonRecipients,
  localStamp,
  menchak,
  menchakResults,
  overview,
  presentations,
  recentActivities,
  requireId,
  serviceHealth,
  serviceTimeUsage,
  serviceUsage,
  talent,
  telegramStatus
};
