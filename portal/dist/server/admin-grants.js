import { randomUUID } from "node:crypto";
import { botPermissions, sitePermissions, dynamicBrandPermission, brandPath, isBrandPath, brandManagePermission, hasSitePermission } from "../admin-permissions.js";
import { field, limit, PortalError, query, studentNumber, supabase, uuidPattern, write } from "./portal-store.js";
import { managementOwner } from "./presence.js";
import { telegram } from "./telegram-delivery.js";
import { brandCmsEnabled, brandPermissionTree } from "./brand-content.js";
const table = "portal_admin_grants";
const fields = "subject,channel,permissions,revision";
const chatPattern = /^[1-9][0-9]{0,15}$/;
async function getGrant(channel, subject, timeout) {
  const filters = new URLSearchParams({ channel: "eq." + channel, subject: "eq." + subject, select: fields, limit: "1" });
  const [grant] = await supabase("/rest/v1/" + table + "?" + filters, "GET", void 0, false, void 0, void 0, timeout);
  return grant;
}
const legacyBot = (chat) => (process.env.TELEGRAM_ADMIN_IDS ?? "").split(",").some((id) => id.trim() === chat);
async function grantsForSite(profile) {
  if (!profile?.active) return [];
  const row = await getGrant("site", profile.id).catch(() => void 0);
  return (row?.permissions ?? []).filter((id) => Object.hasOwn(sitePermissions, id) || brandCmsEnabled() && (dynamicBrandPermission(id) || isBrandPath(id)));
}
async function siteAllowed(profile, right, legacy = false) {
  return legacy || hasSitePermission(await grantsForSite(profile), right);
}
async function botGrants(chat) {
  if (!chatPattern.test(chat)) return [];
  const row = await getGrant("bot", chat, 650).catch(() => void 0);
  return row?.permissions ?? [];
}
async function botAllowed(chat, right, legacy = false) {
  return legacy || (await botGrants(chat)).includes(right);
}
const identityFields = "id,first_name,last_name,username,student_number,telegram_id";
const identity = (p) => ({ id: p.id, name: [p.first_name, p.last_name].join(" "), username: p.username, studentNumber: p.student_number });
async function searchAdminStudents(term) {
  const number = studentNumber(term);
  if (!/^[0-9]{3,20}$/.test(number)) throw new PortalError(422, "\u062D\u062F\u0627\u0642\u0644 \u06F3 \u0631\u0642\u0645 \u0627\u0632 \u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0631\u0627 \u0648\u0627\u0631\u062F \u06A9\u0646\u06CC\u062F.");
  const rows = await query("portal_profiles", { role: "eq.student", active: "eq.true", student_number: "like." + number + "*", select: identityFields, order: "student_number.asc", limit: "20" });
  return rows.filter((p) => p.telegram_id !== managementOwner().telegram).map(identity);
}
async function botAdminNames(subjects) {
  const ids = [...new Set(subjects.filter((id) => chatPattern.test(id)))];
  const names = /* @__PURE__ */ new Map();
  if (!ids.length) return names;
  const accounts = await query("portal_profiles", {
    telegram_id: "in.(" + ids.join(",") + ")",
    select: "telegram_id,first_name,last_name"
  }).catch(() => []);
  for (const p of accounts) if (p.telegram_id) names.set(String(p.telegram_id), [p.first_name, p.last_name].join(" ").trim());
  await Promise.all(ids.filter((id) => !names.get(id)).map(async (id) => {
    const chat = await telegram("getChat", { chat_id: id }).catch(() => null);
    if (chat?.type === "private" && String(chat.id) === id) names.set(id, [chat.first_name, chat.last_name].join(" ").trim());
  }));
  return names;
}
async function listAdminGrants(channel, page = 0) {
  const rows = await query(table, { channel: "eq." + channel, select: fields, order: "subject.asc", limit: "21", offset: String(page * 20) });
  const items = rows.slice(0, 20);
  if (channel === "site" && items.length) {
    const accounts = await query("portal_profiles", { id: "in.(" + items.map((x) => x.subject).join(",") + ")", select: identityFields });
    const names = new Map(accounts.map((p) => [p.id, identity(p).name + " \xB7 " + p.student_number]));
    for (const row of items) row.name = names.get(row.subject);
  }
  if (channel === "bot" && items.length) {
    const names = await botAdminNames(items.map((row) => row.subject));
    for (const row of items) row.name = names.get(row.subject) || void 0;
  }
  return { rows: items, more: rows.length > 20 };
}
async function saveAdminGrant(channel, subject, permissions, revision) {
  if (channel === "bot" ? !chatPattern.test(subject) || subject === managementOwner().telegram || legacyBot(subject) : !uuidPattern.test(subject)) throw new PortalError(422, "\u0627\u06CC\u0646 \u0634\u0646\u0627\u0633\u0647 \u0628\u0631\u0627\u06CC \u062A\u0639\u0631\u06CC\u0641 \u0627\u062F\u0645\u06CC\u0646 \u0642\u0627\u0628\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.");
  const catalog = channel === "site" ? { ...sitePermissions } : botPermissions;
  if (channel === "site" && Array.isArray(permissions) && permissions.some((right) => typeof right === "string" && (dynamicBrandPermission(right) || isBrandPath(right)))) {
    const tree = await brandPermissionTree();
    for (const [id, label] of Object.entries(tree.sections)) {
      const path = brandPath(id, tree);
      if (path) catalog[path] = label;
    }
  }
  if (!Array.isArray(permissions) || permissions.length > 64 || permissions.some((right) => typeof right !== "string" || !Object.hasOwn(catalog, right) || right === brandManagePermission && !brandCmsEnabled()) || revision !== null && (typeof revision !== "string" || !uuidPattern.test(revision))) {
    throw new PortalError(422, "\u0641\u0647\u0631\u0633\u062A \u0645\u062C\u0648\u0632\u0647\u0627 \u06CC\u0627 \u0646\u0633\u062E\u0647\u0654 \u062F\u0633\u062A\u0631\u0633\u06CC \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  }
  const filter = { channel: "eq." + channel, subject: "eq." + subject, select: fields };
  if (!permissions.length) {
    if (revision === null) return null;
    const [removed] = await write(table, "DELETE", void 0, { ...filter, revision: "eq." + revision });
    if (removed) return null;
  } else {
    if (channel === "site") {
      const [person] = await query("portal_profiles", { id: "eq." + subject, active: "eq.true", role: "eq.student", select: identityFields, limit: "1" });
      if (!person || person.telegram_id === managementOwner().telegram) throw new PortalError(422, "\u062D\u0633\u0627\u0628 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC \u0641\u0639\u0627\u0644 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
    }
    const values = { permissions: [...new Set(permissions)], revision: randomUUID() };
    const [row] = revision === null ? await write(table, "POST", { channel, subject, profile_id: channel === "site" ? subject : null, ...values }, { select: fields }) : await write(table, "PATCH", values, { ...filter, revision: "eq." + revision });
    if (row) return row;
  }
  throw new PortalError(409, "\u0645\u062C\u0648\u0632\u0647\u0627 \u0647\u0645\u200C\u0632\u0645\u0627\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F\u0646\u062F. \u0641\u0647\u0631\u0633\u062A \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F.");
}
async function manageAdminGrants(profile, body) {
  await limit("delegation:" + profile.id, 80);
  const channel = field(body, "channel");
  const action = field(body, "action");
  if (action === "admins:brand-catalog") return brandPermissionTree();
  if (action === "admins:search") return { rows: await searchAdminStudents(field(body, "search")) };
  if (channel !== "site" && channel !== "bot") throw new PortalError(422, "\u0646\u0648\u0639 \u062F\u0633\u062A\u0631\u0633\u06CC \u0631\u0627 \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
  if (action === "admins:get") {
    const subject = field(body, "subject");
    if (!(channel === "site" ? uuidPattern.test(subject) : chatPattern.test(subject) && !legacyBot(subject) && subject !== managementOwner().telegram)) {
      throw new PortalError(422, "\u0634\u0646\u0627\u0633\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0622\u0646 \u0627\u0632 \u062A\u0646\u0638\u06CC\u0645\u0627\u062A \u0641\u0639\u0644\u06CC \u0631\u0628\u0627\u062A \u0645\u06CC\u200C\u0622\u06CC\u062F.");
    }
    const grant = await getGrant(channel, subject) ?? null;
    if (channel === "bot") return { grant, name: (await botAdminNames([subject])).get(subject) };
    return { grant };
  }
  if (action === "admins:save") return { grant: await saveAdminGrant(channel, field(body, "subject"), body.permissions, body.revision) };
  const page = body.page ?? 0;
  if (typeof page !== "number" || !Number.isInteger(page) || page < 0 || page > 1e3) throw new PortalError(422, "\u0634\u0645\u0627\u0631\u0647\u0654 \u0635\u0641\u062D\u0647 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  return listAdminGrants(channel, page);
}
export {
  botAdminNames,
  botAllowed,
  botGrants,
  getGrant,
  grantsForSite,
  listAdminGrants,
  manageAdminGrants,
  saveAdminGrant,
  searchAdminStudents,
  siteAllowed
};
