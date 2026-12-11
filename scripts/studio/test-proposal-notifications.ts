/** Exercise durable delivery in a temporary schema, without a live worker or real email. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { Pool } from "pg";
import http from "node:http";

type User = { id: string; email: string };
const config: { databaseURL: string; baseURL: string; users: Record<string, User> } = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(config.databaseURL);
if (!["127.0.0.1", "localhost"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_") || !Object.values(config.users).every(user => user.email.endsWith("@studio-test.local"))) throw new Error("Isolated local database and fictional users required.");
const schema = `proposal_mail_test_${randomUUID().replaceAll("-", "")}`;
const control = new Pool({ connectionString: config.databaseURL });
const directory = await fs.mkdtemp(path.join(os.tmpdir(), "namma-notification-test-"));
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual, expected, label); checks++; }
let testPool: Pool | undefined;
try {
  await control.query(`CREATE SCHEMA "${schema}"`);
  for (const table of ["user", "studio_module_settings", "studio_module_heads", "studio_proposals", "studio_proposal_versions", "studio_proposal_notifications"]) await control.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  await control.query(`INSERT INTO "${schema}"."user" SELECT * FROM public."user" WHERE id=ANY($1::text[])`, [Object.values(config.users).map(user => user.id)]);
  await control.query(`INSERT INTO "${schema}".studio_module_settings SELECT * FROM public.studio_module_settings`);
  database.searchParams.set("options", `-c search_path=${schema},public`);
  process.env.DATABASE_URL = database.href;
  process.env.BETTER_AUTH_URL = config.baseURL;
  process.env.CMS_MAIL_MODE = "local";
  process.env.CMS_DATA_DIR = directory;
  delete process.env.CMS_ALLOWED_EMAILS; delete process.env.CMS_GOOGLE_WORKSPACE_DOMAIN;
  const { pool, transaction } = await import("../../lib/studio/db"); testPool = pool;
  const { enqueueProposalNotification, processProposalNotifications, renderProposalMail, retryProposalNotifications } = await import("../../lib/studio/proposal-notifications");
  const { sendMailMessage } = await import("../../lib/studio/mail");
  const { mailDeliveryPolicy } = await import("../../lib/studio/mail-policy");
  const env: NodeJS.ProcessEnv = { NODE_ENV: "test", CMS_MAIL_MODE: "local", CMS_DATA_DIR: directory };
  eq((await pool.query("SELECT current_schema() AS name")).rows[0].name, schema, "Processor uses only its private test schema");
  await pool.query('UPDATE "user" SET modules=ARRAY[\'proposals\'],disabled=false,"activatedAt"=now() WHERE id=ANY($1::text[])', [[config.users.sales.id, config.users.member2.id]]);
  async function resetHeads() {
    await pool.query("DELETE FROM studio_module_heads WHERE module='proposals'");
    await pool.query("INSERT INTO studio_module_heads(module,user_id) VALUES('proposals',$1),('proposals',$2)", [config.users.manager.id, config.users.member2.id]);
    await pool.query("UPDATE studio_module_settings SET additional_emails=ARRAY['copy@studio-test.local'] WHERE module='proposals'");
  }
  await resetHeads();
  async function fixture(event: "submitted" | "approved" | "rejected" = "submitted", authors = { creator: config.users.sales.id, generator: config.users.sales.id }) {
    const id = randomUUID(), versionId = randomUUID(), state = event === "submitted" ? "pending_approval" : event;
    await pool.query("INSERT INTO studio_proposals(id,ref_no,client_name,location_id,status,current_version,created_by) VALUES($1,$2,'Fictional mail fixture',$3,$4,1,$5)", [id, `MAIL-${id}`, randomUUID(), state, authors.creator]);
    await pool.query("INSERT INTO studio_proposal_versions(id,proposal_id,version,status,inputs,snapshot,pdf_sha256,page_count,generated_by) VALUES($1,$2,1,$3,'{}','{}','notification-test',1,$4)", [versionId, id, event === "submitted" ? "pending" : event, authors.generator]);
    return { id, versionId };
  }
  async function single(event: "submitted" | "approved" | "rejected" = "submitted", additional = false) {
    const p = await fixture(event), id = randomUUID(), email = additional ? "copy@studio-test.local" : event === "submitted" ? config.users.member2.email : config.users.sales.email;
    const recipient = additional ? null : event === "submitted" ? config.users.member2.id : config.users.sales.id;
    const key = `${p.versionId}:${event}:${email}`, url = `${config.baseURL}/admin/proposals?proposal=${p.id}`;
    const message = renderProposalMail({ event, ref: `MAIL-${p.id}`, version: 1, client: "Fictional", actor: "Local test", name: "Test", url, reviewer: event === "submitted" && !additional });
    await pool.query("INSERT INTO studio_proposal_notifications(id,event_key,proposal_id,version_id,event,recipient_user_id,email,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8)", [id, key, p.id, p.versionId, event, recipient, email, JSON.stringify({ message, url })]);
    return { ...p, notification: id, key, email, event, message, url };
  }
  async function row(id: string) { return (await pool.query("SELECT * FROM studio_proposal_notifications WHERE id=$1", [id])).rows[0]; }
  async function files() { return (await fs.readdir(path.join(directory, "mail")).catch(() => [] as string[])).filter(file => file.endsWith(".json")); }

  const p = await fixture();
  await transaction(async db => { for (let i = 0; i < 2; i++) await enqueueProposalNotification(db, { event: "submitted", proposalId: p.id, versionId: p.versionId, actorId: config.users.sales.id }); });
  eq((await pool.query("SELECT count(*)::int AS n FROM studio_proposal_notifications WHERE proposal_id=$1", [p.id])).rows[0].n, 3, "Repeated enqueue creates exactly one row per recipient");
  const deliveries = await Promise.all([processProposalNotifications({ limit: 10, env }), processProposalNotifications({ limit: 10, env })]);
  eq(deliveries.reduce((sum, result) => sum + result.processed, 0), 3, "Concurrent processors claim each notification once");
  eq((await pool.query("SELECT count(*)::int AS n FROM studio_proposal_notifications WHERE proposal_id=$1 AND status='sent' AND attempts=1", [p.id])).rows[0].n, 3, "Every submitted row is sent once");
  eq((await files()).length, 3, "Each recipient has one local outbox message");
  eq((await processProposalNotifications({ env })).processed, 0, "A completed queue is not delivered again");

  const rolledBack = await fixture();
  await assert.rejects(transaction(async db => { await enqueueProposalNotification(db, { event: "submitted", proposalId: rolledBack.id, versionId: rolledBack.versionId, actorId: config.users.sales.id }); throw new Error("Deliberate transaction rollback"); }), /Deliberate/);
  eq((await pool.query("SELECT count(*)::int AS n FROM studio_proposal_notifications WHERE proposal_id=$1", [rolledBack.id])).rows[0].n, 0, "Failed generating transaction cannot leak a notification");

  // The same live policy must apply when a review is queued and when the worker
  // claims it. A notification never grants its recipient approval authority.
  for (const [key, role] of [["manager", "admin"], ["admin", "super_admin"]] as const) {
    const reviewer = config.users[key];
    await pool.query("DELETE FROM studio_module_heads WHERE module='proposals'");
    await pool.query("UPDATE studio_module_settings SET additional_emails=ARRAY[$1] WHERE module='proposals'", [reviewer.email]);
    await pool.query('UPDATE "user" SET role=$2,modules=ARRAY[\'proposals\'],disabled=false,"activatedAt"=now() WHERE id=$1', [reviewer.id, role]);
    for (const path of ["creator-and-generator", "creator", "generator"] as const) {
      const authors = { creator: path === "generator" ? config.users.sales.id : reviewer.id, generator: path === "creator" ? config.users.sales.id : reviewer.id };
      const own = await fixture("submitted", authors);
      await transaction(db => enqueueProposalNotification(db, { event: "submitted", proposalId: own.id, versionId: own.versionId, actorId: authors.generator }));
      const queued = (await pool.query("SELECT * FROM studio_proposal_notifications WHERE proposal_id=$1", [own.id])).rows;
      eq(queued.length, 1, `${role} ${path}: unassigned self-reviewer receives one deduplicated request`);
      eq(queued[0].recipient_user_id, reviewer.id, `${role} ${path}: own review is tied to the real account, not a copy address`);
      eq(queued[0].payload.message.text.includes("review the PDF"), true, `${role} ${path}: reviewer invitation includes review instructions`);
      await processProposalNotifications({ limit: 10, env });
      eq((await row(queued[0].id)).status, "sent", `${role} ${path}: eligible unassigned administrator receives review email`);
      eq((await pool.query("SELECT status FROM studio_proposal_versions WHERE id=$1", [own.versionId])).rows[0].status, "pending", `${role} ${path}: email delivery does not auto-approve`);
    }
    for (const reason of ["demoted", "demoted-head", "disabled", "unactivated", "email-changed", "removed", "email-disallowed"] as const) {
      await pool.query("DELETE FROM studio_module_heads WHERE module='proposals'");
      await pool.query("UPDATE studio_module_settings SET additional_emails='{}' WHERE module='proposals'");
      const own = await fixture("submitted", { creator: reviewer.id, generator: reviewer.id });
      await transaction(db => enqueueProposalNotification(db, { event: "submitted", proposalId: own.id, versionId: own.versionId, actorId: reviewer.id }));
      const queued = (await pool.query("SELECT id FROM studio_proposal_notifications WHERE proposal_id=$1", [own.id])).rows[0];
      const original = (await pool.query('SELECT to_jsonb(u) AS value FROM "user" u WHERE id=$1', [reviewer.id])).rows[0].value;
      if (reason === "demoted" || reason === "demoted-head") await pool.query('UPDATE "user" SET role=\'member\' WHERE id=$1', [reviewer.id]);
      if (reason === "demoted-head") await pool.query("INSERT INTO studio_module_heads(module,user_id) VALUES('proposals',$1)", [reviewer.id]);
      if (reason === "disabled") await pool.query('UPDATE "user" SET disabled=true WHERE id=$1', [reviewer.id]);
      if (reason === "unactivated") await pool.query('UPDATE "user" SET "activatedAt"=NULL WHERE id=$1', [reviewer.id]);
      if (reason === "email-changed") await pool.query('UPDATE "user" SET email=\'changed-admin@studio-test.local\' WHERE id=$1', [reviewer.id]);
      if (reason === "removed") await pool.query('DELETE FROM "user" WHERE id=$1', [reviewer.id]);
      if (reason === "email-disallowed") process.env.CMS_ALLOWED_EMAILS = config.users.sales.email;
      const before = (await files()).length;
      await processProposalNotifications({ limit: 10, env });
      eq((await row(queued.id)).status, "cancelled", `${role} ${reason}: stale self-review email is cancelled`);
      eq((await files()).length, before, `${role} ${reason}: no email is delivered after eligibility loss`);
      delete process.env.CMS_ALLOWED_EMAILS;
      if (reason === "removed") await pool.query('INSERT INTO "user" SELECT * FROM jsonb_populate_record(NULL::"user",$1::jsonb)', [original]);
      else await pool.query('UPDATE "user" SET role=$2,disabled=false,email=$3,"activatedAt"=now() WHERE id=$1', [reviewer.id, role, reviewer.email]);
    }
  }
  await resetHeads();
  await pool.query("INSERT INTO studio_module_heads(module,user_id) VALUES('proposals',$1)", [config.users.sales.id]);
  const memberOwn = await fixture();
  await transaction(db => enqueueProposalNotification(db, { event: "submitted", proposalId: memberOwn.id, versionId: memberOwn.versionId, actorId: config.users.sales.id }));
  const memberRecipients = (await pool.query("SELECT recipient_user_id FROM studio_proposal_notifications WHERE proposal_id=$1", [memberOwn.id])).rows;
  eq(memberRecipients.some(row => row.recipient_user_id === config.users.sales.id), false, "Member head creator is excluded from its own approval requests");
  eq(memberRecipients.some(row => row.recipient_user_id === config.users.manager.id), true, "Independent assigned admin still receives a member's approval request");
  eq(memberRecipients.some(row => row.recipient_user_id === config.users.admin.id), false, "Unrelated unassigned superadmin receives no approval request");
  await processProposalNotifications({ limit: 10, env });
  await resetHeads();

  // A reviewer can lose their account grant while rendering is in progress.
  // Notification copies alone must never allow that proposal to commit.
  await pool.query("DELETE FROM studio_module_heads WHERE module='proposals' AND user_id=$1", [config.users.manager.id]);
  const revokedDuringGeneration = randomUUID(), revokedVersion = randomUUID();
  await assert.rejects(transaction(async db => {
    await db.query("INSERT INTO studio_proposals(id,ref_no,client_name,location_id,status,current_version,created_by) VALUES($1,$2,'Revoked reviewer fixture',$3,'pending_approval',1,$4)", [revokedDuringGeneration, `MAIL-${revokedDuringGeneration}`, randomUUID(), config.users.sales.id]);
    await db.query("INSERT INTO studio_proposal_versions(id,proposal_id,version,status,inputs,snapshot,pdf_sha256,page_count,generated_by) VALUES($1,$2,1,'pending','{}','{}','notification-test',1,$3)", [revokedVersion, revokedDuringGeneration, config.users.sales.id]);
    await pool.query('UPDATE "user" SET modules=\'{}\'::text[] WHERE id=$1', [config.users.member2.id]);
    await enqueueProposalNotification(db, { event: "submitted", proposalId: revokedDuringGeneration, versionId: revokedVersion, actorId: config.users.sales.id });
  }), (error: Error & { status?: number }) => error.status === 409 && /reviewers changed/.test(error.message)); checks++;
  eq((await pool.query("SELECT count(*)::int AS n FROM studio_proposals WHERE id=$1", [revokedDuringGeneration])).rows[0].n, 0, "Post-render reviewer revocation rolls back the proposal");
  eq((await pool.query("SELECT count(*)::int AS n FROM studio_proposal_notifications WHERE proposal_id=$1", [revokedDuringGeneration])).rows[0].n, 0, "Notification copies cannot bypass an absent independent reviewer");
  await pool.query('UPDATE "user" SET modules=ARRAY[\'proposals\'] WHERE id=$1', [config.users.member2.id]); await resetHeads();

  const retry = await single();
  const blocked = path.join(directory, "blocked"); await fs.writeFile(blocked, "not a directory");
  const blockedEnv = { ...env, CMS_DATA_DIR: blocked };
  await processProposalNotifications({ limit: 1, env: blockedEnv });
  let attempted = await row(retry.notification);
  eq(attempted.status, "queued", "Delivery failure remains durably queued");
  eq(attempted.attempts, 1, "Failed delivery records its attempt");
  eq(new Date(attempted.next_attempt_at).getTime() > Date.now(), true, "Transient failure applies retry backoff");
  eq(attempted.last_error, "Email delivery failed. Check the configured mail service.", "Operational error excludes transport internals and personal details");
  await fs.unlink(blocked);
  await pool.query("UPDATE studio_proposal_notifications SET next_attempt_at=now()-interval '1 second' WHERE id=$1", [retry.notification]);
  await processProposalNotifications({ limit: 1, env: blockedEnv }); attempted = await row(retry.notification);
  eq(attempted.status, "sent", "A subsequent valid transport completes the retry"); eq(attempted.attempts, 2, "Retry increments attempts");

  const crashed = await single();
  await sendMailMessage("proposal-submitted", crashed.email, crashed.message, { env, key: crashed.key, url: crashed.url });
  const beforeRecovery = (await files()).length;
  await pool.query("UPDATE studio_proposal_notifications SET status='sending',attempts=1,first_attempt_at=now(),delivery_provider='local',delivery_transport=$3,retry_until=now()+interval '23 hours',lease_until=now()-interval '1 minute',lease_token=$2 WHERE id=$1", [crashed.notification, randomUUID(), mailDeliveryPolicy(env).transport]);
  await processProposalNotifications({ limit: 1, env });
  eq((await row(crashed.notification)).status, "sent", "An expired worker lease is recovered");
  eq((await files()).length, beforeRecovery, "Crash after mail delivery does not duplicate the local message");

  for (const reason of ["disabled", "module-revoked", "head-removed", "email-changed", "unactivated", "archived", "superseded", "already-decided", "copy-removed"] as const) {
    await resetHeads();
    const item = await single("submitted", reason === "copy-removed");
    const beforeCancellation = (await files()).length;
    if (reason === "disabled") await pool.query('UPDATE "user" SET disabled=true WHERE id=$1', [config.users.member2.id]);
    if (reason === "module-revoked") await pool.query('UPDATE "user" SET modules=\'{}\'::text[] WHERE id=$1', [config.users.member2.id]);
    if (reason === "head-removed") await pool.query("DELETE FROM studio_module_heads WHERE module='proposals' AND user_id=$1", [config.users.member2.id]);
    if (reason === "email-changed") await pool.query('UPDATE "user" SET email=\'changed@studio-test.local\' WHERE id=$1', [config.users.member2.id]);
    if (reason === "unactivated") await pool.query('UPDATE "user" SET "activatedAt"=NULL WHERE id=$1', [config.users.member2.id]);
    if (reason === "archived") await pool.query("UPDATE studio_proposals SET status='archived' WHERE id=$1", [item.id]);
    if (reason === "superseded") { await pool.query("UPDATE studio_proposals SET current_version=2 WHERE id=$1", [item.id]); await pool.query("UPDATE studio_proposal_versions SET status='superseded' WHERE id=$1", [item.versionId]); }
    if (reason === "already-decided") await pool.query("UPDATE studio_proposal_versions SET status='approved' WHERE id=$1", [item.versionId]);
    if (reason === "copy-removed") await pool.query("UPDATE studio_module_settings SET additional_emails='{}' WHERE module='proposals'");
    await processProposalNotifications({ limit: 1, env });
    eq((await row(item.notification)).status, "cancelled", `${reason}: queued notification is cancelled`);
    eq((await files()).length, beforeCancellation, `${reason}: no mail is delivered`);
    await pool.query('UPDATE "user" SET modules=ARRAY[\'proposals\'],disabled=false,email=$2,"activatedAt"=now() WHERE id=$1', [config.users.member2.id, config.users.member2.email]);
  }
  await resetHeads();
  for (const event of ["approved", "rejected"] as const) {
    const decision = await single(event); await processProposalNotifications({ limit: 1, env });
    eq((await row(decision.notification)).status, "sent", `${event}: valid decision notification reaches the author`);
  }
  const revokedAuthor = await single("approved");
  await pool.query('UPDATE "user" SET modules=\'{}\'::text[] WHERE id=$1', [config.users.sales.id]);
  await processProposalNotifications({ limit: 1, env });
  eq((await row(revokedAuthor.notification)).status, "cancelled", "Decision email is cancelled if the author's module access is revoked");
  await pool.query('UPDATE "user" SET modules=ARRAY[\'proposals\'] WHERE id=$1', [config.users.sales.id]);
  for (const expired of [false, true]) {
    const exhausted = await single();
    await pool.query("UPDATE studio_proposal_notifications SET attempts=$2,first_attempt_at=now()-$3*interval '1 hour',delivery_provider='local',delivery_transport=$4,retry_until=now()+$5*interval '1 hour' WHERE id=$1", [exhausted.notification, expired ? 1 : 8, expired ? 24 : 0, mailDeliveryPolicy(env).transport, expired ? -1 : 23]);
    const before = (await files()).length; await processProposalNotifications({ limit: 1, env });
    eq((await row(exhausted.notification)).status, "failed", expired ? "Expired provider idempotency window stops automatic retry" : "Attempt ceiling stops automatic retry");
    eq((await files()).length, before, "Exhausted or ambiguous delivery cannot send another email");
    if (expired) {
      await assert.rejects(transaction(db => retryProposalNotifications(db, exhausted.id)), (error: Error & { status?: number }) => error.status === 409 && /too old to retry safely/.test(error.message)); checks++;
      eq((await row(exhausted.notification)).status, "failed", "Operator retry cannot reopen an expired idempotency window");
    } else {
      const firstAttempt = (await row(exhausted.notification)).first_attempt_at;
      await transaction(db => retryProposalNotifications(db, exhausted.id));
      const retried = await row(exhausted.notification);
      eq(retried.status, "queued", "Administrator can retry a recent failed delivery"); eq(retried.attempts, 0, "Manual retry resets the attempt counter");
      eq(retried.first_attempt_at, firstAttempt, "Manual retry preserves the original provider deduplication window");
      await processProposalNotifications({ limit: 1, env });
      eq((await row(exhausted.notification)).status, "sent", "Recent failed delivery completes after manual retry");
    }
  }

  const unbound = await single();
  await pool.query("UPDATE studio_proposal_notifications SET attempts=1,first_attempt_at=now(),status='sending',lease_until=now()-interval '1 minute' WHERE id=$1", [unbound.notification]);
  await processProposalNotifications({ limit: 1, env });
  eq((await row(unbound.notification)).retry_blocked, true, "A historical attempt without a recorded transport is held for review");
  await assert.rejects(transaction(db => retryProposalNotifications(db, unbound.id)), (error: Error & { status?: number }) => error.status === 409); checks++;

  // Exercise the real Resend adapter against a loopback stub. No provider requests.
  const requests: { path: string; key: string | undefined; body: Record<string, unknown> }[] = [];
  let providerStatus = 429;
  let providerBody: Record<string, unknown> = { id: "local-resend-message" };
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", chunk => { raw += chunk; });
    req.on("end", () => {
      requests.push({ path: req.url || "", key: req.headers["idempotency-key"] as string | undefined, body: JSON.parse(raw) });
      res.statusCode = providerStatus; res.setHeader("content-type", "application/json");
      if (providerStatus === 429) res.end(JSON.stringify({ name: "rate_limit_exceeded", message: "Fictional provider details must not reach the staff error", statusCode: 429 }));
      else res.end(JSON.stringify(providerBody));
    });
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const resendEnv: NodeJS.ProcessEnv = { NODE_ENV: "test", CMS_MAIL_MODE: "resend", CMS_MAIL_FROM: "NammaOffice <sender@studio-test.local>", RESEND_API_KEY: "re_fictional_loopback_only_key", RESEND_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  try {
    const delayed = await single();
    const missingConfig = { ...resendEnv, RESEND_API_KEY: "" };
    await processProposalNotifications({ limit: 1, env: missingConfig });
    eq((await row(delayed.notification)).attempts, 0, "Missing Resend credentials do not consume an attempt");
    eq((await row(delayed.notification)).first_attempt_at, null, "Missing configuration does not start the retry window");
    eq(requests.length, 0, "Missing configuration makes no provider request");
    await processProposalNotifications({ limit: 1, env: resendEnv });
    let queued = await row(delayed.notification);
    eq(queued.status, "queued", "Resend rate limiting retains the durable notification");
    eq(queued.delivery_provider, "resend", "First attempt records Resend as the provider");
    eq(new Date(queued.retry_until).getTime() - new Date(queued.first_attempt_at).getTime(), 23 * 60 * 60 * 1000, "Resend deadline leaves margin inside its deduplication window");
    eq(new Date(queued.next_attempt_at).getTime() > Date.now(), true, "Rate limiting applies durable worker backoff");
    eq(requests.length, 2, "Resend retries a transient failure once before returning it to the queue");
    eq(queued.last_error, "Email delivery failed. Check the configured mail service.", "Worker never exposes provider payloads to staff");
    const deadline = queued.retry_until;
    providerStatus = 201;
    await pool.query("UPDATE studio_proposal_notifications SET next_attempt_at=now()-interval '1 second' WHERE id=$1", [delayed.notification]);
    await processProposalNotifications({ limit: 1, env: resendEnv }); queued = await row(delayed.notification);
    eq(queued.status, "sent", "A due Resend retry records provider acceptance");
    eq(queued.provider_id, "local-resend-message", "Resend message ID is retained");
    eq(queued.retry_until, deadline, "A retry never extends the first attempt's window");
    assert.match(requests[0].key!, /^proposal-submitted-[0-9a-f]{40}$/); checks++;
    eq(requests.every(request => request.key === requests[0].key), true, "In-request and durable retries use the same Resend idempotency key");
    eq(requests.every(request => request.path === "/emails"), true, "Queue uses the Resend transactional endpoint");
    eq(requests.at(-1)!.body.to, [delayed.email], "Resend receives the intended fictional approver");

    const uncertain = await single(); providerStatus = 201; providerBody = {};
    const beforeUncertain = requests.length;
    eq((await processProposalNotifications({ limit: 1, env: resendEnv })).processed, 0, "Malformed Resend success is not counted as a completed delivery");
    const uncertainRow = await row(uncertain.notification);
    eq(uncertainRow.status, "failed", "Provider acceptance without a message ID remains failed");
    eq(uncertainRow.retry_blocked, true, "An ambiguous provider success requires delivery review");
    eq(uncertainRow.provider_id, null, "An ambiguous provider success cannot invent a message ID");
    eq(uncertainRow.sent_at, null, "An ambiguous provider success is never marked sent");
    eq(uncertainRow.attempts, 1, "Ambiguous success records exactly one queue attempt");
    eq(requests.length, beforeUncertain + 1, "Ambiguous success is not automatically sent a second time");
    await assert.rejects(transaction(db => retryProposalNotifications(db, uncertain.id, resendEnv)), (error: Error & { status?: number }) => error.status === 409); checks++;
    await processProposalNotifications({ limit: 1, env: resendEnv });
    eq(requests.length, beforeUncertain + 1, "Manual retry and later worker runs cannot duplicate an uncertain delivery");
    providerBody = { id: "local-resend-message" };

    for (const reason of ["expired", "provider-change", "key-change", "sender-change", "reply-to-change", "endpoint-change"] as const) {
      const held = await single(); providerStatus = 429;
      await processProposalNotifications({ limit: 1, env: resendEnv });
      if (reason === "expired") await pool.query("UPDATE studio_proposal_notifications SET retry_until=now()-interval '1 second' WHERE id=$1", [held.notification]);
      const nextEnv = reason === "provider-change" ? env
        : reason === "key-change" ? { ...resendEnv, RESEND_API_KEY: "re_different_fictional_account" }
        : reason === "sender-change" ? { ...resendEnv, CMS_MAIL_FROM: "other@studio-test.local" }
        : reason === "reply-to-change" ? { ...resendEnv, CMS_MAIL_REPLY_TO: "reply@studio-test.local" }
        : reason === "endpoint-change" ? { ...resendEnv, RESEND_BASE_URL: resendEnv.RESEND_BASE_URL + "/different-endpoint" }
        : resendEnv;
      const beforeHeld = requests.length;
      await pool.query("UPDATE studio_proposal_notifications SET next_attempt_at=now()-interval '1 second' WHERE id=$1", [held.notification]);
      await processProposalNotifications({ limit: 1, env: nextEnv });
      eq((await row(held.notification)).status, "failed", `${reason}: uncertain send stops`);
      eq((await row(held.notification)).retry_blocked, true, `${reason}: manual resend requires delivery review`);
      eq(requests.length, beforeHeld, `${reason}: no further provider request is made`);
      await assert.rejects(transaction(db => retryProposalNotifications(db, held.id, nextEnv)), (error: Error & { status?: number }) => error.status === 409); checks++;
    }
  } finally { server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); }
  await fs.mkdir(".local/resend-only", { recursive: true });
  await fs.writeFile(".local/resend-only/queue-result.json", JSON.stringify({ passed: true, checks, at: new Date().toISOString(), transport: "local-outbox-and-loopback-resend-stub", isolatedSchema: schema }, null, 2) + "\n");
  console.log(`PASS: ${checks} isolated durable-notification checks; no real emails sent.`);
} finally {
  if (testPool) await testPool.end();
  await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await control.end();
  await fs.rm(directory, { recursive: true, force: true });
}
