import { randomUUID } from "node:crypto";
import { brandHubPermissions, dynamicBrandPermission } from "../admin-permissions.js";
import { field, limit, PortalError, query, uuidPattern, write } from "./portal-store.js";
const contentTable = "portal_brand_hub_content";
const assetsTable = "portal_brand_hub_assets";
const published = { key: "eq.published" };
const brandCmsEnabled = () => process.env.BRAND_HUB_CMS_ENABLED === "true";
const customId = /^custom-[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
async function brandCatalog(includeLegacyItems = true) {
  if (!brandCmsEnabled()) return {};
  const [record] = await query(contentTable, { ...published, select: "catalog,revision", limit: "1" });
  if (!includeLegacyItems || !record || Object.hasOwn(record.catalog, "brand.gallery")) return record?.catalog ?? {};
  const [legacy] = await query(contentTable, { ...published, select: "content", revision: "eq." + record.revision, limit: "1" });
  if (!legacy) throw new PortalError(409, "\u0645\u062D\u062A\u0648\u0627 \u0647\u0645\u200C\u0632\u0645\u0627\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F. \u0641\u0647\u0631\u0633\u062A \u0645\u062C\u0648\u0632\u0647\u0627 \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u062F\u0631\u06CC\u0627\u0641\u062A \u06A9\u0646\u06CC\u062F.");
  return legacy.content ? catalogFor(legacy.content) : record.catalog;
}
function catalogFor(snapshot) {
  if (!Array.isArray(snapshot.groups) || snapshot.groups.length > 32) {
    throw new PortalError(422, "\u062A\u0639\u062F\u0627\u062F \u0628\u062E\u0634\u200C\u0647\u0627\u06CC \u0628\u0631\u0646\u062F\u0647\u0627\u0628 \u0628\u06CC\u0634 \u0627\u0632 \u0638\u0631\u0641\u06CC\u062A \u0627\u0633\u062A.");
  }
  const pairs = [];
  for (const group of snapshot.groups) {
    if (!group || typeof group.id !== "string" || typeof group.title !== "string" || !group.title.trim() || group.title.length > 100) {
      throw new PortalError(422, "\u0634\u0646\u0627\u0633\u0647 \u06CC\u0627 \u0639\u0646\u0648\u0627\u0646 \u06CC\u06A9\u06CC \u0627\u0632 \u0628\u062E\u0634\u200C\u0647\u0627 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    }
    if (customId.test(group.id)) pairs.push(["brand." + group.id, group.title.trim()]);
  }
  const titles = new Map(snapshot.groups.map((group) => [group.id, group.title]));
  const display = snapshot.display;
  for (const right of Object.keys(brandHubPermissions)) {
    const id = right.slice(6);
    const label = display?.[id] ?? titles.get(id);
    if (typeof label === "string" && label.trim()) pairs.push([right, label.trim()]);
  }
  function add(kind, id, label) {
    const key = "brand." + kind + "-" + id;
    if (dynamicBrandPermission(key)) pairs.push([key, label]);
  }
  for (const [key, kind, label] of [
    ["articles", "article", "\u0645\u0642\u0627\u0644\u0647"],
    ["sources", "source", "\u0633\u0646\u062F"],
    ["gallery", "image", "\u062A\u0635\u0648\u06CC\u0631"],
    ["dimensions", "card", "\u06A9\u0627\u0631\u062A"],
    ["colors", "color", "\u0631\u0646\u06AF"],
    ["links", "link", "\u067E\u06CC\u0648\u0646\u062F"]
  ]) {
    const rows = key === "links" ? display?.links : snapshot[key];
    if (!Array.isArray(rows)) continue;
    for (const item of rows) {
      const prefix = kind === "article" ? titles.get(item.group) ?? label : label;
      add(kind, item.id ?? item.accessId, prefix + " \xB7 " + (item.title ?? item.label ?? item.name));
      if (kind === "article" && Array.isArray(item.sections)) {
        for (const part of item.sections) add("part", part.accessId, item.title + " \xB7 " + part.title);
      }
    }
  }
  const catalog = Object.fromEntries(pairs);
  if (Object.keys(catalog).length !== pairs.length) throw new PortalError(422, "\u0634\u0646\u0627\u0633\u0647\u0654 \u0628\u062E\u0634 \u062A\u06A9\u0631\u0627\u0631\u06CC \u0627\u0633\u062A.");
  return catalog;
}
const fileTypes = {
  png: { type: "image/png", signature: (bytes) => bytes.subarray(0, 8).equals(Buffer.from("89504e470d0a1a0a", "hex")) },
  jpg: { type: "image/jpeg", signature: (bytes) => bytes.subarray(0, 3).equals(Buffer.from("ffd8ff", "hex")) },
  webp: { type: "image/webp", signature: (bytes) => bytes.toString("ascii", 0, 4) === "RIFF" && bytes.toString("ascii", 8, 12) === "WEBP" },
  pdf: { type: "application/pdf", signature: (bytes) => bytes.toString("ascii", 0, 5) === "%PDF-" },
  docx: { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document", signature: (bytes) => bytes.subarray(0, 4).equals(Buffer.from("504b0304", "hex")) }
};
async function brandCmsAction(action, body, profile, manage) {
  if (!brandCmsEnabled()) throw new PortalError(404, "\u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u062D\u062A\u0648\u0627 \u0641\u0639\u0627\u0644 \u0646\u06CC\u0633\u062A.");
  if (["cms:save", "cms:upload"].includes(action) && !manage) throw new PortalError(403, "\u0645\u062C\u0648\u0632 \u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u062D\u062A\u0648\u0627\u06CC \u0628\u0631\u0646\u062F\u0647\u0627\u0628 \u0631\u0627 \u0646\u062F\u0627\u0631\u06CC\u062F.");
  if (action === "cms:read") {
    const [record] = await query(contentTable, { ...published, select: "revision,content", limit: "1" });
    if (!record) throw new PortalError(503, "\u0645\u062E\u0632\u0646 \u0645\u062D\u062A\u0648\u0627\u06CC \u0628\u0631\u0646\u062F\u0647\u0627\u0628 \u062F\u0631 \u062F\u0633\u062A\u0631\u0633 \u0646\u06CC\u0633\u062A.");
    return { revision: record.revision, content: record.content };
  }
  if (action === "cms:save") {
    await limit("brand-hub-cms:save:" + profile.id, 40);
    const revision = field(body, "revision");
    const snapshot = body.content;
    if (!uuidPattern.test(revision) || !snapshot || typeof snapshot !== "object" || Array.isArray(snapshot) || Buffer.byteLength(JSON.stringify(snapshot)) > 1e6) {
      throw new PortalError(422, "\u0646\u0633\u062E\u0647 \u06CC\u0627 \u0627\u0646\u062F\u0627\u0632\u0647\u0654 \u0645\u062D\u062A\u0648\u0627\u06CC \u0628\u0631\u0646\u062F\u0647\u0627\u0628 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
    }
    const content = snapshot;
    const catalog = catalogFor(content);
    const [previous] = await query(contentTable, { ...published, select: "catalog,retired,content", revision: "eq." + revision, limit: "1" });
    if (!previous) throw new PortalError(409, "\u0645\u062D\u062A\u0648\u0627 \u0647\u0645\u200C\u0632\u0645\u0627\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F. \u0646\u0633\u062E\u0647\u0654 \u062A\u0627\u0632\u0647 \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F.");
    if (previous.retired.some((id) => Object.hasOwn(catalog, id))) throw new PortalError(422, "\u0634\u0646\u0627\u0633\u0647\u0654 \u06CC\u06A9 \u0628\u062E\u0634 \u062D\u0630\u0641\u200C\u0634\u062F\u0647 \u062F\u0648\u0628\u0627\u0631\u0647 \u0642\u0627\u0628\u0644 \u0627\u0633\u062A\u0641\u0627\u062F\u0647 \u0646\u06CC\u0633\u062A.");
    const previousCatalog = previous.content ? catalogFor(previous.content) : previous.catalog;
    const retired = [...previous.retired, ...Object.keys(previousCatalog).filter((id) => dynamicBrandPermission(id) && !Object.hasOwn(catalog, id))];
    const [saved] = await write(contentTable, "PATCH", {
      revision: randomUUID(),
      content,
      catalog,
      retired
    }, { ...published, revision: "eq." + revision, select: "revision" });
    if (!saved) throw new PortalError(409, "\u0645\u062D\u062A\u0648\u0627 \u0647\u0645\u200C\u0632\u0645\u0627\u0646 \u062A\u063A\u06CC\u06CC\u0631 \u06A9\u0631\u062F. \u0646\u0633\u062E\u0647\u0654 \u062A\u0627\u0632\u0647 \u0631\u0627 \u062F\u0648\u0628\u0627\u0631\u0647 \u0628\u0627\u0632 \u06A9\u0646\u06CC\u062F.");
    return { revision: saved.revision };
  }
  if (action === "cms:upload") {
    await limit("brand-hub-cms:upload:" + profile.id, 24);
    const filename = field(body, "filename").replace(/[/\\\u0000-\u001f\u007f]/g, "").slice(0, 150);
    const extension = filename.split(".").pop()?.toLowerCase().replace(/^jpeg$/, "jpg") ?? "";
    const data = field(body, "bytes");
    const format = Object.hasOwn(fileTypes, extension) ? fileTypes[extension] : void 0;
    if (!format || !/^[A-Za-z0-9+/]+={0,2}$/.test(data) || data.length > 2796204) {
      throw new PortalError(422, "\u06CC\u06A9 \u062A\u0635\u0648\u06CC\u0631 PNG\u060C JPG\u060C WebP \u06CC\u0627 \u0633\u0646\u062F PDF\u060C DOCX \u062A\u0627 \u06F2 \u0645\u06AF\u0627\u0628\u0627\u06CC\u062A \u0627\u0646\u062A\u062E\u0627\u0628 \u06A9\u0646\u06CC\u062F.");
    }
    const bytes = Buffer.from(data, "base64");
    if (bytes.length > 2097152 || !format.signature(bytes)) throw new PortalError(422, "\u0645\u062D\u062A\u0648\u0627\u06CC \u0641\u0627\u06CC\u0644 \u0628\u0627 \u067E\u0633\u0648\u0646\u062F \u0622\u0646 \u0633\u0627\u0632\u06AF\u0627\u0631 \u0646\u06CC\u0633\u062A.");
    const [asset] = await write(assetsTable, "POST", {
      filename,
      type: format.type,
      bytes: data
    }, { select: "id,type" });
    return asset;
  }
  if (action === "cms:asset") {
    const id = field(body, "id");
    if (!uuidPattern.test(id)) throw new PortalError(404, "\u0641\u0627\u06CC\u0644 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
    const [asset] = await query(assetsTable, { id: "eq." + id, select: "id,type,filename,bytes", limit: "1" });
    if (!asset) throw new PortalError(404, "\u0641\u0627\u06CC\u0644 \u067E\u06CC\u062F\u0627 \u0646\u0634\u062F.");
    return asset;
  }
  throw new PortalError(400, "\u062F\u0631\u062E\u0648\u0627\u0633\u062A \u0645\u062F\u06CC\u0631\u06CC\u062A \u0645\u062D\u062A\u0648\u0627 \u0645\u0639\u062A\u0628\u0631 \u0646\u06CC\u0633\u062A.");
}
export {
  brandCatalog,
  brandCmsAction,
  brandCmsEnabled
};
