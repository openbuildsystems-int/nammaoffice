import { randomBytes, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { pool, query } from "./db";
import { baseURL } from "./config";
import { allowedStaffEmail, googleSignInEnabled } from "./identity";
import { MailError, sendMail } from "./mail";

// Password links reuse Better Auth's reset flow: a verification row with the
// identifier "reset-password:<token>" and the user id as its value. Better Auth
// stores identifiers in plain form (no verification.storeIdentifier option is set),
// so the existing /api/auth/reset-password endpoints consume these rows unchanged.
export const INVITE_TTL = 7 * 24 * 3600, RESET_TTL = 3600;
export type Staff = { id: string; name: string; email: string; role: string; disabled: boolean; activatedAt: Date | null };
export class LinkRefused extends Error {}
type Runner = Pick<PoolClient, "query">;

export const passwordLinkURL = (token: string) => `${baseURL()}/api/auth/reset-password/${token}?callbackURL=${encodeURIComponent(`${baseURL()}/admin/reset-password`)}`;
export async function findStaff(id: string) { const [u] = await query<Staff>('SELECT id,name,email,role,disabled,"activatedAt" FROM "user" WHERE id=$1', [id]); return u ?? null; }
const eligible = (u: Staff) => !u.disabled && ["super_admin", "admin", "member"].includes(u.role) && allowedStaffEmail(u.email);

// Removes every outstanding password or invitation link for a user, except `keep`.
export async function clearLinks(userId: string, db: Runner = pool, keep?: string) {
  await db.query("DELETE FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%' AND ($2::text IS NULL OR identifier<>$2)", [userId, keep ? `reset-password:${keep}` : null]);
}
async function issueLink(u: Staff, ttl: number) {
  const token = randomBytes(24).toString("base64url");
  await clearLinks(u.id);
  await query('INSERT INTO verification(id,identifier,value,"expiresAt","createdAt","updatedAt") VALUES($1,$2,$3,$4,now(),now())', [randomUUID(), `reset-password:${token}`, u.id, new Date(Date.now() + ttl * 1000)]);
  return token;
}
// A link that could not be delivered is withdrawn, so no unsent link stays valid.
async function sendWithLink(u: Staff, ttl: number, send: (url: string, token: string) => Promise<unknown>) {
  const token = await issueLink(u, ttl);
  try { await send(passwordLinkURL(token), token); } catch (error) { await clearLinks(u.id); throw error; }
}

export async function sendInvitation(inviter: { name: string }, u: Staff, options: { resent?: boolean } = {}) {
  if (!eligible(u)) throw new LinkRefused("This account cannot receive an invitation. Enable it and check the approved staff email settings.");
  if (u.activatedAt) throw new LinkRefused("This person has already set up their account. Use Send password link instead.");
  await sendWithLink(u, INVITE_TTL, (url, token) => sendMail("invite", { name: u.name, email: u.email, url, inviter: inviter.name, role: u.role as "super_admin" | "admin" | "member", resent: options.resent, google: googleSignInEnabled() }, { key: token }));
}
export async function sendAdminPasswordLink(u: Staff) {
  if (!eligible(u)) throw new LinkRefused("Enable this account before sending a password link.");
  if (!u.activatedAt) throw new LinkRefused("This person has not accepted their invitation yet. Use Resend invite instead.");
  await sendWithLink(u, RESET_TTL, (url, token) => sendMail("reset-admin", { name: u.name, email: u.email, url }, { key: token }));
}

// Better Auth has already created the token when this runs. Unknown, disabled and
// unapproved accounts get nothing, and the caller always sees the same generic reply.
export async function selfServiceReset(user: { id: string }, url: string, token: string) {
  const u = await findStaff(user.id);
  if (!u || !eligible(u)) { await clearLinks(user.id); return; }
  // Over the limit, drop only this request's token so repeated requests cannot
  // cancel a link the person already received.
  if (!await withinLimit(`reset-mail:${u.id}`, 3, 900)) { await query("DELETE FROM verification WHERE identifier=$1", [`reset-password:${token}`]); return; }
  await clearLinks(u.id, pool, token);
  try { await sendMail("reset", { name: u.name, email: u.email, url }, { key: token }); }
  catch (error) { await clearLinks(u.id); console.error("Password reset email failed", error instanceof MailError ? error.message : "unexpected error"); }
}

// First sign-in or first password marks an invitation as accepted.
export async function markActivated(userId: string) { await query('UPDATE "user" SET "activatedAt"=now() WHERE id=$1 AND "activatedAt" IS NULL', [userId]); }

// Called after a reset link or change-password succeeds. Accepting an invitation
// sets the first password, which is not a change, so no notice is sent then.
export async function passwordChanged(userId: string, options: { firstPasswordPossible?: boolean } = {}) {
  try {
    const u = await findStaff(userId);
    if (!u) return;
    const accepted = options.firstPasswordPossible && !u.activatedAt;
    await markActivated(u.id);
    await clearLinks(u.id);
    if (accepted || u.disabled) return;
    await sendMail("password-changed", { name: u.name, email: u.email, changedAt: new Date(), signInURL: `${baseURL()}/admin/login` });
  } catch (error) { console.error("Password change notice failed", error instanceof MailError ? error.message : "unexpected error"); }
}

async function withinLimit(key: string, max: number, seconds: number) {
  const [row] = await query<{ count: number }>(`INSERT INTO studio_limits(key,count,reset_at) VALUES($1,1,now()+$2*interval '1 second') ON CONFLICT(key) DO UPDATE SET count=CASE WHEN studio_limits.reset_at<now() THEN 1 ELSE studio_limits.count+1 END,reset_at=CASE WHEN studio_limits.reset_at<now() THEN EXCLUDED.reset_at ELSE studio_limits.reset_at END RETURNING count`, [key, seconds]);
  return row.count <= max;
}
