import assert from "node:assert/strict";
import { readFile, writeFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { PDFDocument } from "pdf-lib";
import type { Entry } from "../../lib/studio/entries";

const config = JSON.parse(await readFile(".local/verification.json", "utf8"));
const url = new URL(config.databaseURL), origin = new URL(config.baseURL);
if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_") || !["localhost", "127.0.0.1"].includes(origin.hostname)) throw new Error("An isolated local verification database is required.");
const db = new Pool({ connectionString: config.databaseURL });
const ids: string[] = [], member = config.users.member2;
const { rows: [original] } = await db.query('SELECT modules FROM "user" WHERE id=$1', [member.id]);
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual, expected, label); checks++; }
async function status(response: Response, expected: number, label: string) { assert.equal(response.status, expected, `${label}: ${response.status} ${response.status === expected ? "" : (await response.text()).slice(0, 250)}`); checks++; return response; }
class Client {
  jar = new Map<string, string>();
  async call(path: string, method = "GET", data?: unknown, sameOrigin = true) {
    const form = data instanceof FormData;
    const response = await fetch(config.baseURL + path, { method, redirect: "manual", headers: { origin: sameOrigin ? config.baseURL : "https://untrusted.invalid", cookie: [...this.jar].map(([key, value]) => `${key}=${value}`).join("; "), ...(!form ? { "content-type": "application/json" } : {}) }, body: data === undefined ? undefined : form ? data : JSON.stringify(data) });
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(";")[0], position = pair.indexOf("="); this.jar.set(pair.slice(0, position), pair.slice(position + 1)); }
    return response;
  }
  async json<T>(path: string, expected: number, label: string, method = "GET", data?: unknown): Promise<T> { return (await status(await this.call(path, method, data), expected, label)).json(); }
  async login(key: string) { await status(await this.call("/api/auth/sign-in/email", "POST", config.users[key]), 200, `${key} login`); }
}
const staff = new Client(), outsider = new Client(), reader = new Client(), anonymous = new Client();
const prefix = `opportunity-check-${randomUUID().slice(0, 8)}`;
async function pdf(label: string) { const document = await PDFDocument.create(); document.addPage().drawText(label); return new Uint8Array(await document.save()); }
async function upload(id: string, bytes: Uint8Array) {
  const form = new FormData(); form.set("file", new File([Buffer.from(bytes)], "candidate-resume.pdf", { type: "application/pdf" }));
  return staff.json<{ id: string }>(`/api/studio/opportunities/${id}/resume`, 201, "Staff uploads PDF without media permission", "POST", form);
}
const draft = (name: string) => ({ title: name, slug: name, excerpt: `${prefix} public summary`, category: "Engineering", opportunity: { headline: "Software engineer", city: "Salem", experienceYears: 2, skills: ["TypeScript", "SQL"], workMode: "Remote", sample: true } });
async function create(name: string) { const id = randomUUID(); ids.push(id); return staff.json<Entry>("/api/studio/entries", 200, "Create candidate draft", "POST", { id, kind: "opportunity", version: 0, data: draft(name) }); }
async function save(entry: Entry, data = entry.draft) { return staff.json<Entry>("/api/studio/entries", 200, "Save candidate draft", "POST", { id: entry.id, kind: "opportunity", version: entry.version, data }); }
async function action(entry: Entry, action: string, extra = {}) { return staff.json<Entry>(`/api/studio/entries/${entry.id}`, 200, action, "PATCH", { version: entry.version, action, ...extra }); }
try {
  await db.query('DELETE FROM "rateLimit"');
  await db.query('UPDATE "user" SET modules=ARRAY[\'opportunities\'] WHERE id=$1', [member.id]);
  await staff.login("member2"); await outsider.login("sales");
  await status(await reader.call("/api/studio/entries?kind=opportunity"), 401, "Anonymous cannot browse drafts");
  await status(await outsider.call("/api/studio/entries?kind=opportunity"), 403, "Other module grant cannot browse candidates");
  await status(await outsider.call("/admin/opportunities"), 307, "Other module grant cannot open editor");
  await status(await staff.call("/admin/opportunities"), 200, "Candidate editor accessible");
  let entry = await create(prefix);
  const publicPath = `/opportunities/${entry.draft.slug}`, filePath = `/api/public/opportunities/${entry.id}/resume`;
  await status(await reader.call(publicPath), 404, "Draft profile stays private");
  await status(await reader.call(filePath), 401, "Draft PDF stays private");
  await status(await staff.call(`/api/studio/entries/${entry.id}`, "PATCH", { action: "publish", version: entry.version }), 422, "Cannot publish without resume");
  const form = new FormData(); form.set("file", new File(["not a PDF"], "resume.pdf", { type: "application/pdf" }));
  await status(await staff.call(`/api/studio/opportunities/${entry.id}/resume`, "POST", form), 422, "File signature checked");
  await status(await outsider.call(`/api/studio/opportunities/${entry.id}/resume`, "POST", form), 403, "Upload requires opportunity permission");
  await status(await staff.call(`/api/studio/opportunities/${entry.id}/resume`, "POST", form, false), 403, "Cross-origin upload blocked");
  const firstPDF = await pdf("First approved version"), first = await upload(entry.id, firstPDF);
  const privatePath = `/api/studio/opportunities/${entry.id}/resume?file=${first.id}`;
  await status(await reader.call(privatePath), 401, "Staff PDF requires sign in");
  await status(await outsider.call(privatePath), 403, "Staff PDF requires module grant");
  await status(await staff.call(privatePath), 200, "Staff can inspect uploaded draft PDF");
  await status(await reader.call(filePath), 401, "Uploading alone does not expose PDF");
  const other = await create(`${prefix}-other`);
  await status(await staff.call("/api/studio/entries", "POST", { id: other.id, kind: "opportunity", version: other.version, data: { ...other.draft, opportunity: { ...other.draft.opportunity, resumeId: first.id } } }), 422, "Resume cannot be attached to another candidate");
  entry = await save(entry, { ...entry.draft, opportunity: { ...entry.draft.opportunity, resumeId: first.id } });
  const history = await staff.json<{ id: string }[]>(`/api/studio/entries/${entry.id}?revisions=1`, 200, "Revision history available");
  const approvedRevision = history[0].id;
  entry = await action(entry, "publish");
  await status(await anonymous.call(publicPath), 404, "Published profile requires authorised staff");
  await status(await anonymous.call("/opportunities/talent"), 404, "Talent directory requires authorised staff");
  await status(await outsider.call(publicPath), 404, "Other staff modules cannot read published talent");
  await status(await outsider.call(filePath), 403, "Other staff modules cannot download published resumes");
  await status(await anonymous.call(filePath), 401, "Published PDF requires staff sign-in");
  await reader.login("member2");
  const page = await (await status(await reader.call(publicPath), 200, "Authorised staff can read published talent")).text();
  eq(page.includes(`${prefix} public summary`), true, "Public details rendered"); eq(page.includes("I'm Interested"), false, "No interest flow");
  let response = await status(await reader.call(filePath), 200, "Published resume downloads");
  eq(Buffer.from(await response.arrayBuffer()), Buffer.from(firstPDF), "Exact approved PDF served");
  eq(response.headers.get("cache-control"), "private, no-store", "Downloads cannot remain in a shared cache after unpublish");
  const secondPDF = await pdf("Private replacement resume"), second = await upload(entry.id, secondPDF);
  entry = await save(entry, { ...entry.draft, excerpt: `${prefix} PRIVATE REPLACEMENT`, opportunity: { ...entry.draft.opportunity, resumeId: second.id } });
  eq((await (await reader.call(publicPath)).text()).includes("PRIVATE REPLACEMENT"), false, "Private profile changes do not leak");
  eq(Buffer.from(await (await reader.call(filePath)).arrayBuffer()), Buffer.from(firstPDF), "Draft replacement PDF stays private");
  const privateSearch = await (await reader.call(`/opportunities/talent?q=${encodeURIComponent(`${prefix} PRIVATE REPLACEMENT`)}`)).text();
  eq(privateSearch.includes("No profiles match just yet."), true, "Directory search excludes private revisions");
  await status(await staff.call("/api/studio/entries", "POST", { id: entry.id, kind: "opportunity", version: entry.version - 1, data: entry.draft }), 409, "Stale edit rejected");
  entry = await action(entry, "publish");
  eq(Buffer.from(await (await reader.call(filePath)).arrayBuffer()), Buffer.from(secondPDF), "Publishing activates replacement PDF");
  entry = await action(entry, "restore-revision", { revisionId: approvedRevision });
  eq(Buffer.from(await (await reader.call(filePath)).arrayBuffer()), Buffer.from(secondPDF), "Restoring a draft does not change public PDF");
  entry = await action(entry, "publish");
  eq(Buffer.from(await (await reader.call(filePath)).arrayBuffer()), Buffer.from(firstPDF), "Republishing restores original resume");
  entry = await save(entry, { ...entry.draft, slug: `${prefix}-new-url` });
  entry = await action(entry, "publish");
  response = await status(await reader.call(publicPath), 308, "Old profile URL redirects"); eq(response.headers.get("location"), `/opportunities/${prefix}-new-url`, "Redirect reaches current profile");
  for (let i = 0; i < 12; i++) {
    let extra = await create(`${prefix}-page-${i}`); const file = await upload(extra.id, firstPDF);
    extra = await save(extra, { ...extra.draft, opportunity: { ...extra.draft.opportunity, resumeId: file.id } });
    await action(extra, "publish");
  }
  for (const page of ["1", "2", "9999", "-1", "NaN"]) {
    const html = await (await status(await reader.call(`/opportunities/talent?q=${prefix}&city=Salem&category=Engineering&mode=Remote&page=${page}`), 200, `Pagination ${page}`)).text();
    eq(html.includes("No profiles match just yet."), false, "Page clamps to available results");
    eq(html.includes('aria-label="Candidate pages"'), true, "Pagination is available");
  }
  const html = await (await reader.call(`/opportunities/talent?q=${prefix}&city=Salem&mode=Remote`)).text();
  eq(html.includes(`q=${prefix}&amp;city=Salem&amp;mode=Remote&amp;page=2`), true, "Page links retain filters");
  eq((await (await reader.call("/opportunities/talent?q=%25%25%25%25%25")).text()).includes("No profiles match just yet."), true, "Search wildcard is treated literally");
  entry = await action(entry, "archive");
  await status(await reader.call(`/opportunities/${prefix}-new-url`), 404, "Unpublished profile disappears");
  await status(await reader.call(filePath), 404, "Unpublished PDF disappears immediately");
  entry = await action(entry, "schedule", { scheduledAt: new Date(Date.now() + 120000).toISOString() });
  await status(await reader.call(filePath), 404, "Scheduled PDF stays private until publication");
  entry = await action(entry, "cancel-schedule"); entry = await action(entry, "trash");
  await status(await staff.call(privatePath), 404, "Trashed resumes are not downloadable");
  entry = await action(entry, "restore-trash");
  await status(await reader.call(filePath), 404, "Restoring trash does not republish");
  await db.query('UPDATE "user" SET modules=\'{}\' WHERE id=$1', [member.id]);
  await status(await staff.call(privatePath), 403, "Permission revocation takes effect immediately");
  await status(await reader.call("/api/public/opportunities/not-a-uuid/resume"), 403, "Revoked access checked before resume ID");
  await writeFile(".local/opportunities-2026-12-03/http-results.json", JSON.stringify({ checks, passed: true, at: new Date().toISOString() }, null, 2));
  console.log(`PASS: ${checks} Opportunities HTTP, permissions, PDF privacy, publication and pagination checks.`);
} finally {
  await db.query('UPDATE "user" SET modules=$2 WHERE id=$1', [member.id, original.modules]);
  for (const table of ["studio_media_usage", "studio_slugs", "studio_revisions", "studio_opportunity_resumes"]) await db.query(`DELETE FROM ${table} WHERE entry_id=ANY($1::uuid[])`, [ids]);
  await db.query("DELETE FROM studio_entries WHERE id=ANY($1::uuid[])", [ids]);
  await db.query("DELETE FROM studio_limits WHERE key=ANY($1::text[])", [[`save:${member.id}`, `resume-upload:${member.id}`]]);
  await db.query('DELETE FROM "rateLimit"'); await db.end();
}
