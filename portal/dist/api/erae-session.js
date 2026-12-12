import { quizDraftBodyBytes, quizGenerationBodyBytes } from "../quiz-questions.js";
import portal from "./portal.js";
import { manageSite } from "../server/site-management.js";
import { readHomeContent, replaceHomeContent } from "../server/home-content.js";
import { changeSiteComments, readSiteComments } from "../server/site-comments.js";
import { readSiteContacts, replaceSiteContacts } from "../server/site-contacts.js";
import { createLoginTicket } from "../server/portal-entry.js";
import { currentProfile, field, limit, PortalError, readBody, reply, setting } from "../server/portal-store.js";
import { talentAction } from "../server/talent-store.js";
import { readNotesLink } from "../server/notes-bot.js";
import { controlCenter, controlCenterOrigin } from "../server/control-center.js";
import { brandHubRequest } from "../server/brand-hub.js";
const site = "https://ieaum.ir";
var erae_session_default = {
  async fetch(request) {
    const params = new URL(request.url).searchParams;
    const brandHub = params.get("brandHub");
    if (brandHub) return brandHubRequest(request, brandHub, controlCenterOrigin);
    if (params.get("controlCenter") === "1") return controlCenter(request);
    const mode = params.get("transfer");
    const transfer = mode === "1" || mode === "site";
    const previewSite = process.env.VERCEL_ENV === "preview" && process.env.CONTROL_CENTER_ORIGIN ? controlCenterOrigin() : site;
    const origin = mode === "site" ? setting("PORTAL_ORIGIN") : previewSite;
    const cors = { "Access-Control-Allow-Origin": origin, "Access-Control-Allow-Credentials": "true", Vary: "Origin" };
    if (request.method === "GET" && !transfer) {
      if (params.get("notes") === "1") {
        try {
          if (!await currentProfile(request)) return reply({ error: "\u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 IEAUM \u0634\u0648\u06CC\u062F." }, 401);
          return reply({ url: await readNotesLink() });
        } catch {
          return reply({ error: "\u062F\u0631\u06CC\u0627\u0641\u062A \u0644\u06CC\u0646\u06A9 \u062C\u0632\u0648\u0647\u200C\u062E\u0648\u0646\u0647 \u0627\u0646\u062C\u0627\u0645 \u0646\u0634\u062F. \u062F\u0648\u0628\u0627\u0631\u0647 \u062A\u0644\u0627\u0634 \u06A9\u0646\u06CC\u062F." }, 503);
        }
      }
      if (params.get("siteManagement") === "1") {
        try {
          return await manageSite(request);
        } catch (error) {
          return error instanceof PortalError ? reply({ error: error.message }, error.status) : reply({ error: "\u0627\u0637\u0644\u0627\u0639\u0627\u062A \u0645\u062F\u06CC\u0631\u06CC\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." }, 503);
        }
      }
      if (params.get("siteComments") === "1") {
        try {
          return await readSiteComments(request);
        } catch (error) {
          return error instanceof PortalError ? reply({ error: error.message }, error.status) : reply({ error: "\u0641\u0647\u0631\u0633\u062A \u0646\u0638\u0631\u0627\u062A \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." }, 503);
        }
      }
      const content = params.get("siteContent");
      if (content !== "1" && content !== "contacts") return portal.fetch(request);
      try {
        return await (content === "contacts" ? readSiteContacts(request) : readHomeContent(request));
      } catch {
        return reply({ error: "\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0627\u0645\u0627\u0646\u0647\u0654 \u0645\u062D\u062A\u0648\u0627 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F." }, 503);
      }
    }
    if (request.headers.get("origin") !== origin) return reply({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." }, 403);
    if (request.method === "OPTIONS" && transfer) {
      return new Response(null, { status: 204, headers: {
        ...cors,
        "Access-Control-Allow-Methods": "POST",
        "Access-Control-Allow-Headers": "Content-Type"
      } });
    }
    if (request.method !== "POST") return reply({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." }, 405);
    try {
      if (transfer) {
        const profile = await currentProfile(request);
        if (!profile) throw new PortalError(401, "\u0627\u0628\u062A\u062F\u0627 \u0648\u0627\u0631\u062F \u062D\u0633\u0627\u0628 IEAUM \u0634\u0648\u06CC\u062F.");
        await limit(`erae-session:${profile.id}`, 20);
        const response = reply({ ticket: await createLoginTicket(profile.id, profile.telegram_id ?? null) });
        for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
        return response;
      }
      const content = params.get("siteContent");
      if (params.get("talent") === "1") {
        const body2 = await readBody(request, 1e5);
        const action2 = field(body2, "action");
        if (!/^talent:(get|save|interest|remove|cancel)$/.test(action2)) return reply({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." }, 400);
        if (setting("PORTAL_ENABLED") !== "true") return reply({ error: "\u0633\u0627\u0645\u0627\u0646\u0647\u0654 \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A." }, 503);
        return await talentAction(request, action2, body2);
      }
      const quizBody = params.get("quizBody");
      const input = await readBody(request, quizBody === "generate" ? quizGenerationBodyBytes : quizBody === "draft" ? quizDraftBodyBytes : content === "contacts" || content === "1" ? 5e4 : void 0);
      if (quizBody && (quizBody === "generate" ? input.action !== "quiz:generate" : quizBody !== "draft" || !["quiz:create", "quiz:update", "quiz:submit"].some((action2) => action2 === input.action))) {
        throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0622\u0632\u0645\u0648\u0646 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
      }
      if (params.get("siteComments") === "1") return await changeSiteComments(request, input);
      if (params.get("siteManagement") === "1") return await manageSite(request, input);
      const action = input.action;
      if (action === "site-contacts:replace" && content === "contacts") return await replaceSiteContacts(request, input.content);
      if (action === "site-content:replace") return await replaceHomeContent(request, input.content);
      let body;
      if (action === "redeem-login") body = { action, ticket: field(input, "ticket") };
      else if (action === "logout" || action === "login" || action === "service:opened" || action === "service:time" || action === "link-telegram" || action === "register" || action === "reset-password" || action === "profile:get" || action === "profile:save" || action === "profile:password" || action === "andaz:get" || action === "andaz:set" || typeof action === "string" && action.startsWith("quiz:")) body = input;
      else return reply({ error: "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A." }, 400);
      const headers = new Headers(request.headers);
      headers.delete("Content-Length");
      headers.set("Origin", setting("PORTAL_ORIGIN"));
      const destination = setting("PORTAL_ORIGIN") + "/api/portal" + (quizBody ? "?quizBody=" + quizBody : "");
      return await portal.fetch(new Request(destination, { method: "POST", headers, body: JSON.stringify(body) }));
    } catch (error) {
      const response = error instanceof PortalError ? reply({ error: error.message }, error.status) : reply({ error: "\u0627\u0631\u062A\u0628\u0627\u0637 \u0628\u0627 \u0633\u0627\u0645\u0627\u0646\u0647\u0654 \u062D\u0633\u0627\u0628\u200C\u0647\u0627 \u0628\u0631\u0642\u0631\u0627\u0631 \u0646\u0634\u062F." }, 503);
      if (transfer) for (const [key, value] of Object.entries(cors)) response.headers.set(key, value);
      return response;
    }
  }
};
export {
  erae_session_default as default
};
