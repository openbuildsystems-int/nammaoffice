import "./env";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Entry } from "../../lib/studio/entries";

const fixture = JSON.parse(await readFile(".local/verification.json", "utf8"));
const database = new URL(fixture.databaseURL), origin = new URL(fixture.baseURL);
if (![database.hostname, origin.hostname].every(host => ["127.0.0.1", "localhost"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_") || origin.protocol !== "http:") {
  throw new Error("Use an isolated local verification database and HTTP server.");
}
const db = new Pool({ connectionString: fixture.databaseURL });
const entryId = randomUUID(), jar = new Map<string, string>();
let checks = 0;
function equal(actual: unknown, expected: unknown, message: string) { assert.deepEqual(actual, expected, message); checks++; }
function check(value: unknown, message: string) { assert(value, message); checks++; }
type ErrorBody = { error: string; message?: string; code?: string; fieldErrors?: Record<string, string[]> };
async function call<T = ErrorBody>(path: string, method = "GET", body?: unknown, raw?: { contentType: string; body: string }) {
  const response = await fetch(new URL(path, origin), {
    method, redirect: "manual", signal: AbortSignal.timeout(15000),
    headers: { origin: origin.origin, cookie: [...jar].map(([key, value]) => `${key}=${value}`).join("; "), "content-type": raw?.contentType || "application/json" },
    body: raw?.body ?? (body === undefined ? undefined : JSON.stringify(body)),
  });
  for (const value of response.headers.getSetCookie()) {
    const first = value.split(";")[0], separator = first.indexOf("=");
    if (/max-age=0/i.test(value)) jar.delete(first.slice(0, separator));
    else jar.set(first.slice(0, separator), first.slice(separator + 1));
  }
  return { status: response.status, body: await response.json() as T };
}
async function state() {
  const entry = (await db.query("SELECT * FROM studio_entries WHERE id=$1", [entryId])).rows;
  const revisions = (await db.query("SELECT * FROM studio_revisions WHERE entry_id=$1 ORDER BY id", [entryId])).rows;
  const usage = (await db.query("SELECT * FROM studio_media_usage WHERE entry_id=$1 ORDER BY media_id,scope", [entryId])).rows;
  const slugs = (await db.query("SELECT * FROM studio_slugs WHERE entry_id=$1 ORDER BY kind,slug", [entryId])).rows;
  const audit = (await db.query("SELECT * FROM studio_audit WHERE entity_id=$1 ORDER BY id", [entryId])).rows;
  return JSON.stringify({ entry, revisions, usage, slugs, audit });
}

try {
  equal((await db.query("SELECT current_database() AS name")).rows[0].name, decodeURIComponent(database.pathname.slice(1)), "Database identity matches the isolated fixture");
  equal((await call("/api/auth/sign-in/email", "POST", fixture.users.admin)).status, 200, "Fixture administrator signs in");
  const initial = await call<Entry>("/api/studio/entries", "POST", {
    id: entryId, kind: "blog", version: 0,
    data: { title: "Isolated validation regression", slug: `validation-${entryId}`, excerpt: "Fictional test article that is removed after this check.", body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Valid article content remains available after a refused restore." }] }] } },
  });
  equal(initial.status, 200, "A valid article draft can be saved");
  const validRevision = (await db.query("SELECT id FROM studio_revisions WHERE entry_id=$1 ORDER BY created_at,id LIMIT 1", [entryId])).rows[0].id;
  const published = await call<Entry>(`/api/studio/entries/${entryId}`, "PATCH", { action: "publish", version: initial.body.version });
  equal(published.status, 200, "The fixture article publishes before malformed history is introduced");

  const badBodies = [
    { type: "doc", content: [{ type: "text", text: "Legacy text", marks: {} }] },
    { type: "doc", content: [{ type: "text", text: "Legacy text", marks: [null] }] },
    { type: "doc", content: [{ type: "iframe" }] },
    { type: "doc", content: false },
  ];
  for (const [index, body] of badBodies.entries()) {
    const revisionId = randomUUID();
    await db.query("INSERT INTO studio_revisions(id,entry_id,data,actor_id,reason) VALUES($1,$2,$3,$4,'Isolated malformed history fixture')", [revisionId, entryId, JSON.stringify({ ...published.body.draft, body }), fixture.users.admin.id]);
    const before = await state();
    const restored = await call(`/api/studio/entries/${entryId}`, "PATCH", { action: "restore-revision", version: published.body.version, revisionId });
    equal(restored.status, 422, `Malformed legacy revision ${index + 1} returns a validation response`);
    check(Boolean(restored.body.fieldErrors?.body?.length), `Malformed legacy revision ${index + 1} identifies article content`);
    check(!/TypeError|\.map|must match pattern|Invalid input|\^\[/.test(restored.body.error), `Malformed legacy revision ${index + 1} has readable guidance`);
    equal(await state(), before, `Refused restore ${index + 1} leaves all entry/history/publication records unchanged`);
  }

  const beforeInvalidSave = await state();
  const invalidSave = await call("/api/studio/entries", "POST", { id: entryId, kind: "blog", version: published.body.version, data: { ...published.body.draft, body: badBodies[0] } });
  equal(invalidSave.status, 422, "Malformed new article content returns 422 too");
  check(Boolean(invalidSave.body.fieldErrors?.body), "New-content validation identifies the same article field");
  equal(await state(), beforeInvalidSave, "An invalid save does not create a revision or change published content");

  const restored = await call<Entry>(`/api/studio/entries/${entryId}`, "PATCH", { action: "restore-revision", version: published.body.version, revisionId: validRevision });
  equal(restored.status, 200, "A valid historical revision can still be restored");
  equal(restored.body.draft, initial.body.draft, "The valid restored draft retains its original content");
  equal(restored.body.published_revision, published.body.published_revision, "Restoring a valid draft leaves the public revision intact");
  equal(restored.body.version, published.body.version + 1, "Only the successful restore increments the entry version");

  const malformedUpload = await call("/api/studio/media", "POST", undefined, { contentType: "multipart/form-data; boundary=missing", body: "invalid multipart fixture" });
  equal(malformedUpload.status, 400, "Malformed multipart reaches the API as a client error, not a 500");
  check(/Choose the image again/.test(malformedUpload.body.error), "Malformed upload explains how to recover");
  const invalidPage = await call("/api/studio/entries?kind=blog&page=not-a-number");
  equal(invalidPage.status, 422, "Invalid CMS pagination remains validation failure");
  check(Boolean(invalidPage.body.fieldErrors?.page), "Pagination failure identifies the page field");

  const oversizedAuth = await call("/api/auth/change-password", "POST", { currentPassword: "x".repeat(33000), newPassword: "unused-password" });
  equal(oversizedAuth.status, 413, "Oversized authentication input preserves the request-size status");
  check(/too large.*Reload/.test(oversizedAuth.body.message || ""), "Authentication size errors reach the Better Auth message field");
  equal(oversizedAuth.body.error, oversizedAuth.body.message, "Authentication size errors retain the compatibility error string");
  const malformedReset = await call("/api/auth/reset-password", "POST", undefined, { contentType: "application/json", body: "{" });
  equal(malformedReset.status, 400, "Malformed password reset JSON is a readable client error");
  check(/could not be read.*Reload/.test(malformedReset.body.message || ""), "Malformed reset requests explain how to recover");
  equal(malformedReset.body.error, malformedReset.body.message, "Malformed reset responses support both error consumers");
  const rejectedLogin = await call("/api/auth/sign-in/email", "POST", { email: `validation-${randomUUID()}@studio-test.local`, password: "incorrect-test-password" });
  equal(rejectedLogin.status, 401, "Normal invalid credentials retain Better Auth's 401 status");
  check(typeof rejectedLogin.body.message === "string" && /invalid email or password/i.test(rejectedLogin.body.message), "Normal credential failures retain the generic Better Auth message");
  console.log(`PASS: ${checks} validation HTTP checks; malformed legacy revisions refused without content/history changes.`);
} finally {
  const cleanup = await db.connect();
  try {
    await cleanup.query("BEGIN");
    await cleanup.query("DELETE FROM studio_media_usage WHERE entry_id=$1", [entryId]);
    await cleanup.query("DELETE FROM studio_slugs WHERE entry_id=$1", [entryId]);
    await cleanup.query("DELETE FROM studio_revisions WHERE entry_id=$1", [entryId]);
    await cleanup.query("DELETE FROM studio_audit WHERE entity_id=$1", [entryId]);
    await cleanup.query("DELETE FROM studio_entries WHERE id=$1", [entryId]);
    await cleanup.query("COMMIT");
  } catch (error) { await cleanup.query("ROLLBACK"); throw error; }
  finally {
    cleanup.release();
    if (jar.size) await call("/api/auth/sign-out", "POST", {}).catch(() => {});
    await db.end();
  }
}
