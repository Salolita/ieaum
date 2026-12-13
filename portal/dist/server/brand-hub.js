import { brandHubPermissions, brandHubSections, brandManagePermission, dynamicBrandPermission, currentBrandGrant, isBrandPath } from "../admin-permissions.js";
import { grantsForSite } from "./admin-grants.js";
import { managementOwner } from "./presence.js";
import {
  cookieValue,
  currentProfile,
  digest,
  equalSecret,
  field,
  limit,
  PortalError,
  query,
  readBody,
  reply,
  setting,
  studentNumber,
  token,
  tokenPattern,
  verifyPassword,
  write
} from "./portal-store.js";
import { notifyServiceAccess } from "./service-access-notices.js";
import { brandCatalog, brandPermissionTree, brandCmsAction, brandCmsEnabled } from "./brand-content.js";
const table = "portal_brand_hub_handoffs";
const sessionFields = "portal_session_hash";
const profileFields = "id,first_name,last_name,username,active,role,telegram_id";
const brandSessionPrefix = "brand:";
const lifetime = 7200;
const challengePattern = /^[a-f0-9]{64}$/;
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const activeUntil = () => "gt." + (/* @__PURE__ */ new Date()).toISOString();
const expires = (seconds) => new Date(Date.now() + seconds * 1e3).toISOString();
function origin() {
  if (process.env.BRAND_HUB_ENABLED !== "true" || !secretPattern.test(process.env.BRAND_HUB_SHARED_SECRET ?? "")) return;
  const configured = process.env.BRAND_HUB_ORIGIN;
  if (!configured) return;
  try {
    const url = new URL(configured);
    if (url.protocol === "https:" && url.origin === configured) return configured;
  } catch {
  }
}
async function access(profile, owner, grants) {
  const available = brandCmsEnabled();
  const manage = available && (owner || profile.role === "student" && grants.includes(brandManagePermission));
  const allowed = brandHubSections(owner || manage ? Object.keys(brandHubPermissions) : profile.role === "student" ? grants : []);
  if (available && (owner || manage)) {
    const catalog = await brandCatalog([]).catch(() => ({}));
    for (const id of Object.keys(catalog)) {
      if (dynamicBrandPermission(id) && (id.startsWith("brand.custom-") || id.startsWith("brand.link-"))) allowed.push(id.slice(6));
    }
  } else if (available && profile.role === "student" && grants.some((id) => dynamicBrandPermission(id) || isBrandPath(id))) {
    const tree = await brandPermissionTree().catch(() => null);
    if (tree) for (const id of grants) {
      if (!dynamicBrandPermission(id) && !isBrandPath(id)) continue;
      const path = currentBrandGrant(id, tree);
      if (path) allowed.push(path.slice(path.lastIndexOf(">") + 1 + "brand.".length));
    }
  }
  return { allowed, manage, available };
}
async function brandHubStart(profile, owner, grants) {
  const hub = origin();
  if (!hub || !profile.active) return;
  const { allowed } = await access(profile, owner, grants);
  return allowed.length ? hub + "/sso/start" : void 0;
}
async function hubIdentity(profile) {
  if (!profile?.active) return null;
  const owner = profile.telegram_id === managementOwner().telegram;
  const { allowed, manage, available } = await access(profile, owner, owner ? [] : await grantsForSite(profile));
  return allowed.length ? {
    name: profile.first_name + " " + profile.last_name,
    role: owner ? "owner" : "admin",
    sections: allowed,
    ...available ? { cmsAvailable: true, cmsManage: manage } : {}
  } : null;
}
async function boundProfile(bound) {
  if (!bound) return null;
  const [session] = await query("portal_sessions", {
    token_hash: "eq." + bound.portal_session_hash,
    expires_at: activeUntil(),
    select: "profile_id",
    limit: "1"
  });
  if (!session) return null;
  const [profile] = await query("portal_profiles", {
    id: "eq." + session.profile_id,
    active: "eq.true",
    select: profileFields,
    limit: "1"
  });
  return profile ?? null;
}
async function passwordSession(body) {
  const number = studentNumber(field(body, "studentNumber"));
  const password = field(body, "password");
  const address = field(body, "address");
  const denied = () => new PortalError(401, "\u0634\u0645\u0627\u0631\u0647\u0654 \u062F\u0627\u0646\u0634\u062C\u0648\u06CC\u06CC\u060C \u0631\u0645\u0632 \u0639\u0628\u0648\u0631 \u06CC\u0627 \u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
  if (!/^\d{6,20}$/.test(number) || !password || new TextEncoder().encode(password).length > 72) throw denied();
  const ip = /^[a-f0-9:.]{1,64}$/i.test(address) ? address : "unknown";
  await limit("brand-hub-login:ip:" + ip, 18);
  await limit("brand-hub-login:student:" + number, 8);
  const [profile] = await query("portal_profiles", {
    student_number: "eq." + number,
    role: "eq.student",
    active: "eq.true",
    review_status: "eq.approved",
    select: profileFields,
    limit: "1"
  });
  if (!profile || !await hubIdentity(profile)) throw denied();
  if (await verifyPassword(profile.username, password) !== profile.id) throw denied();
  const portalHash = brandSessionPrefix + digest(token());
  const brandSession = token();
  const expiry = expires(lifetime);
  await write("portal_sessions", "DELETE", void 0, { token_hash: "like.brand:*", expires_at: "lte." + (/* @__PURE__ */ new Date()).toISOString() });
  await write("portal_sessions", "POST", { token_hash: portalHash, profile_id: profile.id, expires_at: expiry });
  try {
    await write(table, "POST", {
      code_hash: digest(token()),
      challenge: digest(token()),
      portal_session_hash: portalHash,
      session_hash: digest(brandSession),
      expires_at: expiry
    });
  } catch (failure) {
    await write("portal_sessions", "DELETE", void 0, { token_hash: "eq." + portalHash }).catch(() => {
    });
    throw failure;
  }
  return reply({ session: brandSession });
}
async function brandHubRequest(request, mode, siteOrigin) {
  try {
    if (request.method !== "POST") throw new PortalError(405, "\u0631\u0648\u0634 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const hub = origin();
    if (!hub || setting("PORTAL_ENABLED") !== "true") throw new PortalError(503, "\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
    if (mode === "issue") {
      if (request.headers.get("origin") !== siteOrigin()) throw new PortalError(403, "\u0645\u0628\u062F\u0623 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      const browserSession = cookieValue(request);
      const profile2 = await currentProfile(request);
      if (!profile2 || !browserSession) throw new PortalError(401, "\u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 IEAUM \u0634\u0648\u06CC\u062F.");
      if (!await hubIdentity(profile2)) throw new PortalError(403, "\u0628\u0631\u0627\u06CC \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u0645\u062C\u0648\u0632 \u0646\u062F\u0627\u0631\u06CC\u062F.");
      const challenge = field(await readBody(request, 1024), "challenge");
      if (!challengePattern.test(challenge)) throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0631\u0648\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      await limit("brand-hub:" + profile2.id, 12);
      const code = token();
      await write(table, "DELETE", void 0, { expires_at: "lte." + (/* @__PURE__ */ new Date()).toISOString() });
      await write(table, "POST", { code_hash: digest(code), challenge, portal_session_hash: digest(browserSession), expires_at: expires(90) });
      return reply({ code, destination: hub + "/#brand-code=" + code });
    }
    const provided = request.headers.get("authorization") ?? "";
    if (mode !== "server" || !provided.startsWith("Bearer ") || !equalSecret(provided.slice(7), setting("BRAND_HUB_SHARED_SECRET"))) {
      throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0633\u0631\u0648\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    }
    const cmsRequest = new URL(request.url).searchParams.get("cms") === "1" && brandCmsEnabled();
    const body = await readBody(request, cmsRequest ? 281e4 : 1024);
    const action = field(body, "action");
    if (action === "password") return await passwordSession(body);
    const key = field(body, "token");
    if (!tokenPattern.test(key)) throw new PortalError(400, "\u0646\u0634\u0633\u062A \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    if (action === "redeem") {
      const verifier = field(body, "verifier");
      if (!secretPattern.test(verifier)) throw new PortalError(401, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0631\u0648\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      const newSession = token();
      const [bound2] = await write(table, "PATCH", { session_hash: digest(newSession), expires_at: expires(lifetime) }, {
        code_hash: "eq." + digest(key),
        challenge: "eq." + digest(verifier),
        session_hash: "is.null",
        expires_at: activeUntil(),
        select: sessionFields
      });
      const identity2 = await hubIdentity(await boundProfile(bound2));
      if (!identity2) throw new PortalError(401, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0631\u0648\u062F \u0645\u0646\u0642\u0636\u06CC \u06CC\u0627 \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A.");
      return reply({ session: newSession });
    }
    if (action === "logout") {
      const [ended] = await write(table, "DELETE", void 0, { session_hash: "eq." + digest(key), select: sessionFields });
      if (ended?.portal_session_hash.startsWith(brandSessionPrefix)) {
        await write("portal_sessions", "DELETE", void 0, { token_hash: "eq." + ended.portal_session_hash });
      }
      return reply({ ok: true });
    }
    const contentAction = cmsRequest && action.startsWith("cms:");
    if (!contentAction && action !== "session" && action !== "notice") throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const [bound] = await query(table, { session_hash: "eq." + digest(key), expires_at: activeUntil(), select: sessionFields, limit: "1" });
    const profile = await boundProfile(bound);
    const identity = await hubIdentity(profile);
    if (!profile || !identity) throw new PortalError(401, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A\u0647 \u0627\u0633\u062A.");
    if (contentAction) return reply(await brandCmsAction(action, body, profile, identity.cmsManage === true));
    if (action === "notice") {
      await notifyServiceAccess(profile.id, profile.telegram_id, "brandhub");
      return reply({ ok: true });
    }
    return reply(identity);
  } catch (error) {
    return error instanceof PortalError ? reply({ error: error.message }, error.status) : reply({ error: "\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0628\u0631\u0646\u062F\u200C\u0647\u0627\u0628 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F." }, 503);
  }
}
export {
  brandHubRequest,
  brandHubStart
};
