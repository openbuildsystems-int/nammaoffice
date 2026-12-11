import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { z } from "zod";
import sharp from "sharp";
import { query, transaction } from "./db";
import { StudioError, boundedBytes, jsonBody, response, throttle, type Actor } from "./access";
import { isAdmin, hasModule } from "./permissions";
import { allowedStaffEmail } from "./identity";
import { audit } from "./entries";
import { proposalPython } from "./proposal-renderer";
import { addAmenities, readAmenities } from "./amenities";
import { normalizeAmenityName } from "./custom-amenities";
import { addonInput, addonUpdate, addonNameKey, readAddons, resolveAddons, validateLocationAddons } from "./proposal-addons";
import { proposalApprovalAccess } from "./module-heads";
import { proposalReviewers } from "./proposal-reviewers";
import { enqueueProposalNotification, proposalNotificationSummary, retryProposalNotifications } from "./proposal-notifications";
import type { CompanyProfile, Terms, LocationConfig, ProposalInputs, ProposalOut, VersionOut } from "@/components/studio/proposals/types";

type Settings = { company: CompanyProfile; terms: Terms; amenities: string[]; logo: Buffer | null; logo_mime: string | null; revision: number; updated_at: string };
type Location = { id: string; key: string; name: string; config: LocationConfig; map_image: Buffer | null; map_mime: string | null; is_active: boolean; revision: number; updated_at: string };
type DB = Pick<PoolClient, "query">;
type ApprovalAccess = Awaited<ReturnType<typeof proposalApprovalAccess>>;
const uuid = z.string().uuid();
const revision = z.number().int().positive();
const locationFields = {
  name: z.string().trim().min(1, "Enter a display name for this location.").max(120, "Keep the location display name to 120 characters or fewer."),
  config: z.unknown(), is_active: z.boolean().default(true), revision: revision.optional(),
};
const locationCodeMessage = "Location code must be 2–40 characters, using letters, numbers and hyphens, and start with a letter or number. Leave it blank to create one automatically.";
const createLocationInput = z.object({
  ...locationFields,
  // Older clients may still supply a code. Ordinary location creation only needs a name.
  key: z.string({ error: locationCodeMessage }).transform(value => value.trim().toLowerCase().replace(/[\s_\p{Dash_Punctuation}]+/gu, "-"))
    .pipe(z.string().regex(/^(?:[a-z0-9][a-z0-9-]{1,39})?$/, locationCodeMessage)).optional(),
}).strict();
// Codes are immutable metadata: editing a saved location never revalidates or rewrites its code.
const updateLocationInput = z.object({ ...locationFields, key: z.string().optional(), revision }).strict();
function locationCodeFromName(name: string) {
  const code = name.normalize("NFKD").replace(/[\u0300-\u036f]/g, "").toLowerCase()
    .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40).replace(/-+$/g, "");
  return code.length >= 2 ? code : code ? `${code}-site` : "location";
}
const settingsOut = (s: Settings) => ({ company: s.company, terms: s.terms, amenities: s.amenities, has_logo: Boolean(s.logo), configured: Boolean(s.company.legal_name), revision: s.revision, updated_at: s.updated_at });
const locationOut = (l: Location) => ({ id: l.id, key: l.key, name: l.name, config: l.config, has_map: Boolean(l.map_image), valid: Boolean(l.config.short_name && l.config.address_lines?.length), is_active: l.is_active, revision: l.revision, updated_at: l.updated_at });
async function settings(db?: DB) {
  const rows = db ? (await db.query<Settings>("SELECT * FROM studio_proposal_settings WHERE id=true")).rows : await query<Settings>("SELECT * FROM studio_proposal_settings WHERE id=true");
  if (!rows[0]) throw new StudioError("Set up the company profile before generating proposals.", 409);
  return rows[0];
}
async function location(id: string, db: DB) {
  const { rows: [row] } = await db.query<Location>("SELECT * FROM studio_proposal_locations WHERE id=$1 FOR SHARE", [uuid.parse(id)]);
  if (!row) throw new StudioError("Location not found.", 404);
  return row;
}
function admin(actor: Actor) { if (!isAdmin(actor)) throw new StudioError("Administrator access is required.", 403); }
async function lockedActor(db: DB, actor: Actor) {
  const { rows: [current] } = await db.query<Actor & { disabled: boolean }>('SELECT id,name,email,role,modules,disabled FROM "user" WHERE id=$1 FOR SHARE', [actor.id]);
  if (!current || current.disabled || !allowedStaffEmail(current.email) || !hasModule(current, "proposals")) throw new StudioError("Proposal access has been revoked.", 403);
  return current;
}
async function proposal(db: DB, actor: Actor, id: string, access: ApprovalAccess, lock: boolean | "share" = false) {
  const { rows: [p] } = await db.query<ProposalOut>(`SELECT p.*,l.name AS location_name FROM studio_proposals p JOIN studio_proposal_locations l ON l.id=p.location_id WHERE p.id=$1 AND ($2::boolean OR p.created_by=$3)${lock === "share" ? " FOR SHARE OF p" : lock ? " FOR UPDATE OF p" : ""}`, [uuid.parse(id), isAdmin(actor) || access.is_head, actor.id]);
  if (!p) throw new StudioError("Proposal not found.", 404);
  return p;
}
const canManageProposal = (actor: Actor, p: ProposalOut) => isAdmin(actor) || p.created_by === actor.id;
async function requireDecisionAccess(db: DB, actor: Actor, p: ProposalOut, v: VersionOut, access: ApprovalAccess) {
  const reviewers = await proposalReviewers(db, { created_by: p.created_by, generated_by: v.generated_by }, access.heads.map(head => head.id));
  if (!reviewers.some(reviewer => reviewer.id === actor.id)) throw new StudioError("An assigned proposal head must review this proposal. Administrators may also review proposals they created or generated; staff cannot review their own work.", 403);
}
function expected(p: ProposalOut, version: number) {
  if (p.current_version !== version) throw new StudioError("A newer proposal version exists. Reload before continuing.", 409);
}
async function event(db: PoolClient, actor: Actor, p: ProposalOut, action: string, versionId: string | null = null, detail: unknown = {}) {
  await db.query("INSERT INTO studio_proposal_events(proposal_id,version_id,actor_id,actor_email,action,detail) VALUES($1,$2,$3,$4,$5,$6)", [p.id, versionId, actor.id, actor.email, action, JSON.stringify(detail)]);
  await audit(db, actor, `proposal.${action}`, p.id, detail);
}
async function detail(actor: Actor, id: string) {
  return transaction(async db => {
    // Share-lock the same records that mutations lock, so access, current
    // version and discussion cannot disagree during a concurrent change.
    actor = await lockedActor(db, actor);
    const access = await proposalApprovalAccess(db, actor);
    const p = await proposal(db, actor, id, access, "share");
    const { rows: versions } = await db.query<VersionOut>("SELECT * FROM studio_proposal_versions WHERE proposal_id=$1 ORDER BY version DESC", [id]);
    const { rows: events } = await db.query("SELECT id,version_id,actor_email,action,detail,at FROM studio_proposal_events WHERE proposal_id=$1 ORDER BY id DESC LIMIT 200", [id]);
    const { rows: comments } = await db.query("SELECT * FROM (SELECT c.id,c.version_id,v.version,c.author_id,c.author_name,c.author_email,c.body,c.kind,c.created_at FROM studio_proposal_comments c JOIN studio_proposal_versions v ON v.id=c.version_id WHERE c.proposal_id=$1 ORDER BY c.created_at DESC,c.id DESC LIMIT 200) recent ORDER BY created_at,id", [id]);
    const current = versions.find(v => v.version === p.current_version);
    const approvers = current ? await proposalReviewers(db, { created_by: p.created_by, generated_by: current.generated_by }, access.heads.map(head => head.id)) : [];
    const notifications = current ? await proposalNotificationSummary(db, p.id, current.id) : { queued: 0, sent: 0, failed: 0, cancelled: 0 };
    return { ...p, versions, events, comments, approvers, notifications, permissions: { can_regenerate: canManageProposal(actor,p) && p.status !== "archived", can_archive: canManageProposal(actor,p) && p.status !== "archived", can_decide: approvers.some(head => head.id === actor.id) && p.status !== "archived" && current?.status === "pending", can_download: current?.status === "approved", can_comment: p.status !== "archived" } };
  });
}
async function generate(actor: Actor, request: Request, id?: string, cloning = false) {
  await throttle(`proposal-generate:${actor.id}`, 10, 300);
  const input = z.object({ location_id: uuid, inputs: z.unknown(), expected_version: revision.optional() }).strict().parse(await jsonBody(request));
  if (id && !input.expected_version) throw new StudioError("Reload the proposal before regenerating it.", 409);
  const rawInputs = z.record(z.string(), z.unknown()).parse(input.inputs);
  const proposalId = await transaction(async db => {
    actor = await lockedActor(db, actor);
    const access = await proposalApprovalAccess(db, actor);
    // Bound render concurrency across all Next processes and preserve gap-free
    // numbering. A failed render rolls back the counter and all document rows.
    const { rows: [lock] } = await db.query<{ locked: boolean }>("SELECT pg_try_advisory_xact_lock(934877) AS locked");
    if (!lock.locked) throw new StudioError("Another proposal is being generated. Please retry in a moment.", 429);
    const source = cloning && id ? await proposal(db, actor, id, access, "share") : null;
    if (source) expected(source, input.expected_version!);
    let p = id && !cloning ? await proposal(db, actor, id, access, true) : null;
    if (p) {
      if (!canManageProposal(actor,p)) throw new StudioError("Only the creator or an administrator can regenerate this proposal.",403);
      expected(p, input.expected_version!);
      if (p.status === "archived") throw new StudioError("Archived proposals cannot be regenerated.", 409);
    }
    const reviewers = await proposalReviewers(db, { created_by: p?.created_by ?? actor.id, generated_by: actor.id }, access.heads.map(head => head.id));
    if (!reviewers.length) throw new StudioError("Assign another active proposal head before generating. Staff proposals need an independent reviewer; administrators may review their own work.",409);
    const s = await settings(db), l = await location(input.location_id, db);
    if (!l.is_active) throw new StudioError("This location is inactive.", 409);
    const inputs = await proposalPython<ProposalInputs>({ action: "inputs", inputs: {
      ...rawInputs,
      price_per_seat: rawInputs.price_per_seat ?? l.config.default_seat_rate ?? 0,
      terms: rawInputs.terms ?? l.config.terms ?? s.terms,
      standard_price_per_seat: l.config.default_seat_rate ?? null,
      addons: await resolveAddons(db, rawInputs.addons, l.config.addons ?? []),
      amenity_notes: rawInputs.amenity_notes ?? l.config.amenity_notes ?? {},
    } });
    const included = new Set((inputs.amenities ?? l.config.amenities).map(addonNameKey));
    if (inputs.addons?.some(a => a.quote && included.has(addonNameKey(a.quote.name)))) {
      throw new StudioError("An amenity cannot be both included and a paid addon with the same name. Remove the duplicate inclusion or use a specific premium service name.", 422);
    }
    let ref = p?.ref_no;
    if (!ref) {
      const year = Number(inputs.proposal_date.slice(0, 4));
      const { rows: [counter] } = await db.query<{ value: number }>("INSERT INTO studio_proposal_counters(year,value) VALUES($1,1) ON CONFLICT(year) DO UPDATE SET value=studio_proposal_counters.value+1 RETURNING value", [year]);
      ref = `${s.company.ref_prefix}-${year}-${String(counter.value).padStart(4, "0")}`;
    }
    const rendered = await proposalPython<{ final: string; preview: string; sha256: string; pages: number }>({ action: "render", company: s.company, location_name: l.name, location: l.config, inputs, ref_no: ref, logo: s.logo?.toString("base64"), logo_mime: s.logo_mime, map_image: l.map_image?.toString("base64"), map_mime: l.map_mime });
    const n = p ? p.current_version + 1 : 1;
    if (!p) {
      const { rows } = await db.query<ProposalOut>("INSERT INTO studio_proposals(id,ref_no,client_name,location_id,status,current_version,created_by) VALUES($1,$2,$3,$4,'pending_approval',1,$5) RETURNING *", [randomUUID(), ref, inputs.client_name, l.id, actor.id]);
      p = rows[0];
    } else {
      await db.query("UPDATE studio_proposal_versions SET status='superseded' WHERE proposal_id=$1 AND status<>'superseded'", [p.id]);
      await db.query("UPDATE studio_proposals SET client_name=$2,location_id=$3,status='pending_approval',current_version=$4,updated_at=now() WHERE id=$1", [p.id, inputs.client_name, l.id, n]);
    }
    const versionId = randomUUID();
    const snapshot = { ...(source ? { cloned_from: { id: source.id, ref_no: source.ref_no, version: source.current_version } } : {}), company: s.company, location: { id: l.id, key: l.key, name: l.name, config: l.config }, renderer: { template: "proposal.html", engine: "weasyprint" } };
    await db.query("INSERT INTO studio_proposal_versions(id,proposal_id,version,status,inputs,snapshot,pdf_sha256,page_count,generated_by) VALUES($1,$2,$3,'pending',$4,$5,$6,$7,$8)", [versionId, p.id, n, JSON.stringify(inputs), JSON.stringify(snapshot), rendered.sha256, rendered.pages, actor.id]);
    for (const kind of ["final", "preview"] as const) {
      const bytes = Buffer.from(rendered[kind], "base64");
      if (bytes.subarray(0, 5).toString() !== "%PDF-") throw new StudioError("The generated PDF is invalid.", 503);
      await db.query("INSERT INTO studio_proposal_files(version_id,kind,content) VALUES($1,$2,$3)", [versionId, kind, bytes]);
    }
    await event(db, actor, p, "generated", versionId, { version: n, pages: rendered.pages, sha256: rendered.sha256, approver_ids: reviewers.map(head=>head.id), approval_revision: access.revision });
    if (source) await event(db, actor, p, "cloned", versionId, { source_id: source.id, source_ref: source.ref_no, source_version: source.current_version });
    await enqueueProposalNotification(db,{event:"submitted",proposalId:p.id,versionId,actorId:actor.id});
    return p.id;
  });
  return response(await detail(actor, proposalId), 201);
}
async function decide(actor: Actor, request: Request, id: string, action: "approve" | "reject" | "archive") {
  const input = z.object({ version: revision, note: z.string().trim().max(2000).default("") }).strict().parse(await jsonBody(request));
  if (action === "reject" && !input.note) throw new StudioError("Explain why the proposal needs changes.", 422);
  await transaction(async db => {
    actor = await lockedActor(db, actor);
    const access = await proposalApprovalAccess(db, actor);
    const p = await proposal(db, actor, id, access, true);
    const { rows: [v] } = await db.query<VersionOut>("SELECT * FROM studio_proposal_versions WHERE proposal_id=$1 AND version=$2 FOR UPDATE", [id, p.current_version]);
    if (!v) throw new StudioError("Current proposal version not found.",409);
    if (action === "archive") { if (!canManageProposal(actor,p)) throw new StudioError("Only the creator or an administrator can archive this proposal.",403); }
    else await requireDecisionAccess(db,actor,p,v,access);
    expected(p, input.version);
    if (p.status === "archived") throw new StudioError("This proposal is already archived.", 409);
    if (action === "archive") await db.query("UPDATE studio_proposals SET status='archived',archived_at=now(),updated_at=now() WHERE id=$1", [id]);
    else {
      if (v.status !== "pending") throw new StudioError("This version has already been decided.", 409);
      const status = action === "approve" ? "approved" : "rejected";
      await db.query("UPDATE studio_proposal_versions SET status=$2,decided_by=$3,decided_at=now(),decision_note=$4 WHERE id=$1", [v.id, status, actor.id, input.note || null]);
      await db.query("UPDATE studio_proposals SET status=$2,updated_at=now() WHERE id=$1", [id, status]);
      if (input.note) await insertComment(db,actor,p,v,input.note,action === "approve" ? "approval" : "rejection");
    }
    await event(db, actor, p, action === "archive" ? "archived" : action === "approve" ? "approved" : "rejected", v.id, { version: v.version, note: input.note });
    if (action !== "archive") await enqueueProposalNotification(db,{event:action === "approve" ? "approved" : "rejected",proposalId:p.id,versionId:v.id,actorId:actor.id});
  });
  return response(await detail(actor, id));
}
async function insertComment(db: PoolClient, actor: Actor, p: ProposalOut, v: VersionOut, body: string, kind: "comment" | "approval" | "rejection", requestId?: string) {
  const id = randomUUID();
  await db.query("INSERT INTO studio_proposal_comments(id,proposal_id,version_id,author_id,author_name,author_email,body,kind,request_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9)", [id,p.id,v.id,actor.id,actor.name,actor.email,body,kind,requestId ?? null]);
  return id;
}
async function comment(actor: Actor, request: Request, id: string) {
  const input = z.object({ version: revision, body: z.string().trim().min(1,"Write a comment before posting.").max(2000), request_id: uuid.optional() }).strict().parse(await jsonBody(request));
  await transaction(async db => {
    actor = await lockedActor(db,actor);
    const access = await proposalApprovalAccess(db,actor);
    const p = await proposal(db,actor,id,access,true);
    if (input.request_id) {
      const { rows: [existing] } = await db.query<{body:string;version:number}>("SELECT c.body,v.version FROM studio_proposal_comments c JOIN studio_proposal_versions v ON v.id=c.version_id WHERE c.proposal_id=$1 AND c.author_id=$2 AND c.request_id=$3",[p.id,actor.id,input.request_id]);
      if (existing) {
        if (existing.body !== input.body || existing.version !== input.version) throw new StudioError("This comment request was already used for different content. Reload before trying again.",409);
        return;
      }
    }
    expected(p,input.version);
    if (p.status === "archived") throw new StudioError("Archived proposals cannot receive new comments.",409);
    const { rows: [v] } = await db.query<VersionOut>("SELECT * FROM studio_proposal_versions WHERE proposal_id=$1 AND version=$2 FOR SHARE",[p.id,p.current_version]);
    if (!v) throw new StudioError("Current proposal version not found.",409);
    const commentId = await insertComment(db,actor,p,v,input.body,"comment",input.request_id);
    await db.query("UPDATE studio_proposals SET updated_at=now() WHERE id=$1",[p.id]);
    await event(db,actor,p,"commented",v.id,{version:v.version,comment_id:commentId});
  });
  return response(await detail(actor,id));
}
async function retryNotifications(actor: Actor, id: string) {
  await transaction(async db => {
    actor=await lockedActor(db,actor);admin(actor);
    const access=await proposalApprovalAccess(db,actor);
    const p=await proposal(db,actor,id,access,true);
    await retryProposalNotifications(db,p.id);
    await audit(db,actor,"proposal.notifications-retry",p.id);
  });
  return response(await detail(actor,id));
}
async function pdf(actor: Actor, id: string, n: number, kind: string) {
  return transaction(async db => {
    actor = await lockedActor(db, actor);
    const access = await proposalApprovalAccess(db, actor);
    const p = await proposal(db, actor, id, access, true);
    const { rows: [v] } = await db.query<VersionOut & { content: Buffer }>("SELECT v.*,f.content FROM studio_proposal_versions v JOIN studio_proposal_files f ON f.version_id=v.id WHERE v.proposal_id=$1 AND v.version=$2 AND f.kind=$3", [id, n, kind === "preview.pdf" ? "preview" : "final"]);
    if (!v) throw new StudioError("PDF not found.", 404);
    if (kind !== "preview.pdf") {
      expected(p, n);
      if (v.status !== "approved") throw new StudioError("The current version must be approved before the clean PDF is available.", 409);
    }
    const download = kind === "download.pdf";
    if (download) await event(db, actor, p, "downloaded", v.id, { version: n });
    const filename = `${p.ref_no}-${p.client_name.slice(0, 60)}-v${n}${kind === "preview.pdf" ? "-draft" : ""}.pdf`.replace(/[^a-zA-Z0-9._-]/g, "-");
    return new Response(new Uint8Array(v.content), { headers: { "Content-Type": "application/pdf", "Content-Disposition": `${download ? "attachment" : "inline"}; filename="${filename}"`, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff", "X-Frame-Options": "SAMEORIGIN" } });
  });
}
async function imageRoute(actor: Actor, request: Request, locationId?: string) {
  const isLocation = Boolean(locationId), method = request.method;
  if (locationId) uuid.parse(locationId);
  if (method === "GET") {
    const rows = isLocation ? await query<{ content: Buffer; mime: string }>("SELECT map_image AS content,map_mime AS mime FROM studio_proposal_locations WHERE id=$1", [locationId]) : await query<{ content: Buffer; mime: string }>("SELECT logo AS content,logo_mime AS mime FROM studio_proposal_settings WHERE id=true");
    if (!rows[0]?.content) throw new StudioError("Image not found.", 404);
    return new Response(new Uint8Array(rows[0].content), { headers: { "Content-Type": rows[0].mime, "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" } });
  }
  admin(actor);
  let bytes: Buffer | null = null;
  if (method === "PUT") {
    const raw = await boundedBytes(request, 2 * 1024 * 1024);
    try {
      const image = sharp(raw, { limitInputPixels: 16_000_000, animated: false }), meta = await image.metadata();
      if (!["png", "jpeg", "webp"].includes(meta.format || "") || (meta.pages || 1) > 1) throw new Error("format");
      bytes = await image.rotate().resize({ width: 1800, height: 1800, fit: "inside", withoutEnlargement: true }).png().toBuffer();
    } catch { throw new StudioError("Upload a still PNG, JPEG or WebP image under 2 MB and 16 megapixels.", 422); }
  } else if (method !== "DELETE") throw new StudioError("Method not allowed.", 405);
  await transaction(async db => {
    actor = await lockedActor(db, actor); admin(actor);
    const result = isLocation ? await db.query("UPDATE studio_proposal_locations SET map_image=$2,map_mime=$3,updated_at=now() WHERE id=$1", [locationId, bytes, bytes ? "image/png" : null]) : await db.query("UPDATE studio_proposal_settings SET logo=$1,logo_mime=$2,updated_at=now() WHERE id=true", [bytes, bytes ? "image/png" : null]);
    if (!result.rowCount) throw new StudioError("Settings not found.", 404);
    await audit(db, actor, isLocation ? "proposal.location-image" : "proposal.logo", locationId || null, { removed: !bytes });
  });
  return response({ ok: true });
}

export async function proposalsRequest(request: Request, actor: Actor, path: string[]) {
  const route = path.join("/"), method = request.method;
  if (method !== "GET") await throttle(`proposal-write:${actor.id}`, 40);
  if (route === "settings/logo") return imageRoute(actor, request);
  if (path.length === 3 && path[0] === "locations" && path[2] === "map") return imageRoute(actor, request, path[1]);
  if (route === "bootstrap" && method === "GET") {
    const [[s], locations] = await Promise.all([
      query("SELECT company,terms,amenities,revision,updated_at,(logo IS NOT NULL) AS has_logo,(company->>'legal_name' <> '') AS configured FROM studio_proposal_settings WHERE id=true"),
      query("SELECT id,key,name,config,is_active,revision,updated_at,(map_image IS NOT NULL) AS has_map FROM studio_proposal_locations ORDER BY name"),
    ]);
    if (!s) throw new StudioError("Set up the company profile before generating proposals.", 409);
    const access = await transaction(async db => { actor=await lockedActor(db,actor);return proposalApprovalAccess(db,actor); });
    return response({ agent_id: "proposal-generator", me: { user_id: actor.id, email: actor.email, is_admin: isAdmin(actor), is_module_head: access.is_head, can_review: isAdmin(actor) || access.is_head }, settings: { ...s, amenities: await transaction(readAmenities) }, addons: await transaction(readAddons), locations: locations.map(l => ({ ...l, valid: Boolean(l.config.short_name && l.config.address_lines?.length) })) });
  }
  if (route === "addons" && method === "GET") return response(await transaction(readAddons));
  if (route === "addons" && method === "POST" || path.length === 2 && path[0] === "addons" && method === "PATCH") {
    const adding = method === "POST";
    const input = (adding ? addonInput : addonUpdate).parse(await jsonBody(request));
    const saved = await transaction(async db => {
      actor = await lockedActor(db, actor);
      if (!adding) admin(actor);
      // Serialise catalogue writes so duplicate names produce a useful conflict.
      await db.query("SELECT pg_advisory_xact_lock(934881)");
      const id = adding ? randomUUID() : uuid.parse(path[1]);
      const { rowCount: duplicate } = await db.query("SELECT 1 FROM studio_proposal_addons WHERE normalized_name=$1 AND id<>$2", [addonNameKey(input.name), id]);
      if (duplicate) throw new StudioError("This addon already exists in the shared catalogue. Select it or edit its existing entry.", 409);
      const values = [id, input.name, addonNameKey(input.name), input.category, input.description, input.unit_label, input.billing_period, input.default_price, input.is_active];
      const result = adding
        ? await db.query("INSERT INTO studio_proposal_addons(id,name,normalized_name,category,description,unit_label,billing_period,default_price,is_active,created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) RETURNING id", [...values, actor.id])
        : await db.query("UPDATE studio_proposal_addons SET name=$2,normalized_name=$3,category=$4,description=$5,unit_label=$6,billing_period=$7,default_price=$8,is_active=$9,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$10 RETURNING id", [...values, (input as z.infer<typeof addonUpdate>).revision]);
      if (!result.rowCount) throw new StudioError("This addon changed. Reload before saving.", 409);
      await audit(db, actor, adding ? "proposal.addon-create" : "proposal.addon-update", id);
      return (await readAddons(db)).find(a => a.id === id);
    });
    return response(saved, adding ? 201 : 200);
  }
  if (route === "settings" && method === "PUT") {
    admin(actor);
    const input = z.object({ company: z.unknown(), terms: z.unknown(), amenities: z.array(z.string()).optional(), revision }).strict().parse(await jsonBody(request));
    const value = await proposalPython<{ company: CompanyProfile; terms: Terms; amenities: string[] }>({ action: "settings", ...input, amenities: input.amenities ?? [] });
    await transaction(async db => {
      actor = await lockedActor(db, actor); admin(actor);
      const r = await db.query("UPDATE studio_proposal_settings SET company=$1,terms=$2,amenities=COALESCE($3::jsonb,amenities),revision=revision+1,updated_at=now() WHERE id=true AND revision=$4", [JSON.stringify(value.company), JSON.stringify(value.terms), input.amenities === undefined ? null : JSON.stringify(value.amenities), input.revision]);
      if (!r.rowCount) throw new StudioError("Settings changed. Reload before saving.", 409);
      await audit(db, actor, "proposal.settings", null);
    });
    return response(settingsOut(await settings()));
  }
  if (route === "settings/amenities" && method === "POST") {
    const { label } = z.object({ label: z.string().trim().min(2).max(80) }).strict().parse(await jsonBody(request));
    const amenities = await transaction(async db => {
      actor = await lockedActor(db, actor);
      return addAmenities(db, [label], actor);
    });
    return response({ amenities });
  }
  if (route === "settings/amenities" && method === "DELETE") {
    admin(actor);
    const { label } = z.object({ label: z.string().trim().min(2).max(80) }).strict().parse(await jsonBody(request));
    const amenities = await transaction(async db => {
      actor = await lockedActor(db, actor); admin(actor);
      const { rows: [current] } = await db.query<{ amenities: string[] }>("SELECT amenities FROM studio_proposal_settings WHERE id=true FOR UPDATE");
      if (!current) throw new StudioError("Set up the shared catalogue first.", 409);
      const key = normalizeAmenityName(label);
      const next = current.amenities.filter(a => normalizeAmenityName(a) !== key);
      await db.query("UPDATE studio_proposal_settings SET amenities=$1,revision=revision+1,updated_at=now() WHERE id=true", [JSON.stringify(next)]);
      const remaining = await readAmenities(db);
      // readAmenities also includes standard and site-specific services. Never
      // claim to remove these while they would reappear on the next refresh.
      if (remaining.some(a => normalizeAmenityName(a) === key)) throw new StudioError("This amenity is part of the standard list or is still used by a location. Remove it from the location first.", 409);
      await audit(db, actor, "amenities.remove", null, { label });
      return remaining;
    });
    return response({ amenities });
  }
  if (route === "locations" && method === "GET") return response((await query<Location>("SELECT * FROM studio_proposal_locations ORDER BY name")).map(locationOut));
  if (route === "locations" && method === "POST" || path.length === 2 && path[0] === "locations" && method === "PATCH") {
    admin(actor);
    const adding = method === "POST";
    const input = (adding ? createLocationInput : updateLocationInput).parse(await jsonBody(request));
    const config = await proposalPython<LocationConfig>({ action: "location", config: input.config });
    const l = await transaction(async db => {
      actor = await lockedActor(db, actor); admin(actor);
      config.addons = await validateLocationAddons(db, config.addons);
      let saved: Location | undefined;
      if (adding) {
        const base = input.key || locationCodeFromName(input.name);
        for (let attempt = 0; attempt < 3 && !saved; attempt++) {
          const key = attempt === 0 ? base : `${base.slice(0, 31).replace(/-+$/g, "")}-${randomUUID().slice(0, 8)}`;
          const result = await db.query<Location>("INSERT INTO studio_proposal_locations(key,name,config,is_active) VALUES($1,$2,$3,$4) ON CONFLICT(key) DO NOTHING RETURNING *", [key, input.name, JSON.stringify(config), input.is_active]);
          saved = result.rows[0];
          if (!saved && input.key) throw new StudioError("This location code is already in use. Choose another code or leave it blank to create one automatically.", 409);
        }
        if (!saved) throw new StudioError("Could not create a unique location code. Please try saving again.", 409);
      } else {
        const result = await db.query<Location>("UPDATE studio_proposal_locations SET name=$2,config=$3,is_active=$4,revision=revision+1,updated_at=now() WHERE id=$1 AND revision=$5 RETURNING *", [uuid.parse(path[1]), input.name, JSON.stringify(config), input.is_active, input.revision]);
        saved = result.rows[0];
        if (!saved) throw new StudioError("Location changed. Reload before saving.", 409);
      }
      await addAmenities(db, config.amenities, actor);
      await audit(db, actor, "proposal.location", saved.id, { created: adding });
      return saved;
    });
    return response(locationOut(l), adding ? 201 : 200);
  }
  if (!route && method === "GET") {
    const params = new URL(request.url).searchParams;
    const status = z.enum(["pending_approval", "approved", "rejected", "archived", ""]).parse(params.get("status") || "");
    return response(await transaction(async db => {
      actor=await lockedActor(db,actor);
      const access=await proposalApprovalAccess(db,actor);
      return (await db.query("SELECT p.*,l.name AS location_name,(v.inputs->>'seat_count')::int AS seat_count,(v.inputs->>'price_per_seat')::numeric AS price_per_seat,v.inputs->>'configuration_type' AS configuration_type,v.inputs->'terms'->>'gst' AS gst,v.inputs->'addons' AS addons FROM studio_proposals p JOIN studio_proposal_locations l ON l.id=p.location_id LEFT JOIN studio_proposal_versions v ON v.proposal_id=p.id AND v.version=p.current_version WHERE ($1::boolean OR p.created_by=$2) AND ($3='' OR p.status=$3) AND ($4::boolean OR p.status<>'archived') AND (p.client_name ILIKE $5 OR p.ref_no ILIKE $5) ORDER BY p.updated_at DESC LIMIT 200", [isAdmin(actor)||access.is_head, actor.id, status, params.get("include_archived") === "true" || status === "archived", `%${(params.get("q") || "").slice(0, 120)}%`])).rows;
    }));
  }
  if (!route && method === "POST") return generate(actor, request);
  if (path.length === 1 && method === "GET") return response(await detail(actor, uuid.parse(path[0])));
  if (path.length === 3 && path[1] === "notifications" && path[2] === "retry" && method === "POST") return retryNotifications(actor,uuid.parse(path[0]));
  if (path.length === 2 && method === "POST") {
    const id = uuid.parse(path[0]);
    if (path[1] === "clone") return generate(actor, request, id, true);
    if (path[1] === "versions") return generate(actor, request, id);
    if (path[1] === "comments") return comment(actor,request,id);
    if (path[1] === "approve" || path[1] === "reject" || path[1] === "archive") return decide(actor, request, id, path[1]);
  }
  if (path.length === 4 && path[1] === "versions" && ["preview.pdf", "view.pdf", "download.pdf"].includes(path[3]) && method === "GET") return pdf(actor, uuid.parse(path[0]), z.coerce.number().int().min(1).max(2147483647).parse(path[2]), path[3]);
  throw new StudioError("Not found.", 404);
}
