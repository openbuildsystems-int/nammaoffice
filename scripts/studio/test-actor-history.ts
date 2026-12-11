import "./env";
import assert from "node:assert/strict";
import { randomBytes, randomUUID, createHash } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";

// Own database: the normal local verification fixtures and live data are never
// changed. Seed proposal history before migration 017, then test its preservation.
const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const source = new URL(config.databaseURL);
if (!["127.0.0.1", "localhost"].includes(source.hostname) || !source.pathname.startsWith("/nammaoffice_verify_")) throw new Error("An isolated local verification database is required.");
const name = `nammaoffice_verify_actors_${Date.now()}`;
const maintenance = new URL(source); maintenance.pathname = "/postgres";
const control = new Pool({ connectionString: maintenance.href });
await control.query(`CREATE DATABASE ${name}`);
source.pathname = `/${name}`;
const dataDir = await fs.mkdtemp(path.join(os.tmpdir(), "namma-actor-history-"));
Object.assign(process.env, { DATABASE_URL: source.href, CMS_DATA_DIR: dataDir, CMS_MAIL_MODE: "local", BETTER_AUTH_URL: "http://127.0.0.1:3099", BETTER_AUTH_SECRET: randomBytes(32).toString("hex") });
for (const key of ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET", "CMS_GOOGLE_WORKSPACE_DOMAIN", "CMS_ALLOWED_EMAILS"]) delete process.env[key];
const { auth } = await import("../../lib/studio/auth");
const { pool, query, transaction } = await import("../../lib/studio/db");
const { getMigrations } = await import("better-auth/db/migration");
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual, expected, label); checks++; }
const migration = "017-content-actors.sql";

async function proposalState() {
  const tables = ["studio_proposals", "studio_proposal_versions", "studio_proposal_events", "studio_proposal_comments", "studio_entries", "studio_media", "studio_revisions", "studio_media_usage", "studio_audit"];
  const state: Record<string, unknown> = {};
  for (const table of tables) state[table] = await query(`SELECT to_jsonb(t) AS row FROM ${table} t ORDER BY to_jsonb(t)::text`);
  state.files = await query("SELECT version_id,kind,encode(content,'hex') AS bytes FROM studio_proposal_files ORDER BY version_id,kind");
  return state;
}

try {
  await (await getMigrations(auth.options)).runMigrations();
  await transaction(async db => {
    await db.query("CREATE TABLE studio_migrations(name text PRIMARY KEY,applied_at timestamptz NOT NULL DEFAULT now())");
    const files = (await fs.readdir("db")).filter(file => /^\d{3}-[\w-]+\.sql$/.test(file) && file < migration).sort();
    for (const file of files) {
      await db.query(await fs.readFile(path.join("db", file), "utf8"));
      await db.query("INSERT INTO studio_migrations(name) VALUES($1)", [file]);
    }
  });
  const creatorPassword = randomBytes(24).toString("base64url"), reviewerPassword = randomBytes(24).toString("base64url");
  const creator = (await auth.api.signUpEmail({ body: { name: "Historical creator", email: "creator@studio-test.local", password: creatorPassword } })).user;
  const reviewer = (await auth.api.signUpEmail({ body: { name: "Historical reviewer", email: "reviewer@studio-test.local", password: reviewerPassword } })).user;
  const signIn = await auth.api.signInEmail({ body: { email: creator.email, password: creatorPassword }, asResponse: true });
  eq(signIn.status, 200, "The account signs in before its removal");
  const headers = new Headers({ cookie: signIn.headers.getSetCookie().map(cookie => cookie.split(";")[0]).join("; ") });
  eq(Boolean(await auth.api.getSession({ headers })), true, "Existing session is valid before account removal");
  const locationId = randomUUID(), proposalId = randomUUID(), versionId = randomUUID();
  const bytes = Buffer.from("%PDF-1.4\nFictional migration-only byte preservation fixture.\n%%EOF");
  await query("INSERT INTO studio_proposal_locations(id,key,name,config) VALUES($1,'actor-history-fixture','Fictional centre','{}')", [locationId]);
  await query("INSERT INTO studio_proposals(id,ref_no,client_name,location_id,status,current_version,created_by) VALUES($1,'HISTORY-001','Fictional client',$2,'approved',1,$3)", [proposalId, locationId, creator.id]);
  await query("INSERT INTO studio_proposal_versions(id,proposal_id,version,status,inputs,snapshot,pdf_sha256,page_count,generated_by,decided_by,decided_at,decision_note) VALUES($1,$2,1,'approved',$3,$4,$5,1,$6,$7,now(),'Original reviewer approval')", [versionId, proposalId, { client_name: "Fictional client", seat_count: 10 }, { company: { legal_name: "Fictional company" } }, createHash("sha256").update(bytes).digest("hex"), creator.id, reviewer.id]);
  for (const kind of ["preview", "final"]) await query("INSERT INTO studio_proposal_files(version_id,kind,content) VALUES($1,$2,$3)", [versionId, kind, bytes]);
  await query("INSERT INTO studio_proposal_events(proposal_id,version_id,actor_id,actor_email,action,detail) VALUES($1,$2,$3,$4,'approved',$5)", [proposalId, versionId, reviewer.id, reviewer.email, { version: 1, note: "Original reviewer approval" }]);
  await query("INSERT INTO studio_proposal_comments(proposal_id,version_id,author_id,author_name,author_email,body,kind) VALUES($1,$2,$3,$4,$5,'Original discussion remains intact','comment')", [proposalId, versionId, creator.id, creator.name, creator.email]);
  const logoId = randomUUID(), mediaId = randomUUID(), revisionId = randomUUID();
  const logo = { name: "Preserved fixture brand", mediaId, alt: "Original brand artwork" };
  await query("INSERT INTO studio_media(id,owner_id,filename,mime,bytes,sha256,purpose,status,variants) VALUES($1,$2,'original-brand.webp','image/webp',100,$3,'logo','ready',$4)", [mediaId, creator.id, "fixture-media-hash", { display: { width: 100, height: 50, bytes: 100 } }]);
  await query("INSERT INTO studio_entries(id,kind,owner_id,draft,workflow) VALUES($1,'logo',$2,$3,'published')", [logoId, creator.id, logo]);
  await query("INSERT INTO studio_revisions(id,entry_id,data,actor_id,reason) VALUES($1,$2,$3,$4,'publish')", [revisionId, logoId, logo, reviewer.id]);
  await query("UPDATE studio_entries SET published_revision=$2 WHERE id=$1", [logoId, revisionId]);
  await query("INSERT INTO studio_media_usage(entry_id,media_id,scope) VALUES($1,$2,'draft'),($1,$2,'published')", [logoId, mediaId]);
  await query("INSERT INTO studio_audit(actor_id,action,entity_id,detail) VALUES($1,'entry.publish',$2,$3)", [reviewer.id, logoId, { kind: "logo", label: "Original publish attribution" }]);
  const before = await proposalState();
  await (await import("../../lib/studio/migrations")).migrateStudio();
  eq(await proposalState(), before, "Migration preserves proposal/PDF and logo/media/revision/audit records exactly");
  eq(await query("SELECT id,name,email FROM studio_actors ORDER BY email"), [{ id: creator.id, name: creator.name, email: creator.email }, { id: reviewer.id, name: reviewer.name, email: reviewer.email }], "Existing accounts are backfilled with identity labels only");
  eq((await query("SELECT count(*) AS n FROM pg_constraint WHERE contype='f' AND confrelid='studio_actors'::regclass"))[0].n, 9, "All nine proposal/content identity references use the historical registry");
  await (await import("../../lib/studio/migrations")).migrateStudio();
  eq(await proposalState(), before, "Repeating the migration runner is harmless");

  await query('DELETE FROM "user" WHERE id=ANY($1::text[])', [[creator.id, reviewer.id]]);
  eq(await proposalState(), before, "Account deletion preserves proposal/PDF and logo/media/revision/audit attribution exactly");
  eq((await query('SELECT count(*) AS n FROM "user"'))[0].n, 0, "Deleted historical identities are not authentication users");
  eq((await query('SELECT count(*) AS n FROM account'))[0].n, 0, "Credential rows are removed with their accounts");
  eq((await query('SELECT count(*) AS n FROM "session"'))[0].n, 0, "Existing sessions are removed with their accounts");
  eq(await auth.api.getSession({ headers }), null, "A former session cannot authenticate through the identity registry");
  await assert.rejects(() => auth.api.signInEmail({ body: { email: creator.email, password: creatorPassword } })); checks++;
  await assert.rejects(() => auth.api.signInEmail({ body: { email: reviewer.email, password: reviewerPassword } })); checks++;
  eq((await query("SELECT count(*) AS n FROM studio_actors"))[0].n, 2, "Both historical actors remain for attribution");
  await assert.rejects(() => query("DELETE FROM studio_actors WHERE id=$1", [creator.id]), (error: unknown) => (error as { code: string }).code === "23503"); checks++;

  const newcomerPassword = randomBytes(24).toString("base64url");
  const newcomer = (await auth.api.signUpEmail({ body: { name: "Reinvited person", email: creator.email, password: newcomerPassword } })).user;
  eq(newcomer.id !== creator.id, true, "A new invitation for the same email receives a distinct identity");
  eq((await query("SELECT id,name,email FROM studio_actors WHERE id=$1", [newcomer.id]))[0], { id: newcomer.id, name: newcomer.name, email: newcomer.email }, "New invitations automatically populate the actor registry");
  await query('UPDATE "user" SET name=$2,email=$3 WHERE id=$1', [newcomer.id, "Updated current person", "updated@studio-test.local"]);
  eq((await query("SELECT name,email FROM studio_actors WHERE id=$1", [newcomer.id]))[0], { name: "Updated current person", email: "updated@studio-test.local" }, "Current identity edits keep the registry synchronized");
  eq((await query("SELECT name,email FROM studio_actors WHERE id=$1", [creator.id]))[0], { name: creator.name, email: creator.email }, "Reinviting an email cannot rewrite its old historical identity");
  eq((await query("SELECT count(*) AS n FROM studio_proposals WHERE created_by=$1", [newcomer.id]))[0].n, 0, "Reinvitation does not inherit ownership of historical proposals");
  eq(await proposalState(), before, "Invitations and identity updates leave all historic proposal content unchanged");
  await query('UPDATE "user" SET role=\'super_admin\',"activatedAt"=now() WHERE id=$1', [newcomer.id]);
  const currentSignIn = await auth.api.signInEmail({ body: { email: "updated@studio-test.local", password: newcomerPassword }, asResponse: true });
  eq(currentSignIn.status, 200, "A current administrator can authenticate after historical accounts are removed");
  const currentHeaders = new Headers({ cookie: currentSignIn.headers.getSetCookie().map(cookie => cookie.split(";")[0]).join("; ") });
  const { GET: auditGET } = await import("../../app/api/studio/audit/route");
  const auditResponse = await auditGET(new Request("http://127.0.0.1:3099/api/studio/audit", { headers: currentHeaders }));
  eq(auditResponse.status, 200, "Current administrator can read the audit API");
  const auditRows = await auditResponse.json() as { actor: string; entity_id: string }[];
  eq(auditRows.find(row => row.entity_id === logoId)?.actor, reviewer.name, "Audit API displays the original removed account's name");
  const { actorFromHeaders } = await import("../../lib/studio/access");
  const currentActor = await actorFromHeaders(currentHeaders);
  assert.ok(currentActor);
  const revisionRows = await (await import("../../lib/studio/entries")).revisions(currentActor, logoId);
  eq(revisionRows.find(row => row.id === revisionId)?.actor, reviewer.name, "Revision service displays the original removed account's name");
  eq((await auditGET(new Request("http://127.0.0.1:3099/api/studio/audit", { headers }))).status, 401, "Historical registry does not authorize a removed account to read audit history");
  eq(await proposalState(), before, "Reading historical identity labels leaves all content and attribution unchanged");
  await fs.writeFile(".local/actor-history-verification.json", JSON.stringify({ passed: true, checks, databaseIsolated: true, realEmailsSent: 0, at: new Date().toISOString() }, null, 2));
  console.log(`PASS: ${checks} historical proposal identity and deleted-account checks.`);
} finally {
  await pool.end();
  await control.query(`DROP DATABASE ${name} WITH (FORCE)`);
  await control.end();
  await fs.rm(dataDir, { recursive: true, force: true });
}
