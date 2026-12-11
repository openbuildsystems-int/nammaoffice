import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { Pool } from "pg";
import type { Entry } from "../../lib/studio/entries";
import { promotionSelectionSQL } from "../../lib/studio/promotion-selection";

const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(config.databaseURL), base = new URL(config.baseURL);
if (!["127.0.0.1", "localhost"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_") || !["127.0.0.1", "localhost"].includes(base.hostname)) throw new Error("Isolated local verification database and server required.");
const db = new Pool({ connectionString: config.databaseURL });
const ids: string[] = [], prefix = `Poster verification ${randomUUID().slice(0, 8)}`;
let checks = 0;
const snapshotSQL = "SELECT id,published_revision,last_published_at,scheduled_revision,scheduled_at,deleted_at FROM studio_entries WHERE kind='promotion' ORDER BY id";
const before = (await db.query(snapshotSQL)).rows;
const selectedBefore = (await db.query(promotionSelectionSQL)).rows[0]?.id ?? null;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual, expected, label); checks++; }
class Client {
  jar = new Map<string, string>();
  async call(route: string, method = "GET", data?: unknown) {
    const response = await fetch(config.baseURL + route, { method, redirect: "manual", headers: { origin: config.baseURL, cookie: [...this.jar].map(([key, value]) => `${key}=${value}`).join("; "), "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(";")[0], index = pair.indexOf("="); this.jar.set(pair.slice(0, index), pair.slice(index + 1)); }
    return response;
  }
  async expect(route: string, status: number, label: string, method = "GET", data?: unknown) {
    const response = await this.call(route, method, data); eq(response.status, status, label); return response;
  }
  async login(key: string) { await this.expect("/api/auth/sign-in/email", 200, `${key} login`, "POST", config.users[key]); }
}
const editor = new Client(), denied = new Client(), anonymous = new Client();
async function save(data: unknown, entry?: Entry) {
  const id = entry?.id ?? randomUUID(); if (!entry) ids.push(id);
  return (await editor.expect("/api/studio/entries", 200, "Save poster", "POST", { id, kind: "promotion", version: entry?.version ?? 0, data })).json() as Promise<Entry>;
}
async function action(entry: Entry, action: string) {
  return (await editor.expect(`/api/studio/entries/${entry.id}`, 200, `Poster ${action}`, "PATCH", { version: entry.version, action })).json() as Promise<Entry>;
}
async function selected(id: string | null, label: string) { eq((await db.query(promotionSelectionSQL)).rows[0]?.id ?? null, id, label); }

try {
  // Existing accounts and grants are used as-is; this suite never edits users.
  await editor.login("member"); await denied.login("sales");
  const { rows: [media] } = await db.query("SELECT id FROM studio_media WHERE status='ready' ORDER BY created_at LIMIT 1");
  assert(media, "Run the normal isolated verification fixtures first to supply ready artwork.");
  let legacy = await save({ title: `${prefix} legacy`, coverMediaId: media.id, coverAlt: "Legacy artwork", priority: 1000, endsAt: new Date(Date.now() + 86400000).toISOString() });
  legacy = await action(legacy, "publish");
  const legacyFallback = (await db.query(promotionSelectionSQL)).rows[0]?.id ?? null;

  let first = await save({ promotionMode: "poster", coverMediaId: media.id });
  eq(first.draft.title, "NammaOffice poster", "Artwork alone receives an internal title");
  eq(first.draft.coverAlt, "NammaOffice poster", "Artwork alone receives a description");
  eq(first.draft.endsAt, "", "No expiry is required");
  first = await action(first, "publish");
  await selected(first.id, "A simple poster outranks legacy priority 1000");
  eq((await (await anonymous.call("/")).text()).includes("NammaOffice poster"), true, "Minimal poster appears in homepage markup");

  let second = await save({
    promotionMode: "poster", title: `${prefix} latest`, coverMediaId: media.id, coverAlt: "Complete uploaded artwork",
    startsAt: new Date(Date.now() + 3600000).toISOString(), endsAt: new Date(Date.now() + 86400000).toISOString(),
    mobileMediaId: media.id, priority: 999, posterFrame: "portrait", posterFit: "cover", posterPositionX: 0, posterPositionY: 100,
    ctaUrl: "https://example.test/event",
  });
  for (const field of ["startsAt", "endsAt", "mobileMediaId"] as const) eq(second.draft[field], "", `Poster mode removes hidden ${field}`);
  eq(second.draft.priority, 0, "Poster mode removes manual priority");
  eq(second.draft.imageOnly, true, "Poster mode shows artwork without a text panel");
  eq(second.draft.posterFrame, "auto", "Automatic frame preserves proportions");
  eq(second.draft.posterFit, "contain", "Whole artwork remains visible");
  eq([second.draft.posterPositionX, second.draft.posterPositionY], [50, 50], "Artwork is centered");
  eq(second.draft.ctaUrl, "https://example.test/event", "Optional poster link is kept");
  eq(second.draft.ctaLabel, "Complete uploaded artwork", "Link description is derived automatically");
  second = await action(second, "publish");
  await selected(second.id, "Latest published poster wins");
  eq((await (await anonymous.call("/")).text()).includes(`${prefix} latest`), true, "Latest poster appears publicly");

  first = await save({ ...first.draft, title: `${prefix} private update`, coverAlt: `${prefix} private artwork` }, first);
  await selected(second.id, "Draft replacement does not change public selection");
  eq((await (await anonymous.call("/")).text()).includes(`${prefix} private update`), false, "Draft metadata stays private");
  first = await action(first, "publish");
  await selected(first.id, "Republishing an older poster makes it current");
  eq((await (await anonymous.call("/")).text()).includes(`${prefix} private update`), true, "Publishing exposes the updated artwork metadata");
  await denied.expect("/api/studio/entries?kind=promotion", 403, "Unassigned staff cannot list posters");
  await denied.expect(`/api/studio/entries/${first.id}`, 403, "Unassigned staff cannot inspect poster drafts");
  await denied.expect(`/api/studio/entries/${first.id}`, 403, "Unassigned staff cannot publish posters", "PATCH", { action: "publish", version: first.version });
  await denied.expect("/api/studio/entries", 403, "Poster mode does not bypass module access", "POST", { id: randomUUID(), kind: "promotion", version: 0, data: { promotionMode: "poster", coverMediaId: media.id } });
  await anonymous.expect(`/api/studio/entries/${first.id}`, 401, "Anonymous draft access remains blocked");
  await action(first, "archive"); await selected(second.id, "Removing current poster restores the previous simple poster");
  await action(second, "archive"); await selected(legacyFallback, "Removing simple posters restores previous eligible selection");
  await action(legacy, "archive"); await selected(selectedBefore, "Existing published selection is restored");
} finally {
  for (const table of ["studio_media_usage", "studio_slugs", "studio_revisions"]) await db.query(`DELETE FROM ${table} WHERE entry_id=ANY($1::uuid[])`, [ids]);
  await db.query("DELETE FROM studio_entries WHERE id=ANY($1::uuid[])", [ids]);
  eq((await db.query(snapshotSQL)).rows, before, "All pre-existing publication and schedule pointers are preserved");
  for (const client of [editor, denied]) if (client.jar.size) await client.call("/api/auth/sign-out", "POST", {});
  await db.end();
}
await fs.writeFile(".local/simple-poster-verification.json", JSON.stringify({ passed: true, checks, at: new Date().toISOString() }, null, 2));
console.log(`PASS: ${checks} simple-poster HTTP checks; existing promotions and user grants preserved.`);
