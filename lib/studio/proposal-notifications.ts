import { randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { query, transaction } from "./db";
import { baseURL } from "./config";
import { StudioError } from "./access";
import { moduleConfiguration } from "./module-heads";
import { eligibleProposalAccount, proposalReviewers, type ProposalReviewerAccount } from "./proposal-reviewers";
import { MailError, mailLayout, mailSettings, sendMailMessage, type MailMessage } from "./mail";
import { mailDeliveryPolicy } from "./mail-policy";

type Event = "submitted" | "approved" | "rejected";
type NotificationInput = { event: Event; proposalId: string; versionId: string; actorId: string };
type MailInput = { event: Event; ref: string; version: number; client: string; actor: string; name: string; url: string; reviewer: boolean; note?: string };
type Payload = { message: MailMessage; url: string };
type Notification = { id: string; event_key: string; proposal_id: string; version_id: string; event: Event; recipient_user_id: string | null; email: string; payload: Payload; attempts: number; lease_token: string; first_attempt_at: Date | null; delivery_provider: string | null; delivery_transport: string | null; retry_until: Date | null; retry_blocked: boolean };

export function renderProposalMail(v: MailInput): MailMessage {
  const submitted = v.event === "submitted";
  const label = submitted ? "Ready for approval" : v.event === "approved" ? "Proposal approved" : "Proposal rejected";
  return { subject: `${label}: ${v.ref} · v${v.version}`, ...mailLayout({
    heading: label,
    paragraphs: [`Hi ${v.name || "there"},`, submitted ? `${v.actor} submitted ${v.ref}, version ${v.version}, for ${v.client}.` : `${v.actor} ${v.event} ${v.ref}, version ${v.version}, for ${v.client}.`, ...(v.note ? [`Review comment: ${v.note}`] : [])],
    button: { label: submitted && v.reviewer ? "Review proposal" : "Open proposal", url: v.url },
    notes: [submitted && v.reviewer ? "Sign in to review the PDF, add comments, and approve or reject. The first decision completes this review." : submitted ? "You receive notification copies for this module. Eligible reviewers approve or reject in the application." : "Open the proposal to see the decision and discussion.", "This email does not grant access. Your current account permissions apply."],
    footer: "NammaOffice proposal workflow. Decisions are recorded in the application.",
  }) };
}

export async function enqueueProposalNotification(db: PoolClient, input: NotificationInput) {
  const { rows: [p] } = await db.query(`SELECT p.ref_no,p.client_name,p.created_by,v.version,v.generated_by,v.decision_note,a.name AS actor_name FROM studio_proposals p JOIN studio_proposal_versions v ON v.proposal_id=p.id JOIN "user" a ON a.id=$3 WHERE p.id=$1 AND v.id=$2`, [input.proposalId, input.versionId, input.actorId]);
  const config = await moduleConfiguration(db, "proposals");
  const recipients = new Map<string, { id: string | null; name: string; reviewer: boolean }>();
  if (input.event === "submitted") {
    for (const reviewer of await proposalReviewers(db, p, config.heads.map(head => head.id))) recipients.set(reviewer.email.toLowerCase(), { id: reviewer.id, name: reviewer.name, reviewer: true });
    if (!recipients.size) throw new StudioError("The eligible reviewers changed while the proposal was being generated. Assign an active independent head for staff proposals or use an active administrator account for its own work, then try again.", 409);
    for (const email of config.additional_emails) if (!recipients.has(email)) recipients.set(email, { id: null, name: "team", reviewer: false });
  } else {
    const { rows: authors } = await db.query<ProposalReviewerAccount>('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" WHERE id=ANY($1::text[])', [[p.created_by, p.generated_by]]);
    for (const author of authors) if (eligibleProposalAccount(author)) recipients.set(author.email.toLowerCase(), { id: author.id, name: author.name, reviewer: false });
  }
  const url = new URL(`/admin/proposals?proposal=${input.proposalId}`, baseURL()).href;
  for (const [email, person] of recipients) {
    const payload: Payload = { url, message: renderProposalMail({ event: input.event, ref: p.ref_no, version: p.version, client: p.client_name, actor: p.actor_name, name: person.name, url, reviewer: person.reviewer, note: p.decision_note || undefined }) };
    await db.query(`INSERT INTO studio_proposal_notifications(event_key,proposal_id,version_id,event,recipient_user_id,email,payload) VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT(event_key) DO NOTHING`, [`${input.versionId}:${input.event}:${email}`, input.proposalId, input.versionId, input.event, person.id, email, JSON.stringify(payload)]);
  }
}

export async function proposalNotificationSummary(db: PoolClient, proposalId: string, versionId: string) {
  const { rows: [counts] } = await db.query(`SELECT count(*) FILTER(WHERE status IN ('queued','sending'))::int AS queued,count(*) FILTER(WHERE status='sent')::int AS sent,count(*) FILTER(WHERE status='failed')::int AS failed,count(*) FILTER(WHERE status='cancelled')::int AS cancelled FROM studio_proposal_notifications WHERE proposal_id=$1 AND version_id=$2`, [proposalId, versionId]);
  return counts as { queued: number; sent: number; failed: number; cancelled: number };
}

export async function retryProposalNotifications(db: PoolClient, proposalId: string, env: NodeJS.ProcessEnv = process.env) {
  const policy = mailDeliveryPolicy(env);
  const { rowCount } = await db.query(`UPDATE studio_proposal_notifications SET status='queued',attempts=0,next_attempt_at=now(),lease_until=NULL,last_error=NULL WHERE proposal_id=$1 AND status='failed' AND NOT retry_blocked AND (first_attempt_at IS NULL OR (delivery_transport=$2 AND retry_until>now()))`, [proposalId, policy.transport]);
  if (!rowCount) {
    const { rows } = await db.query("SELECT 1 FROM studio_proposal_notifications WHERE proposal_id=$1 AND status='failed' LIMIT 1", [proposalId]);
    if (rows.length) throw new StudioError("These delivery attempts are too old to retry safely, need delivery review, or belong to a different mail configuration. Ask the mail administrator to check whether they were delivered before sending again.", 409);
  }
}

async function claimNotification(env: NodeJS.ProcessEnv) {
  const policy = mailDeliveryPolicy(env);
  return transaction(async db => {
    const { rows: [row] } = await db.query<Notification>(`SELECT * FROM studio_proposal_notifications WHERE (status='queued' AND next_attempt_at<=now()) OR (status='sending' AND lease_until<now()) ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1`);
    if (!row) return null;
    const unsafeRetry = row.retry_blocked || Boolean(row.first_attempt_at && (!row.retry_until || row.retry_until.getTime() <= Date.now() || row.delivery_transport !== policy.transport));
    if (row.attempts >= 8 || unsafeRetry) {
      await db.query("UPDATE studio_proposal_notifications SET status='failed',lease_until=NULL,retry_blocked=retry_blocked OR $2,last_error='Delivery requires review after repeated failures, an expired retry window, or a changed mail configuration.' WHERE id=$1", [row.id, unsafeRetry]);
      return { skipped: true } as const;
    }
    const { rows: [p] } = await db.query(`SELECT p.status,p.current_version,p.created_by,v.version,v.status AS version_status,v.generated_by FROM studio_proposals p JOIN studio_proposal_versions v ON v.proposal_id=p.id WHERE p.id=$1 AND v.id=$2`, [row.proposal_id, row.version_id]);
    let valid = p && p.status !== "archived" && p.current_version === p.version;
    if (row.event === "submitted") valid &&= p.version_status === "pending";
    else valid &&= p.version_status === row.event;
    if (valid && row.recipient_user_id) {
      const { rows: [user] } = await db.query<ProposalReviewerAccount>('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" WHERE id=$1', [row.recipient_user_id]);
      valid = Boolean(user && eligibleProposalAccount(user) && user.email.toLowerCase() === row.email);
      if (valid && row.event === "submitted") {
        const config = await moduleConfiguration(db, "proposals");
        const reviewers = await proposalReviewers(db, p, config.heads.map(head => head.id));
        valid = reviewers.some(reviewer => reviewer.id === row.recipient_user_id && reviewer.email.toLowerCase() === row.email);
      }
    } else if (valid) {
      const { rows: [settings] } = await db.query("SELECT additional_emails FROM studio_module_settings WHERE module='proposals'");
      valid = row.event === "submitted" && settings.additional_emails.includes(row.email);
    }
    if (!valid) {
      await db.query("UPDATE studio_proposal_notifications SET status='cancelled',lease_until=NULL,last_error='The proposal version or recipient is no longer eligible.' WHERE id=$1", [row.id]);
      return { skipped: true } as const;
    }
    const lease = randomUUID();
    await db.query("UPDATE studio_proposal_notifications SET status='sending',attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,now()),delivery_provider=COALESCE(delivery_provider,$3),delivery_transport=COALESCE(delivery_transport,$4),retry_until=COALESCE(retry_until,now()+$5*interval '1 millisecond'),lease_until=now()+interval '2 minutes',lease_token=$2 WHERE id=$1", [row.id, lease, policy.mode, policy.transport, policy.retryWindowMs]);
    return { ...row, attempts: row.attempts + 1, lease_token: lease };
  });
}

export async function processProposalNotifications(options: { limit?: number; env?: NodeJS.ProcessEnv } = {}) {
  const env = options.env ?? process.env;
  // A missing key is configuration work, not an attempted external delivery.
  if (mailSettings(env).problem) return { processed: 0 };
  let processed = 0;
  for (let index = 0; index < Math.min(options.limit ?? 10, 100); index++) {
    const row = await claimNotification(env);
    if (!row) break;
    if ("skipped" in row) continue;
    try {
      const delivered = await sendMailMessage(`proposal-${row.event}`, row.email, row.payload.message, { key: row.event_key, env, url: row.payload.url });
      await query("UPDATE studio_proposal_notifications SET status='sent',sent_at=now(),provider_id=$3,lease_until=NULL,last_error=NULL WHERE id=$1 AND lease_token=$2 AND status='sending'", [row.id, row.lease_token, delivered.id]);
      processed++;
    } catch (error) {
      // Provider responses may contain recipient details. Keep a safe operational
      // message; never copy provider payloads into the staff-facing UI or logs.
      const failure = error instanceof MailError ? error : null;
      const delay = Math.max(Math.min(30 * 2 ** (row.attempts - 1), 3600), Math.min(failure?.retryAfterMs ? failure.retryAfterMs / 1000 : 0, 86400));
      const blocked = failure?.requiresReview === true;
      const status = row.attempts >= 8 || failure?.retryable === false || blocked ? "failed" : "queued";
      await query("UPDATE studio_proposal_notifications SET status=$3,next_attempt_at=now()+$4*interval '1 second',lease_until=NULL,retry_blocked=retry_blocked OR $5,last_error=$6 WHERE id=$1 AND lease_token=$2 AND status='sending'", [row.id, row.lease_token, status, delay, blocked, blocked ? "The provider reported an uncertain prior delivery. Ask the mail administrator to review its logs before sending again." : "Email delivery failed. Check the configured mail service."]);
    }
  }
  return { processed };
}
