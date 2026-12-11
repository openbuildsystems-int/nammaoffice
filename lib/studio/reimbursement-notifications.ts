import { randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { query, transaction } from './db';
import { baseURL } from './config';
import { StudioError, type Actor } from './access';
import { MailError, mailLayout, mailSettings, sendMailMessage, type MailMessage } from './mail';
import { mailDeliveryPolicy } from './mail-policy';
import { reimbursementPeople } from './reimbursement-accounts';
import { reimbursementReviewers, reimbursementStatusLabels, reimbursementMoney, liveReimbursement, reimbursementStages, pendingApproval, type Reimbursement } from './reimbursement-model';

type Notification = { id: string; event_key: string; reimbursement_id: string; revision: number; required_status: string | null; recipient_user_id: string; email: string; payload: { message: MailMessage; url: string }; attempts: number; lease_token: string; first_attempt_at: Date | null; delivery_provider: string | null; delivery_transport: string | null; retry_until: Date | null; retry_blocked: boolean };

export async function enqueueReimbursementNotification(db: PoolClient, r: Reimbursement, actor: Actor, eventId: string, kind: string, note: string) {
  if (['created','mail_retried'].includes(kind) || r.status === 'draft') return;
  const people = await reimbursementPeople(db), active = new Set(people.filter(p => p.active).map(p => p.id));
  const live = liveReimbursement(r, active);
  const reviewers = reimbursementReviewers(live);
  const recipients = new Set([r.created_by, ...reviewers]);
  if (kind === 'withdrawn') reimbursementStages(r)[0]?.ids.forEach(id => recipients.add(id));
  const url = new URL(`/admin/reimbursements?request=${r.id}`, baseURL()).href;
  const eventLabels: Record<string,string> = { submitted: 'Reimbursement submitted', updated: 'Reimbursement updated', department_approved: 'L1 approval complete', second_approved: 'L2 approval complete', third_approved: 'L3 approval complete', rejected: 'Reimbursement rejected', paid: 'Reimbursement paid', comment: 'New reimbursement comment', reassigned: 'Reimbursement reviewers updated', withdrawn: 'Reimbursement withdrawn' };
  for (const person of people.filter(p => p.active && recipients.has(p.id) && p.id !== actor.id)) {
    const actionable = reviewers.includes(person.id);
    const label = kind.endsWith('_approved') && r.status === 'ready_for_payment' ? 'Reimbursement approved for payment' : eventLabels[kind] ?? 'Reimbursement update';
    const stage = reimbursementStages(r).find(s => s.level === pendingApproval(r));
    const message: MailMessage = { subject: `${label}: ${r.ref_no}`, ...mailLayout({
      heading: label,
      paragraphs: [`Hi ${person.name},`, `${actor.name}: ${r.ref_no} · ${r.name}`, `${r.department_name} · ${reimbursementMoney(r.amount_paise)} · ${stage ? `L${stage.level}: ${stage.label}` : reimbursementStatusLabels[r.status]}`, ...(note ? [`Comment: ${note}`] : [])],
      button: { label: actionable ? r.status === 'ready_for_payment' ? 'Record payment' : 'Review reimbursement' : 'View reimbursement', url },
      notes: [r.status === 'paid' ? 'The transfer receipt is available inside the reimbursement.' : actionable ? 'Sign in to review the invoice and latest information. Actions are recorded in the application.' : 'Sign in to see the complete history and discussion.', 'Documents are private. This email does not grant access.'],
      footer: 'NammaOffice reimbursement workflow.',
    }) };
    await db.query('INSERT INTO studio_reimbursement_notifications(event_key,reimbursement_id,event_id,revision,required_status,recipient_user_id,email,payload) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(event_key) DO NOTHING', [`reimbursement:${eventId}:${person.id}`, r.id, eventId, r.revision, actionable ? r.status : null, person.id, person.email.toLowerCase(), JSON.stringify({ message, url })]);
  }
}

export async function retryReimbursementNotifications(db: PoolClient, reimbursementId: string, env: NodeJS.ProcessEnv = process.env) {
  const policy = mailDeliveryPolicy(env);
  const { rowCount } = await db.query(`UPDATE studio_reimbursement_notifications SET status='queued',attempts=0,next_attempt_at=now(),lease_until=NULL,last_error=NULL WHERE reimbursement_id=$1 AND status='failed' AND NOT retry_blocked AND (first_attempt_at IS NULL OR (delivery_transport=$2 AND retry_until>now()))`, [reimbursementId, policy.transport]);
  if (!rowCount) {
    const { rows } = await db.query("SELECT 1 FROM studio_reimbursement_notifications WHERE reimbursement_id=$1 AND status='failed' LIMIT 1", [reimbursementId]);
    if (rows.length) throw new StudioError("These delivery attempts are too old to retry safely, need delivery review, or belong to a different mail configuration. Ask the mail administrator to check whether they were delivered before sending again.", 409);
  }
}

async function claimNotification(env: NodeJS.ProcessEnv) {
  const policy = mailDeliveryPolicy(env);
  return transaction(async db => {
    const { rows: [row] } = await db.query<Notification>(`SELECT * FROM studio_reimbursement_notifications WHERE (status='queued' AND next_attempt_at<=now()) OR (status='sending' AND lease_until<now()) ORDER BY created_at,id FOR UPDATE SKIP LOCKED LIMIT 1`);
    if (!row) return null;
    const unsafeRetry = row.retry_blocked || Boolean(row.first_attempt_at && (!row.retry_until || row.retry_until.getTime() <= Date.now() || row.delivery_transport !== policy.transport));
    if (row.attempts >= 8 || unsafeRetry) {
      await db.query("UPDATE studio_reimbursement_notifications SET status='failed',lease_until=NULL,retry_blocked=retry_blocked OR $2,last_error='Delivery requires review after repeated failures, an expired retry window, or a changed mail configuration.' WHERE id=$1", [row.id, unsafeRetry]);
      return { skipped: true } as const;
    }
    const { rows: [r] } = await db.query<Reimbursement>('SELECT * FROM studio_reimbursements WHERE id=$1', [row.reimbursement_id]);
    const person = (await reimbursementPeople(db)).find(p => p.id === row.recipient_user_id);
    let valid = Boolean(r && person?.active && person.email.toLowerCase() === row.email);
    if (valid && row.required_status) {
      const active = new Set((await reimbursementPeople(db)).filter(p => p.active).map(p => p.id));
      const live = liveReimbursement(r, active);
      valid = r.revision === row.revision && r.status === row.required_status && reimbursementReviewers(live).includes(row.recipient_user_id);
    } else if (valid) {
      // Non-actionable updates are only sent while the recipient still has access.
      valid = r.created_by === row.recipient_user_id || (r.status !== 'draft' && r.status !== 'withdrawn' && [...reimbursementStages(r).flatMap(s => s.ids),...r.finance_ids].includes(row.recipient_user_id));
    }
    if (!valid) {
      await db.query("UPDATE studio_reimbursement_notifications SET status='cancelled',lease_until=NULL,last_error='The request stage or recipient is no longer eligible.' WHERE id=$1", [row.id]);
      return { skipped: true } as const;
    }
    const lease = randomUUID();
    await db.query("UPDATE studio_reimbursement_notifications SET status='sending',attempts=attempts+1,first_attempt_at=COALESCE(first_attempt_at,now()),delivery_provider=COALESCE(delivery_provider,$3),delivery_transport=COALESCE(delivery_transport,$4),retry_until=COALESCE(retry_until,now()+$5*interval '1 millisecond'),lease_until=now()+interval '2 minutes',lease_token=$2 WHERE id=$1", [row.id, lease, policy.mode, policy.transport, policy.retryWindowMs]);
    return { ...row, attempts: row.attempts + 1, lease_token: lease };
  });
}

export async function processReimbursementNotifications(options: { limit?: number; env?: NodeJS.ProcessEnv } = {}) {
  const env = options.env ?? process.env;
  // A missing key is configuration work, not an attempted external delivery.
  if (mailSettings(env).problem) return { processed: 0 };
  let processed = 0;
  for (let index = 0; index < Math.min(options.limit ?? 10, 100); index++) {
    const row = await claimNotification(env);
    if (!row) break;
    if ("skipped" in row) continue;
    try {
      const delivered = await sendMailMessage('reimbursement', row.email, row.payload.message, { key: row.event_key, env, url: row.payload.url });
      await query("UPDATE studio_reimbursement_notifications SET status='sent',sent_at=now(),provider_id=$3,lease_until=NULL,last_error=NULL WHERE id=$1 AND lease_token=$2 AND status='sending'", [row.id, row.lease_token, delivered.id]);
      processed++;
    } catch (error) {
      // Provider responses may contain recipient details. Keep a safe operational
      // message; never copy provider payloads into the staff-facing UI or logs.
      const failure = error instanceof MailError ? error : null;
      const delay = Math.max(Math.min(30 * 2 ** (row.attempts - 1), 3600), Math.min(failure?.retryAfterMs ? failure.retryAfterMs / 1000 : 0, 86400));
      const blocked = failure?.requiresReview === true;
      const status = row.attempts >= 8 || failure?.retryable === false || blocked ? "failed" : "queued";
      await query("UPDATE studio_reimbursement_notifications SET status=$3,next_attempt_at=now()+$4*interval '1 second',lease_until=NULL,retry_blocked=retry_blocked OR $5,last_error=$6 WHERE id=$1 AND lease_token=$2 AND status='sending'", [row.id, row.lease_token, status, delay, blocked, blocked ? "The provider reported an uncertain prior delivery. Ask the mail administrator to review its logs before sending again." : "Email delivery failed. Check the configured mail service."]);
    }
  }
  return { processed };
}
