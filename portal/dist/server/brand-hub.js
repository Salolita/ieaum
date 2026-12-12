import { brandHubPermissions, brandHubSections } from "../admin-permissions.js";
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
  token,
  tokenPattern,
  write
} from "./portal-store.js";
const table = "portal_brand_hub_handoffs";
const sessionFields = "portal_session_hash";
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
function sections(profile, owner, grants) {
  if (!profile.active) return [];
  if (owner) return brandHubSections(Object.keys(brandHubPermissions));
  return profile.role === "student" ? brandHubSections(grants) : [];
}
function brandHubStart(profile, owner, grants) {
  const hub = origin();
  return hub && sections(profile, owner, grants).length ? hub + "/sso/start" : void 0;
}
async function hubIdentity(profile) {
  if (!profile?.active) return null;
  const owner = profile.telegram_id === managementOwner().telegram;
  const allowed = sections(profile, owner, owner ? [] : await grantsForSite(profile));
  return allowed.length ? { name: profile.first_name + " " + profile.last_name, role: owner ? "owner" : "admin", sections: allowed } : null;
}
async function sessionIdentity(bound) {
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
    select: "id,first_name,last_name,active,role,telegram_id",
    limit: "1"
  });
  return hubIdentity(profile ?? null);
}
async function brandHubRequest(request, mode, siteOrigin) {
  try {
    if (request.method !== "POST") throw new PortalError(405, "\u0631\u0648\u0634 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    if (!origin() || setting("PORTAL_ENABLED") !== "true") throw new PortalError(503, "\u0627\u062A\u0635\u0627\u0644 \u0628\u0631\u0646\u062F \u0647\u0627\u0628 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
    if (mode === "issue") {
      if (request.headers.get("origin") !== siteOrigin()) throw new PortalError(403, "\u0645\u0628\u062F\u0623 \u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      const browserSession = cookieValue(request);
      const profile = await currentProfile(request);
      if (!profile || !browserSession) throw new PortalError(401, "\u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 IEAUM \u0634\u0648\u06CC\u062F.");
      if (!await hubIdentity(profile)) throw new PortalError(403, "\u0628\u0631\u0627\u06CC \u0628\u0631\u0646\u062F \u0647\u0627\u0628 \u0645\u062C\u0648\u0632 \u0646\u062F\u0627\u0631\u06CC\u062F.");
      const challenge = field(await readBody(request, 1024), "challenge");
      if (!challengePattern.test(challenge)) throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0631\u0648\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      await limit("brand-hub:" + profile.id, 12);
      const code = token();
      await write(table, "DELETE", void 0, { expires_at: "lte." + (/* @__PURE__ */ new Date()).toISOString() });
      await write(table, "POST", { code_hash: digest(code), challenge, portal_session_hash: digest(browserSession), expires_at: expires(90) });
      return reply({ code });
    }
    const provided = request.headers.get("authorization") ?? "";
    if (mode !== "server" || !provided.startsWith("Bearer ") || !equalSecret(provided.slice(7), setting("BRAND_HUB_SHARED_SECRET"))) {
      throw new PortalError(403, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0633\u0631\u0648\u0631 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    }
    const body = await readBody(request, 1024);
    const action = field(body, "action");
    const key = field(body, "token");
    if (!tokenPattern.test(key)) throw new PortalError(400, "\u0646\u0634\u0633\u062A \u0628\u0631\u0646\u062F \u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    if (action === "redeem") {
      const verifier = field(body, "verifier");
      if (!secretPattern.test(verifier)) throw new PortalError(401, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0631\u0648\u062F \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      const newSession = token();
      const [bound2] = await write(table, "PATCH", { session_hash: digest(newSession), expires_at: expires(7200) }, {
        code_hash: "eq." + digest(key),
        challenge: "eq." + digest(verifier),
        session_hash: "is.null",
        expires_at: activeUntil(),
        select: sessionFields
      });
      const identity2 = await sessionIdentity(bound2);
      if (!identity2) throw new PortalError(401, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0648\u0631\u0648\u062F \u0645\u0646\u0642\u0636\u06CC \u06CC\u0627 \u0644\u063A\u0648 \u0634\u062F\u0647 \u0627\u0633\u062A.");
      return reply({ session: newSession });
    }
    if (action === "logout") {
      await write(table, "DELETE", void 0, { session_hash: "eq." + digest(key) });
      return reply({ ok: true });
    }
    if (action !== "session") throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0628\u0631\u0646\u062F \u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    const [bound] = await query(table, { session_hash: "eq." + digest(key), expires_at: activeUntil(), select: sessionFields, limit: "1" });
    const identity = await sessionIdentity(bound);
    if (!identity) throw new PortalError(401, "\u062F\u0633\u062A\u0631\u0633\u06CC \u0628\u0631\u0646\u062F \u0647\u0627\u0628 \u067E\u0627\u06CC\u0627\u0646 \u06CC\u0627\u0641\u062A\u0647 \u0627\u0633\u062A.");
    return reply(identity);
  } catch (error) {
    return error instanceof PortalError ? reply({ error: error.message }, error.status) : reply({ error: "\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0628\u0631\u0646\u062F \u0647\u0627\u0628 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F." }, 503);
  }
}
export {
  brandHubRequest,
  brandHubStart
};
