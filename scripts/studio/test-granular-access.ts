import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import { PDFDocument } from "pdf-lib";
import { entryModuleByKind, type Module } from "../../lib/studio/permissions";
import type { Entry } from "../../lib/studio/entries";
import type { Kind } from "../../lib/studio/validation";

// This suite deliberately changes grants and exercises real HTTP mutations.
// It must never target the normal development database or a remote environment.
const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(config.databaseURL), base = new URL(config.baseURL);
if (!["127.0.0.1", "localhost"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_") || !["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("Isolated local verification database and server required.");
const db = new Pool({ connectionString: config.databaseURL });
const memberId = config.users.member2.id;
const { rows: [original] } = await db.query('SELECT role,modules,disabled FROM "user" WHERE id=$1', [memberId]);
const entryIds: string[] = [], mediaIds: string[] = [];
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual, expected, label); checks++; }
async function expect(response: Response, status: number, label: string) {
  assert.equal(response.status, status, `${label}: ${response.status} ${response.status === status ? "" : (await response.text()).slice(0, 240)}`);
  checks++;
  return response;
}
class Client {
  jar = new Map<string, string>();
  async call(route: string, method = "GET", data?: unknown) {
    const form = data instanceof FormData;
    const response = await fetch(config.baseURL + route, { method, redirect: "manual", headers: { origin: config.baseURL, cookie: [...this.jar].map(([key, value]) => `${key}=${value}`).join("; "), ...(!form ? { "content-type": "application/json" } : {}) }, body: data === undefined ? undefined : form ? data : JSON.stringify(data) });
    for (const cookie of response.headers.getSetCookie()) { const [pair] = cookie.split(";"); const separator = pair.indexOf("="); this.jar.set(pair.slice(0, separator), pair.slice(separator + 1)); }
    return response;
  }
  async json<T>(route: string, status: number, label: string, method = "GET", data?: unknown): Promise<T> { return (await expect(await this.call(route, method, data), status, label)).json(); }
  async login(key: string) { await expect(await this.call("/api/auth/sign-in/email", "POST", config.users[key]), 200, `${key} login`); }
}
const admin = new Client(), staff = new Client(), anonymous = new Client();
const kinds = Object.keys(entryModuleByKind) as Kind[];
const pageByKind: Record<Kind, string> = { blog: "blogs", news: "news", "case-study": "case-studies", logo: "logos", testimonial: "testimonials", promotion: "promotions", location: "locations", opportunity: "opportunities" };
const fixtures = {} as Record<Kind, Entry>;
const revisions = {} as Record<Kind, string>;
const prefix = `rbac-${randomUUID().slice(0, 8)}`;
const readyId = randomUUID(), failedId = randomUUID(), trashedId = randomUUID(), manageableId = randomUUID();
async function grant(modules: Module[]) {
  // Keep one test session to prove each request loads current DB grants; real
  // access changes via the admin API are separately checked for session revocation.
  await db.query('UPDATE "user" SET modules=$2::text[],disabled=false WHERE id=$1', [memberId, modules]);
  await db.query("DELETE FROM studio_limits WHERE key=$1", [`save:${memberId}`]);
}
function data(kind: Kind, suffix: string) {
  return {
    title: `${prefix} ${kind} ${suffix}`, name: `${prefix} ${kind} ${suffix}`, slug: `${prefix}-${kind}-${suffix}`, excerpt: "Granular access verification.",
    body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Permission test content." }] }] },
    client: "Test company", challenge: "Test challenge", solution: "Test solution", results: "Test results", quote: "Test testimonial.",
    ...(kind === "opportunity" ? { category: "Engineering", opportunity: { headline: "Software engineer", city: "Salem", experienceYears: 2, skills: ["TypeScript"], resumeId: fixtures.opportunity?.draft.opportunity.resumeId || "" } } : {}),
    ...(kind === "logo" ? { mediaId: readyId, alt: "Test logo" } : {}),
    ...(kind === "promotion" ? { coverMediaId: readyId, coverAlt: "Test poster", endsAt: new Date(Date.now() + 86400000).toISOString() } : {}),
    ...(kind === "location" ? { gallery: [readyId], location: { cityName: "Test city", citySlug: "test-city", address: "Test address", phone: "+919876543210", email: "centre@studio-test.local", operatingHours: "9 AM to 6 PM" } } : {}),
  };
}
async function create(client: Client, kind: Kind, suffix: string) {
  const id = randomUUID(); entryIds.push(id);
  const draft = data(kind, suffix);
  if (draft.opportunity) draft.opportunity.resumeId = "";
  let entry = await client.json<Entry>("/api/studio/entries", 200, `Create ${kind}`, "POST", { id, kind, version: 0, data: draft });
  if (kind === "opportunity") {
    const pdf = await PDFDocument.create(); pdf.addPage(); const form = new FormData();
    form.set("file", new File([new Uint8Array(await pdf.save())], "fixture-resume.pdf", { type: "application/pdf" }));
    const file = await client.json<{id:string}>(`/api/studio/opportunities/${id}/resume`, 201, "Upload fixture resume", "POST", form);
    entry = await client.json<Entry>("/api/studio/entries", 200, "Attach fixture resume", "POST", { id, kind, version: entry.version, data: { ...entry.draft, opportunity: { ...entry.draft.opportunity, resumeId: file.id } } });
  }
  return entry;
}
async function action(client: Client, entry: Entry, action: string, extra = {}) {
  return client.json<Entry>(`/api/studio/entries/${entry.id}`, 200, `${entry.kind}: ${action}`, "PATCH", { version: entry.version, action, ...extra });
}

try {
  await db.query('DELETE FROM "rateLimit"');
  await db.query('UPDATE "user" SET role=\'member\',disabled=false WHERE id=$1', [memberId]);
  await Promise.all([admin.login("admin"), staff.login("member2")]);
  const artwork = await sharp({ create: { width: 24, height: 24, channels: 3, background: "#28706a" } }).webp().toBuffer();
  for (const [id, status] of [[readyId, "ready"], [failedId, "failed"], [trashedId, "trashed"], [manageableId, "ready"]]) {
    mediaIds.push(id);
    await db.query("INSERT INTO studio_media(id,owner_id,filename,mime,bytes,sha256,purpose,status,variants) VALUES($1,$2,$3,'image/webp',$4,$5,'image',$6,$7)", [id, config.users.admin.id, `${prefix}-${status}-${id}.webp`, artwork.length, id, status, JSON.stringify({ thumb: { width: 24, height: 24, bytes: artwork.length }, display: { width: 24, height: 24, bytes: artwork.length } })]);
    const directory = path.join(config.dataDir, "media", id); await fs.mkdir(directory, { recursive: true });
    for (const name of ["original.bin", "thumb.webp", "display.webp"]) await fs.writeFile(path.join(directory, name), artwork);
  }
  for (const kind of kinds) {
    fixtures[kind] = await create(admin, kind, "baseline");
    const history = await admin.json<{ id: string }[]>(`/api/studio/entries/${fixtures[kind].id}?revisions=1`, 200, `Admin reads ${kind} revisions`);
    revisions[kind] = history[0].id;
  }

  for (const allowed of kinds) {
    const grantedModule = entryModuleByKind[allowed]; await grant([grantedModule]);
    for (const kind of kinds) {
      const permitted = allowed === kind, status = permitted ? 200 : 403, entry = fixtures[kind];
      await expect(await staff.call(`/api/studio/entries?kind=${kind}`), status, `${grantedModule}: list ${kind}`);
      await expect(await staff.call(`/api/studio/entries?kind=${kind}&trash=true`), status, `${grantedModule}: trash list ${kind}`);
      await expect(await staff.call(`/api/studio/entries/${entry.id}`), status, `${grantedModule}: read ${kind}`);
      await expect(await staff.call(`/api/studio/entries/${entry.id}?revisions=1`), status, `${grantedModule}: history ${kind}`);
      const page = await expect(await staff.call(`/admin/${pageByKind[kind]}`), permitted ? 200 : 307, `${grantedModule}: page ${kind}`);
      if (!permitted) {
        eq(page.headers.get("location"), "/admin", "Forbidden page redirects safely");
        for (const version of [0, entry.version]) await expect(await staff.call("/api/studio/entries", "POST", { id: version ? entry.id : randomUUID(), kind, version, data: data(kind, "denied") }), 403, `${grantedModule}: create/edit denied for ${kind}`);
        // The body claims the permitted kind but the ID belongs to another module.
        await expect(await staff.call("/api/studio/entries", "POST", { id: entry.id, kind: allowed, version: 0, data: data(allowed, "spoof") }), 403, `${grantedModule}: stored kind blocks ID overwrite of ${kind}`);
        for (const operation of ["publish", "schedule", "archive", "trash", "restore-trash", "cancel-schedule", "restore-revision"]) await expect(await staff.call(`/api/studio/entries/${entry.id}`, "PATCH", { action: operation, version: 99999, revisionId: revisions[kind], scheduledAt: new Date(Date.now() + 120000).toISOString() }), 403, `${grantedModule}: ${operation} denied before version checks for ${kind}`);
      }
    }
    let entry = fixtures[allowed];
    const created = await create(staff, allowed, "staff-created");
    eq(created.kind, allowed, "Permitted kind created");
    entry = await staff.json<Entry>("/api/studio/entries", 200, `${grantedModule}: edit allowed`, "POST", { id: entry.id, kind: allowed, version: entry.version, data: data(allowed, "edited") });
    entry = await action(staff, entry, "publish");
    entry = await action(staff, entry, "restore-revision", { revisionId: revisions[allowed] });
    eq(entry.draft.title, data(allowed, "baseline").title, "Allowed revision restores original draft");
    const other = kinds.find(kind => kind !== allowed)!;
    await expect(await staff.call(`/api/studio/entries/${entry.id}`, "PATCH", { action: "restore-revision", version: entry.version, revisionId: revisions[other] }), 404, "Revision ID from another entry cannot be imported");
    entry = await action(staff, entry, "schedule", { scheduledAt: new Date(Date.now() + 120000).toISOString() });
    entry = await action(staff, entry, "cancel-schedule");
    entry = await action(staff, entry, "trash");
    entry = await action(staff, entry, "restore-trash");
    fixtures[allowed] = entry;
    const status = await staff.json<{ counts: { kind: Kind }[] }>("/api/studio/status", 200, `${grantedModule}: dashboard status`);
    eq(status.counts.map(row => row.kind), [allowed], "Counts expose only the allowed content section");
    const media = await staff.json<{ items: { id: string; status: string }[] }>(`/api/studio/media?q=${prefix}`, 200, `${grantedModule}: image picker`);
    eq(media.items.every(item => item.status === "ready"), true, "Picker contains only ready images");
    eq(media.items.some(item => item.id === readyId), true, "Shared ready image is selectable");
    for (const id of [failedId, trashedId]) await expect(await staff.call(`/api/studio/media/${id}`), 404, "Non-ready media metadata stays private");
    await expect(await staff.call(`/api/studio/media/${readyId}`), 200, "Ready image metadata readable");
    await expect(await staff.call("/api/studio/media?trash=true"), 403, "Editor cannot inspect media trash");
    await expect(await staff.call("/api/studio/media", "POST", {}), 403, "Editor cannot upload media");
    for (const operation of ["trash", "restore", "retry"]) await expect(await staff.call(`/api/studio/media/${manageableId}`, "PATCH", { action: operation, version: 1 }), 403, "Editor cannot manage media");
    await expect(await staff.call(`/media/${manageableId}/display`), 200, "Editor can preview ready unpublished artwork");
    await expect(await staff.call(`/media/${readyId}/original`), 404, "Editor cannot download originals");
    await expect(await staff.call("/admin/media"), 307, "Editor cannot open media administration");
  }

  await grant(["media"]);
  for (const kind of kinds) await expect(await staff.call(`/api/studio/entries?kind=${kind}`), 403, `Media grant does not grant ${kind}`);
  eq((await staff.json<{ counts: unknown[] }>("/api/studio/status", 200, "Media-only dashboard")).counts, [], "Media-only counts are empty");
  await expect(await staff.call("/admin/media"), 200, "Media manager page allowed");
  await expect(await staff.call("/api/studio/media?trash=true"), 200, "Media manager sees trash");
  await expect(await staff.call(`/api/studio/media/${failedId}`), 200, "Media manager sees failed media");
  await expect(await staff.call(`/media/${readyId}/original`), 200, "Media manager can download original");
  const trashed = await staff.json<{ version: number }>(`/api/studio/media/${manageableId}`, 200, "Media manager trashes unreferenced image", "PATCH", { action: "trash", version: 1 });
  await expect(await staff.call(`/api/studio/media/${manageableId}`, "PATCH", { action: "restore", version: trashed.version }), 200, "Media manager restores image");
  const upload = new FormData(); upload.set("file", new File([new Uint8Array(artwork)], `${prefix}-upload.webp`, { type: "image/webp" })); upload.set("purpose", "image");
  const uploaded = await staff.json<{ id: string }>("/api/studio/media", 202, "Media manager uploads image", "POST", upload); mediaIds.push(uploaded.id);

  await grant([]);
  for (const kind of kinds) await expect(await staff.call(`/api/studio/entries?kind=${kind}`), 403, `No grants denies ${kind}`);
  await expect(await staff.call("/api/studio/media"), 403, "No grants denies media browsing");
  await expect(await staff.call(`/media/${manageableId}/display`), 404, "No grants denies private preview");
  await expect(await anonymous.call(`/media/${manageableId}/display`), 404, "Anonymous private preview denied");
  await expect(await anonymous.call(`/api/studio/entries/${fixtures.blog.id}`), 401, "Anonymous entry denied");
  for (const invalid of ["content", "unknown"]) await expect(await admin.call("/api/studio/users", "PATCH", { id: memberId, action: "modules", modules: [invalid] }), 422, `Cannot assign ${invalid} grant`);

  // A grant revoked while a save is waiting must be rechecked inside its
  // transaction, after acquiring the user row lock, before any entry is changed.
  await grant(["blogs"]);
  const lock = await db.connect();
  const raceId = randomUUID(); entryIds.push(raceId);
  let pending: Promise<Response> | undefined;
  try {
    await lock.query("BEGIN");
    await lock.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [memberId]);
    pending = staff.call("/api/studio/entries", "POST", { id: raceId, kind: "blog", version: 0, data: data("blog", "revoked-race") });
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const { rows: [row] } = await db.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM \"user\" WHERE id=$1 FOR SHARE%') AS waiting");
      if (row.waiting) { waiting = true; break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    eq(waiting, true, "Content mutation waits for access-change lock");
    await lock.query('UPDATE "user" SET modules=\'{}\'::text[] WHERE id=$1', [memberId]);
    await lock.query("COMMIT");
    await expect(await pending, 403, "Mutation rejects grant revoked while request was in flight");
    eq((await db.query("SELECT id FROM studio_entries WHERE id=$1", [raceId])).rowCount, 0, "Revoked save makes no entry");
  } finally { await lock.query("ROLLBACK"); lock.release(); if (pending) await pending; }

  await expect(await admin.call("/api/studio/users", "PATCH", { id: memberId, action: "modules", modules: ["blogs"] }), 200, "Admin assigns one explicit section");
  await expect(await staff.call("/api/studio/entries?kind=blog"), 401, "Access change invalidates old session");
  await staff.login("member2");
  await expect(await staff.call("/api/studio/entries?kind=blog"), 200, "Fresh session has newly assigned blog access");
  await expect(await staff.call("/api/studio/entries?kind=news"), 403, "Fresh session has no implicit news access");
  await expect(await admin.call("/api/studio/users", "PATCH", { id: memberId, action: "modules", modules: [] }), 200, "Admin revokes all sections");
  await expect(await staff.call("/api/studio/entries?kind=blog"), 401, "Revocation immediately invalidates session");
  await staff.login("member2");
  await expect(await staff.call("/api/studio/entries?kind=blog"), 403, "New session cannot regain revoked module");
  await fs.writeFile(".local/granular-access-verification.json", JSON.stringify({ passed: true, checks, at: new Date().toISOString() }, null, 2));
  console.log(`PASS: ${checks} granular RBAC HTTP checks, including concurrent revocation.`);
} finally {
  await db.query('UPDATE "user" SET role=$2,modules=$3::text[],disabled=$4 WHERE id=$1', [memberId, original.role, original.modules, original.disabled]);
  await db.query('DELETE FROM "session" WHERE "userId"=$1', [memberId]);
  await db.query("DELETE FROM studio_media_usage WHERE entry_id=ANY($1::uuid[])", [entryIds]);
  await db.query("DELETE FROM studio_slugs WHERE entry_id=ANY($1::uuid[])", [entryIds]);
  await db.query("DELETE FROM studio_revisions WHERE entry_id=ANY($1::uuid[])", [entryIds]);
  await db.query("DELETE FROM studio_opportunity_resumes WHERE entry_id=ANY($1::uuid[])", [entryIds]);
  await db.query("DELETE FROM studio_entries WHERE id=ANY($1::uuid[])", [entryIds]);
  await db.query("DELETE FROM studio_media WHERE id=ANY($1::uuid[])", [mediaIds]);
  for (const id of mediaIds) await fs.rm(path.join(config.dataDir, "media", id), { recursive: true, force: true });
  await db.query("DELETE FROM studio_limits WHERE key=ANY($1::text[])", [[`save:${memberId}`, `upload:${memberId}`]]);
  await db.query('DELETE FROM "rateLimit"');
  await db.end();
}
