/** Real HTTP/security checks. Isolated local fixture and local-only mail required. */
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import type { Bootstrap, ProposalDetail } from "../../components/studio/proposals/types";

type User = { id: string; email: string; password: string };
type Configuration = { databaseURL: string; baseURL: string; dataDir: string; users: Record<string, User> };
type Heads = { module: string; revision: number; head_user_ids: string[]; additional_emails: string[] };
type Comment = { id: string; body: string; version: number; kind: "comment" | "approval" | "rejection"; author_id: string };
type Detail = ProposalDetail & { comments: Comment[]; approvers: { id: string }[]; permissions: ProposalDetail["permissions"] & { can_comment: boolean } };
const config: Configuration = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(config.databaseURL), origin = new URL(config.baseURL);
if (![database.hostname, origin.hostname].every(host => ["127.0.0.1", "localhost"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_") || !Object.values(config.users).every(user => user.email.endsWith("@studio-test.local"))) throw new Error("Isolated local verification database, server and fictional accounts required.");
const db = new Pool({ connectionString: config.databaseURL });
let checks = 0;
const proposals: string[] = [];
const prefix = `Workflow ${randomUUID().slice(0, 8)}`;
const headsAPI = "/api/studio/module-heads/proposals", api = "/api/studio/proposals";
let originalHeads: Heads | undefined;
const snapshots = (await db.query('SELECT id,role,modules,disabled FROM "user" WHERE id=ANY($1::text[])', [[config.users.admin.id, config.users.manager.id, config.users.sales.id, config.users.member.id, config.users.member2.id, config.users.spare.id]])).rows;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual, expected, label); checks++; }
async function status(response: Response, expected: number, label: string) {
  assert.equal(response.status, expected, `${label}: ${response.status}${response.status === expected ? "" : ` ${(await response.text()).slice(0, 250)}`}`); checks++;
  return response;
}
class Client {
  jar = new Map<string, string>();
  async call(route: string, method = "GET", data?: unknown, requestOrigin = config.baseURL) {
    const response = await fetch(config.baseURL + route, { method, redirect: "manual", headers: { origin: requestOrigin, cookie: [...this.jar].map(([key, value]) => `${key}=${value}`).join("; "), "content-type": "application/json" }, body: data === undefined ? undefined : JSON.stringify(data) });
    for (const cookie of response.headers.getSetCookie()) { const pair = cookie.split(";")[0], separator = pair.indexOf("="); this.jar.set(pair.slice(0, separator), pair.slice(separator + 1)); }
    return response;
  }
  async json<T>(route: string, expected: number, label: string, method = "GET", body?: unknown): Promise<T> { return (await status(await this.call(route, method, body), expected, label)).json(); }
  async login(key: string) { await status(await this.call("/api/auth/sign-in/email", "POST", config.users[key]), 200, `${key} login`); }
}
const administrator = new Client(), manager = new Client(), creator = new Client(), head = new Client(), secondHead = new Client(), outsider = new Client(), anonymous = new Client();
async function configure(ids: string[], emails: string[] = []) {
  const current = await administrator.json<Heads>(headsAPI, 200, "Read current head revision");
  return administrator.json<Heads>(headsAPI, 200, "Save assigned proposal heads", "PUT", { revision: current.revision, head_user_ids: ids, additional_emails: emails });
}
async function generated(client: Client, body: unknown, label: string) {
  const result = await client.json<Detail>(api, 201, label, "POST", body); proposals.push(result.id); return result;
}
async function read(client: Client, id: string) { return client.json<Detail>(`${api}/${id}`, 200, "Read proposal workflow"); }
async function countComments(id: string) { return Number((await db.query("SELECT count(*) AS n FROM studio_proposal_comments WHERE proposal_id=$1", [id])).rows[0].n); }
async function revokeSelfApproval(client: Client, user: User, role: string, proposalId: string, version: number, change: "demote" | "disable") {
  const lock = await db.connect(); let pending: Promise<Response> | undefined;
  try {
    await lock.query("BEGIN");
    await lock.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [user.id]);
    pending = client.call(`${api}/${proposalId}/approve`, "POST", { version });
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = (await db.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM \"user\" WHERE id=$1 FOR SHARE%') AS waiting")).rows[0];
      if (result.waiting) { waiting = true; break; }
      await new Promise(resolve => setTimeout(resolve, 20));
    }
    eq(waiting, true, `${role} self-approval waits for concurrent ${change}`);
    if (change === "demote") await lock.query('UPDATE "user" SET role=\'member\',modules=ARRAY[\'proposals\'] WHERE id=$1', [user.id]);
    else await lock.query('UPDATE "user" SET disabled=true WHERE id=$1', [user.id]);
    await lock.query("COMMIT");
    await status(await pending, 403, `${role} self-approval rechecks concurrent ${change}`);
    if (change === "demote") eq((await read(client, proposalId)).permissions.can_decide, false, "A demoted member head cannot approve their own proposal");
    else await status(await client.call(`${api}/${proposalId}/approve`, "POST", { version }), 401, "A disabled author cannot use the existing session to approve");
    eq((await db.query("SELECT status FROM studio_proposals WHERE id=$1", [proposalId])).rows[0].status, "pending_approval", "Revoking an administrator leaves the proposal pending");
  } finally {
    await lock.query("ROLLBACK"); lock.release();
    if (pending) await pending;
    await db.query('UPDATE "user" SET role=$2,disabled=false WHERE id=$1', [user.id, role]);
  }
}

try {
  await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits");
  await administrator.login("admin");
  const server = await administrator.json<{ localMail: boolean }>("/api/studio/status", 200, "Verify local mail transport");
  eq(server.localMail, true, "No real email transport may be used in this suite");
  originalHeads = await administrator.json<Heads>(headsAPI, 200, "Snapshot configured heads");
  await db.query('UPDATE "user" SET modules=ARRAY[\'proposals\'],disabled=false WHERE id=ANY($1::text[])', [[config.users.member.id, config.users.member2.id, config.users.spare.id]]);
  await Promise.all([manager.login("manager"), creator.login("sales"), head.login("member2"), secondHead.login("spare"), outsider.login("member")]);
  const configuration = await configure([config.users.member2.id, config.users.spare.id], [config.users.member.email, "notification-only@studio-test.local"]);
  await status(await head.call(headsAPI, "PUT", { revision: configuration.revision, head_user_ids: [config.users.member2.id], additional_emails: [] }), 403, "Staff head cannot change approval policy");
  await status(await administrator.call(headsAPI, "PUT", { revision: configuration.revision - 1, head_user_ids: [config.users.member2.id], additional_emails: [] }), 409, "Stale policy update rejected");
  await status(await administrator.call(headsAPI, "PUT", { revision: configuration.revision, head_user_ids: [randomUUID()], additional_emails: [] }), 422, "Nonexistent head rejected");
  await status(await administrator.call(headsAPI, "PUT", { revision: configuration.revision, head_user_ids: [config.users.member2.id], additional_emails: ["bad-address"] }), 422, "Invalid notification email rejected");
  await status(await administrator.call(headsAPI, "PUT", { revision: configuration.revision, head_user_ids: [], additional_emails: [] }, "https://evil.example"), 403, "Cross-origin approval policy update rejected");

  const boot = await creator.json<Bootstrap>(`${api}/bootstrap`, 200, "Creator bootstrap");
  const inputs = { client_name: prefix, client_descriptor: "Fictional workflow verification", seat_count: 10, price_per_seat: 9500, configuration_type: "Managed office", workstation_size: "4 ft × 2 ft", operations: null, amenities: null, terms: boot.settings.terms, requirements: [{ requirement: "Workstations", proposed: "10 workstations", seat_equivalent: 10 }], proposal_date: new Date().toISOString().slice(0, 10), validity_days: 30 };
  const body = { location_id: boot.locations[0].id, inputs };
  const proposal = await generated(creator, body, "Generation creates a proposal for assigned review");
  eq(proposal.status, "pending_approval", "Generation requires approval");
  eq(proposal.permissions.can_decide, false, "Creator cannot decide");
  eq(proposal.permissions.can_comment, true, "Creator can discuss their proposal");
  const review = await read(head, proposal.id);
  eq(review.permissions.can_decide, true, "Assigned staff head can review another creator");
  eq(review.permissions.can_regenerate, false, "Head is not an editor of someone else's proposal");
  eq(review.permissions.can_archive, false, "Head cannot archive another creator's proposal");
  eq(review.approvers.map(user => user.id).sort(), [config.users.member2.id, config.users.spare.id].sort(), "Only eligible assigned heads are shown");
  eq((await read(manager, proposal.id)).permissions.can_decide, false, "Unassigned admin has oversight without approval authority");
  const headList = await head.json<{ id: string }[]>(api, 200, "Assigned head lists proposals");
  eq(headList.some(item => item.id === proposal.id), true, "Head sees other creators' proposals");
  const ownList = await outsider.json<{ id: string }[]>(api, 200, "Notification-only recipient lists own proposals");
  eq(ownList.some(item => item.id === proposal.id), false, "Notification address grants no proposal visibility");
  for (const route of [`${api}/${proposal.id}`, `${api}/${proposal.id}/versions/1/preview.pdf`]) {
    await status(await outsider.call(route), 404, "Unassigned staff cannot read another creator's data");
    await status(await anonymous.call(route), 401, "Anonymous review links require sign-in");
  }
  const emailLink = await status(await anonymous.call(`/admin/proposals?proposal=${proposal.id}`), 307, "Signed-out review link goes to sign-in");
  const loginURL = new URL(emailLink.headers.get("location")!, config.baseURL);
  eq(loginURL.pathname, "/admin/login", "Email review link uses normal login");
  eq(loginURL.searchParams.get("returnTo"), `/admin/proposals?proposal=${proposal.id}`, "Login retains the exact reviewed proposal");
  await status(await head.call(`${api}/${proposal.id}/versions/1/preview.pdf`), 200, "Assigned head can inspect the draft PDF");
  await status(await head.call(`${api}/${proposal.id}/versions`, "POST", { ...body, expected_version: 1 }), 403, "Head cannot regenerate another creator's proposal");
  await status(await head.call(`${api}/${proposal.id}/archive`, "POST", { version: 1 }), 403, "Head cannot archive another creator's proposal");
  await status(await creator.call(`${api}/${proposal.id}/approve`, "POST", { version: 1 }), 403, "Creator cannot approve");
  await status(await manager.call(`${api}/${proposal.id}/approve`, "POST", { version: 1 }), 403, "Unassigned admin cannot approve");
  await status(await outsider.call(`${api}/${proposal.id}/approve`, "POST", { version: 1 }), 404, "Notification-only user cannot approve");
  await status(await head.call(`${api}/${proposal.id}/notifications/retry`, "POST"), 403, "Head cannot operate administrator delivery controls");

  const notifications = (await db.query("SELECT recipient_user_id,email,event,event_key,status FROM studio_proposal_notifications WHERE version_id=$1", [proposal.versions[0].id])).rows;
  eq(notifications.map(row => row.email).sort(), [config.users.member2.email, config.users.spare.email, config.users.member.email, "notification-only@studio-test.local"].sort(), "Generation automatically queues every configured recipient exactly once");
  eq(new Set(notifications.map(row => row.event_key)).size, notifications.length, "Notification event keys are unique");
  eq(notifications.some(row => row.email === config.users.sales.email), false, "Approval request is not sent to its creator");
  for (const email of [config.users.member.email, "notification-only@studio-test.local"]) eq(notifications.find(row => row.email === email)?.recipient_user_id, null, "Additional email is notification-only");

  const requestId = randomUUID(), text = '<img src=x onerror="alert(1)"> Please confirm & revise the deposit.';
  const comment = { version: 1, body: text, request_id: requestId };
  const discussed = await creator.json<Detail>(`${api}/${proposal.id}/comments`, 200, "Creator posts a plain-text comment", "POST", comment);
  eq(discussed.comments.at(-1)?.body, text, "Comment remains plain text without losing legitimate punctuation");
  const before = await countComments(proposal.id);
  await creator.json<Detail>(`${api}/${proposal.id}/comments`, 200, "Retry identical comment request", "POST", comment);
  eq(await countComments(proposal.id), before, "Idempotent retry does not duplicate comments");
  await status(await creator.call(`${api}/${proposal.id}/comments`, "POST", { ...comment, body: "Different content" }), 409, "Reusing a comment request ID cannot replace its body");
  await status(await creator.call(`${api}/${proposal.id}/comments`, "POST", { ...comment, version: 2 }), 409, "Reusing a comment request ID cannot move it to another version");
  for (const body of [" ", "x".repeat(2001)]) await status(await creator.call(`${api}/${proposal.id}/comments`, "POST", { version: 1, body }), 422, "Comment length validated");
  await status(await creator.call(`${api}/${proposal.id}/comments`, "POST", { body: "Missing version" }), 422, "Comments identify the version being discussed");
  await status(await outsider.call(`${api}/${proposal.id}/comments`, "POST", { version: 1, body: "Forbidden" }), 404, "Notification recipient cannot write comments");
  await status(await anonymous.call(`${api}/${proposal.id}/comments`, "POST", comment), 401, "Anonymous comment denied");
  await status(await head.call(`${api}/${proposal.id}/comments`, "POST", { version: 1, body: "Cross-origin" }, "https://evil.example"), 403, "Comment CSRF rejected");
  await head.json<Detail>(`${api}/${proposal.id}/comments`, 200, "Assigned head discusses pricing", "POST", { version: 1, body: "Please clarify the deposit before approval.", request_id: randomUUID() });
  await status(await head.call(`${api}/${proposal.id}/reject`, "POST", { version: 1, note: " " }), 422, "Rejection requires an explanation");
  const rejected = await secondHead.json<Detail>(`${api}/${proposal.id}/reject`, 200, "Assigned head requests changes", "POST", { version: 1, note: "Reduce the deposit to three months." });
  eq(rejected.status, "rejected", "Rejection is recorded");
  eq(rejected.comments.filter(row => row.kind === "rejection" && row.body === "Reduce the deposit to three months.").length, 1, "Rejection explanation is atomically part of discussion");

  const next = await creator.json<Detail>(`${api}/${proposal.id}/versions`, 201, "Creator regenerates for fresh approval", "POST", { ...body, expected_version: 1 });
  eq(next.current_version, 2, "Regeneration creates version 2");
  eq(next.permissions.can_download, false, "Regeneration requires a new approval");
  await status(await head.call(`${api}/${proposal.id}/comments`, "POST", { version: 1, body: "Stale discussion" }), 409, "Stale comments cannot attach to a replacement version");
  await status(await head.call(`${api}/${proposal.id}/approve`, "POST", { version: 1 }), 409, "Stale approval denied");
  const raced = await Promise.all([head.call(`${api}/${proposal.id}/approve`, "POST", { version: 2, note: "Pricing checked." }), secondHead.call(`${api}/${proposal.id}/reject`, "POST", { version: 2, note: "Concurrent requested changes." })]);
  eq(raced.map(response => response.status).sort(), [200, 409], "Exactly one assigned head decides a version");
  const decided = await read(creator, proposal.id);
  eq(decided.comments.filter(row => row.version === 2 && ["approval", "rejection"].includes(row.kind)).length, 1, "Concurrent decisions create exactly one discussion result");
  await status(await head.call(`${api}/${proposal.id}/approve`, "POST", { version: 2 }), 409, "Repeated decision cannot run again");

  await configure([config.users.manager.id, config.users.member2.id]);
  const authored = await manager.json<Detail>(`${api}/${proposal.id}/versions`, 201, "Administrator regenerates with oversight permission", "POST", { ...body, expected_version: 2 });
  eq(authored.current_version, 3, "Administrator-authored replacement version exists");
  eq(authored.permissions.can_decide, true, "Administrator can approve the current version they generated for an employee");
  eq(authored.status, "pending_approval", "Administrator generation still requires an explicit approval");
  await status(await manager.call(`${api}/${proposal.id}/approve`, "POST", { version: 2 }), 409, "An administrator author cannot approve a stale version");
  await configure([config.users.sales.id, config.users.member2.id]);
  await status(await creator.call(`${api}/${proposal.id}/approve`, "POST", { version: 3 }), 403, "Original creator self-approval remains forbidden after someone else regenerates");
  await status(await creator.call(`${api}/${proposal.id}/reject`, "POST", { version: 3, note: "Attempted self-review." }), 403, "A member head cannot self-reject to bypass the independent decision policy");

  await configure([config.users.sales.id]);
  const counts = (await db.query("SELECT (SELECT count(*) FROM studio_proposals)::int AS proposals,(SELECT count(*) FROM studio_proposal_notifications)::int AS notifications")).rows[0];
  await status(await creator.call(api, "POST", { ...body, inputs: { ...inputs, client_name: `${prefix} blocked` } }), 409, "No independent head blocks generation before rendering");
  eq((await db.query("SELECT (SELECT count(*) FROM studio_proposals)::int AS proposals,(SELECT count(*) FROM studio_proposal_notifications)::int AS notifications")).rows[0], counts, "Blocked generation leaves no proposal or notification orphan");
  await configure([config.users.member2.id, config.users.spare.id]);

  // Revoke a head while approval waits on the user row. The in-flight operation
  // must use the new module grants, not the actor captured before its transaction.
  const lock = await db.connect(); let pending: Promise<Response> | undefined;
  try {
    await lock.query("BEGIN"); await lock.query('SELECT id FROM "user" WHERE id=$1 FOR UPDATE', [config.users.member2.id]);
    pending = head.call(`${api}/${proposal.id}/approve`, "POST", { version: 3 });
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const row = (await db.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM \"user\" WHERE id=$1 FOR SHARE%') AS waiting")).rows[0];
      if (row.waiting) { waiting = true; break; } await new Promise(resolve => setTimeout(resolve, 20));
    }
    eq(waiting, true, "Approval waits for concurrent access change");
    await lock.query('UPDATE "user" SET modules=\'{}\'::text[] WHERE id=$1', [config.users.member2.id]); await lock.query("COMMIT");
    await status(await pending, 403, "Approval rechecks revoked grant inside transaction");
    eq((await read(creator, proposal.id)).status, "pending_approval", "Revoked in-flight approver cannot change state");
  } finally { await lock.query("ROLLBACK"); lock.release(); if (pending) await pending; }
  await db.query('UPDATE "user" SET modules=ARRAY[\'proposals\'] WHERE id=$1', [config.users.member2.id]);
  const policyLock = await db.connect(); let pendingPolicy: Promise<Response> | undefined;
  try {
    await policyLock.query("BEGIN"); await policyLock.query("SELECT module FROM studio_module_settings WHERE module='proposals' FOR UPDATE");
    pendingPolicy = head.call(`${api}/${proposal.id}/approve`, "POST", { version: 3 });
    let waiting = false;
    for (let attempt = 0; attempt < 100; attempt++) {
      const result = (await db.query("SELECT EXISTS(SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event_type='Lock' AND query LIKE '%FROM studio_module_settings WHERE module=$1 FOR SHARE%') AS waiting")).rows[0];
      if (result.waiting) { waiting = true; break; } await new Promise(resolve => setTimeout(resolve, 20));
    }
    eq(waiting, true, "Approval waits for concurrent head-policy change");
    await policyLock.query("DELETE FROM studio_module_heads WHERE module='proposals' AND user_id=$1", [config.users.member2.id]);
    await policyLock.query("UPDATE studio_module_settings SET revision=revision+1 WHERE module='proposals'"); await policyLock.query("COMMIT");
    await status(await pendingPolicy, 404, "Removed head loses another creator's proposal inside the in-flight request");
    eq((await read(creator, proposal.id)).status, "pending_approval", "Revoked assignment cannot decide the proposal");
  } finally { await policyLock.query("ROLLBACK"); policyLock.release(); if (pendingPolicy) await pendingPolicy; }
  await configure([config.users.member2.id, config.users.spare.id]);
  eq((await read(manager, proposal.id)).permissions.can_decide, true, "Removing the administrator generator's head assignment does not remove self-review permission");
  await manager.json<Detail>(`${api}/${proposal.id}/approve`, 200, "Unassigned administrator approves the employee proposal they regenerated", "POST", { version: 3, note: "Final review complete." });
  const finalPDF = await status(await creator.call(`${api}/${proposal.id}/versions/3/download.pdf`), 200, "Creator downloads reviewed version");
  eq(Buffer.from(await finalPDF.arrayBuffer()).subarray(0, 5).toString(), "%PDF-", "Approved output is a real PDF");
  await creator.json<Detail>(`${api}/${proposal.id}/archive`, 200, "Creator archives completed proposal", "POST", { version: 3 });
  await status(await creator.call(`${api}/${proposal.id}/comments`, "POST", { version: 3, body: "Archived comment" }), 409, "Archived discussion is immutable");
  const archivedCount = await countComments(proposal.id);
  await creator.json<Detail>(`${api}/${proposal.id}/comments`, 200, "An already committed comment can be retried after archive", "POST", comment);
  eq(await countComments(proposal.id), archivedCount, "Archived idempotent retry adds no comment");

  // Exercise the launch-day business path with a global administrator assigned
  // as the head, including both outcomes and a fresh review after approval.
  await configure([config.users.manager.id], [config.users.manager.email, "finance-copy@studio-test.local"]);
  const employeeProposal = await generated(creator, { ...body, inputs: { ...inputs, client_name: `${prefix} employee to admin` } }, "Employee submits a proposal for its assigned administrator");
  const employeeId = employeeProposal.id;
  const submittedMail = (await db.query("SELECT email,recipient_user_id,payload FROM studio_proposal_notifications WHERE proposal_id=$1 AND event='submitted'", [employeeId])).rows;
  eq(submittedMail.map(row => row.email).sort(), [config.users.manager.email, "finance-copy@studio-test.local"].sort(), "An administrator listed as both head and notification copy receives one review request");
  eq(submittedMail.find(row => row.email === config.users.manager.email)?.recipient_user_id, config.users.manager.id, "Deduplicating a copy preserves the administrator's reviewer account");
  eq(submittedMail.every(row => new URL(row.payload.url).searchParams.get("proposal") === employeeId), true, "Every email opens the exact submitted proposal");
  eq((await read(manager, employeeId)).permissions.can_decide, true, "Assigned administrator can review the employee's submission");
  for (const suffix of ["view.pdf", "download.pdf"]) await status(await creator.call(`${api}/${employeeId}/versions/1/${suffix}`), 409, "Employee cannot retrieve a clean PDF while approval is pending");
  const adminRejection = await manager.json<Detail>(`${api}/${employeeId}/reject`, 200, "Administrator rejects the employee submission with feedback", "POST", { version: 1, note: "Change the deposit to three months and resubmit." });
  eq(adminRejection.comments.filter(row => row.kind === "rejection").map(row => row.body), ["Change the deposit to three months and resubmit."], "Administrator's rejection is retained in discussion");
  const rejectionMail = (await db.query("SELECT email,payload FROM studio_proposal_notifications WHERE proposal_id=$1 AND event='rejected'", [employeeId])).rows;
  eq(rejectionMail.map(row => row.email), [config.users.sales.email], "Rejection notification goes to the employee");
  eq(rejectionMail[0].payload.message.text.includes("Change the deposit to three months and resubmit."), true, "Rejection email includes the required correction");
  await status(await creator.call(`${api}/${employeeId}/versions/1/download.pdf`), 409, "Rejected documents remain unavailable as clean PDFs");
  const correctedBody = { ...body, inputs: { ...inputs, client_name: employeeProposal.client_name, terms: { ...inputs.terms, security_deposit: "03 Months" } } };
  const corrected = await creator.json<Detail>(`${api}/${employeeId}/versions`, 201, "Employee corrects the rejected terms and resubmits", "POST", { ...correctedBody, expected_version: 1 });
  eq(corrected.versions[0].inputs.terms.security_deposit, "03 Months", "Corrected terms are stored in the reviewed version");
  eq(corrected.comments.some(row => row.kind === "rejection" && row.version === 1), true, "Prior rejection discussion survives resubmission");
  const adminApproval = await manager.json<Detail>(`${api}/${employeeId}/approve`, 200, "Administrator approves the employee's corrected proposal", "POST", { version: 2, note: "Corrected terms verified." });
  eq(adminApproval.status, "approved", "Administrator's decision changes the proposal to approved");
  const approvalMail = (await db.query("SELECT email,payload FROM studio_proposal_notifications WHERE proposal_id=$1 AND event='approved'", [employeeId])).rows;
  eq(approvalMail.map(row => row.email), [config.users.sales.email], "Approval notification goes to the employee");
  eq(approvalMail[0].payload.message.text.includes("Corrected terms verified."), true, "Approval email includes the administrator's note");
  const reviewedPDF = await status(await creator.call(`${api}/${employeeId}/versions/2/download.pdf`), 200, "Employee downloads the administrator-approved PDF");
  eq(Buffer.from(await reviewedPDF.arrayBuffer()).subarray(0, 5).toString(), "%PDF-", "Administrator-approved output is a real PDF");
  await creator.json<Detail>(`${api}/${employeeId}/versions`, 201, "Editing an approved proposal starts a fresh review", "POST", { ...correctedBody, expected_version: 2 });
  for (const version of [2, 3]) for (const suffix of ["view.pdf", "download.pdf"]) await status(await creator.call(`${api}/${employeeId}/versions/${version}/${suffix}`), 409, "Neither the superseded approval nor its pending replacement exposes a clean PDF");
  await status(await manager.call(`${api}/${employeeId}/approve`, "POST", { version: 2 }), 409, "An administrator's stale email cannot approve the replacement version");
  await creator.json<Detail>(`${api}/${employeeId}/archive`, 200, "Employee withdraws a pending proposal", "POST", { version: 3 });
  await status(await manager.call(`${api}/${employeeId}/approve`, "POST", { version: 3 }), 409, "An administrator cannot approve a withdrawn proposal");

  // Both administrator roles may explicitly review their own work without a
  // head assignment. Current account roles, version and archive guards still apply.
  for (const [key, role, author, otherAuthor] of [
    ["manager", "admin", manager, administrator],
    ["admin", "super_admin", administrator, manager],
  ] as const) {
    const user = config.users[key];
    await configure([user.id]);
    const ownBody = { ...body, inputs: { ...inputs, client_name: `${prefix} ${role} self review` } };
    const own = await generated(author, ownBody, `${role} generates with only their own account configured as head`);
    eq(own.status, "pending_approval", `${role} creation does not auto-approve`);
    eq(own.permissions.can_decide, true, `${role} can explicitly decide their own proposal`);
    eq(own.approvers.map(person => person.id), [user.id], "An administrator does not need an independent head for their own work");
    await configure([]);
    eq((await read(author, own.id)).permissions.can_decide, true, `${role} author remains eligible without a head assignment`);
    eq((await read(otherAuthor, own.id)).permissions.can_decide, false, "An unrelated unassigned administrator has no approval authority");
    await status(await otherAuthor.call(`${api}/${own.id}/approve`, "POST", { version: 1 }), 403, "The administrator exception does not permit unrelated self-service approval");
    for (const suffix of ["view.pdf", "download.pdf"]) await status(await author.call(`${api}/${own.id}/versions/1/${suffix}`), 409, "Administrator authors cannot retrieve a clean PDF before explicit approval");
    const ownApproved = await author.json<Detail>(`${api}/${own.id}/approve`, 200, `${role} approves their own created proposal`, "POST", { version: 1, note: "Author reviewed the complete proposal." });
    eq(ownApproved.status, "approved", "Explicit administrator self-approval is recorded");
    eq(ownApproved.versions[0].decided_by, user.id, "Self-approval identifies the administrator in version history");
    eq(ownApproved.comments.filter(comment => comment.kind === "approval").map(comment => comment.author_id), [user.id], "Self-approval discussion identifies the actual decision maker");
    await status(await author.call(`${api}/${own.id}/approve`, "POST", { version: 1 }), 409, "A self-approval cannot be repeated");
    const ownPDF = await status(await author.call(`${api}/${own.id}/versions/1/download.pdf`), 200, "Explicit self-approval unlocks the final PDF");
    eq(Buffer.from(await ownPDF.arrayBuffer()).subarray(0, 5).toString(), "%PDF-", "Self-approved output is a real PDF");

    const replacement = await otherAuthor.json<Detail>(`${api}/${own.id}/versions`, 201, "A different administrator regenerates the approved proposal", "POST", { ...ownBody, expected_version: 1 });
    eq(replacement.status, "pending_approval", "Changing a self-approved proposal requires a fresh decision");
    eq(replacement.permissions.can_decide, true, "The current administrator generator can review without head assignment");
    eq((await read(author, own.id)).permissions.can_decide, true, "The original administrator creator may review a version another administrator generated");
    for (const version of [1, 2]) await status(await author.call(`${api}/${own.id}/versions/${version}/download.pdf`), 409, "Regeneration revokes access to both the old approval and the pending clean PDF");
    await status(await author.call(`${api}/${own.id}/approve`, "POST", { version: 1 }), 409, "Administrator self-review cannot approve a superseded version");

    // Head membership must not preserve self-review after a role downgrade.
    await configure([user.id, config.users.sales.id]);
    await revokeSelfApproval(author, user, role, own.id, 2, "demote");
    await revokeSelfApproval(author, user, role, own.id, 2, "disable");
    await configure([]);
    await author.json<Detail>(`${api}/${own.id}/approve`, 200, "The restored unassigned administrator approves as the original creator", "POST", { version: 2 });
    await otherAuthor.json<Detail>(`${api}/${own.id}/versions`, 201, "Administrator generates a further replacement", "POST", { ...ownBody, expected_version: 2 });
    const generatorApproved = await otherAuthor.json<Detail>(`${api}/${own.id}/approve`, 200, "The unassigned current administrator generator explicitly approves", "POST", { version: 3 });
    eq(generatorApproved.status, "approved", "Current administrator generator self-approval succeeds");
    await author.json<Detail>(`${api}/${own.id}/versions`, 201, "Administrator opens another pending review", "POST", { ...ownBody, expected_version: 3 });
    eq((await read(otherAuthor, own.id)).permissions.can_decide, false, "An unassigned administrator who only generated an older version loses review authority");
    await status(await otherAuthor.call(`${api}/${own.id}/approve`, "POST", { version: 4 }), 403, "A previous generator cannot approve someone else's current version");
    await status(await author.call(`${api}/${own.id}/reject`, "POST", { version: 4, note: " " }), 422, "Administrator self-rejection still requires an explanation");
    const ownRejected = await author.json<Detail>(`${api}/${own.id}/reject`, 200, `${role} explicitly rejects their own current proposal with feedback`, "POST", { version: 4, note: "Author found terms that need further revision." });
    eq(ownRejected.status, "rejected", "Administrator self-rejection is recorded");
    eq(ownRejected.versions[0].decided_by, user.id, "Self-rejection identifies the administrator in version history");
    eq(ownRejected.comments.filter(comment => comment.kind === "rejection").map(comment => comment.author_id), [user.id], "Self-rejection feedback identifies the actual decision maker");
    await author.json<Detail>(`${api}/${own.id}/archive`, 200, "Administrator archives their rejected proposal", "POST", { version: 4 });
    await status(await author.call(`${api}/${own.id}/approve`, "POST", { version: 4 }), 409, "Administrator self-review cannot approve an archived proposal");
  }
  await configure([]);
  await status(await creator.call(api, "POST", { ...body, inputs: { ...inputs, client_name: `${prefix} no reviewers` } }), 409, "An employee cannot generate without an independent reviewer when no heads are configured");

  await fs.mkdir(".local/proposal-workflow", { recursive: true });
  await fs.writeFile(path.join(".local/proposal-workflow", "http-result.json"), JSON.stringify({ passed: true, checks, at: new Date().toISOString(), proposalIds: proposals }, null, 2) + "\n");
  console.log(`PASS: ${checks} proposal head, discussion, version and authorization checks.`);
} finally {
  // Restore the exact pre-test grants and policy, then remove only our fixtures.
  for (const row of snapshots) await db.query('UPDATE "user" SET role=$2,modules=$3::text[],disabled=$4 WHERE id=$1', [row.id, row.role, row.modules, row.disabled]);
  if (originalHeads) await configure(originalHeads.head_user_ids, originalHeads.additional_emails);
  for (const id of proposals) {
    await db.query("DELETE FROM studio_proposal_notifications WHERE proposal_id=$1", [id]);
    await db.query("DELETE FROM studio_proposal_comments WHERE proposal_id=$1", [id]);
    await db.query("DELETE FROM studio_proposal_events WHERE proposal_id=$1", [id]);
    await db.query("DELETE FROM studio_proposal_files WHERE version_id IN (SELECT id FROM studio_proposal_versions WHERE proposal_id=$1)", [id]);
    await db.query("DELETE FROM studio_proposal_versions WHERE proposal_id=$1", [id]);
    await db.query("DELETE FROM studio_proposals WHERE id=$1", [id]);
  }
  await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); await db.end();
}
