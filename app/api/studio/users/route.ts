import { z } from "zod";
import { randomBytes } from "node:crypto";
import type { PoolClient } from "pg";
import { requireActor, originCheck, jsonBody, response, failure, StudioError, throttle, type Actor } from "@/lib/studio/access";
import { roles, modules, canManage, canAssignRole, isSuperAdmin } from "@/lib/studio/permissions";
import { allowedStaffEmail } from "@/lib/studio/identity";
import { query, transaction } from "@/lib/studio/db";
import { auth } from "@/lib/studio/auth";
import { audit } from "@/lib/studio/entries";
import { MailError } from "@/lib/studio/mail";
import { clearLinks, findStaff, LinkRefused, sendAdminPasswordLink, sendInvitation, type Staff } from "@/lib/studio/staff-mail";

const localMail = () => (process.env.CMS_MAIL_MODE || "local") === "local";
const grants = z.array(z.enum(modules)).max(modules.length).refine(v => new Set(v).size === v.length, "Choose each module once.");
async function deliver(work: () => Promise<void>) {
  try { await work(); }
  catch (error) {
    if (error instanceof LinkRefused) throw new StudioError(error.message, 409);
    if (error instanceof MailError) throw new StudioError(`${error.message} Check the email settings, then try again.`, 502);
    throw error;
  }
}
// Serialize access changes and re-read the manager under the same lock. A request
// queued before a demotion must not retain its old administrative privileges.
async function manager(db: PoolClient, id: string) {
  await db.query("SELECT pg_advisory_xact_lock(934876)");
  const { rows: [actor] } = await db.query<Actor & { disabled: boolean }>('SELECT id,name,email,role,modules,disabled FROM "user" WHERE id=$1 FOR UPDATE', [id]);
  if (!actor || actor.disabled || !allowedStaffEmail(actor.email) || !isSuperAdmin(actor)) throw new StudioError("Super admin access is required.", 403);
  return actor;
}
function targetAccess(actor: Actor, target: Staff) {
  if (!roles.includes(target.role as typeof roles[number]) || !canManage(actor, { role: target.role as typeof roles[number] })) throw new StudioError("Only a super admin can manage team access.", 403);
}
export async function GET(request: Request) {
  try {
    const actor = await requireActor(request, { superAdmin: true });
    return response(await query('SELECT id,name,email,role,modules,disabled,"createdAt",CASE WHEN disabled THEN \'disabled\' WHEN "activatedAt" IS NULL THEN \'invited\' ELSE \'active\' END AS status FROM "user" WHERE role=ANY($1::text[]) ORDER BY "createdAt" DESC LIMIT 200', [actor.role === "super_admin" ? roles : ["member"]]));
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    originCheck(request);
    const actor = await requireActor(request, { superAdmin: true });
    await throttle(`users:${actor.id}`, 10);
    const input = z.object({ name: z.string().trim().min(2).max(120), email: z.string().trim().email().max(200).transform(v => v.toLowerCase()), role: z.enum(roles), modules: grants.default([]) }).strict().parse(await jsonBody(request));
    if (!allowedStaffEmail(input.email)) throw new StudioError("Use an approved staff email address.", 422);
    if (!canAssignRole(actor, input.role)) throw new StudioError("Only a super admin can appoint administrators.", 403);
    const [existing] = await query<Staff>('SELECT id,name,email,role,disabled,"activatedAt" FROM "user" WHERE lower(email)=$1', [input.email]);
    if (existing) {
      await transaction(async db => {
        const current = await manager(db, actor.id);
        const target = await findStaff(existing.id);
        if (!target) throw new StudioError("User not found.", 404);
        targetAccess(current, target);
        if (target.disabled) throw new StudioError("Enable this account before resending its invitation.", 409);
        if (target.activatedAt) throw new StudioError("This email already has an active account.", 409);
        await deliver(() => sendInvitation(current, target, { resent: true }));
        await audit(db, current, "user.invite-resend", target.id);
      });
      return response({ ok: true, resent: true, localMail: localMail() });
    }
    const created = await auth.api.signUpEmail({ body: { name: input.name, email: input.email, password: randomBytes(32).toString("base64url") } });
    await transaction(async db => {
      const current = await manager(db, actor.id);
      if (!canAssignRole(current, input.role)) throw new StudioError("Only a super admin can appoint administrators.", 403);
      await db.query('UPDATE "user" SET role=$2,modules=$3 WHERE id=$1', [created.user.id, input.role, input.role === "super_admin" ? [] : input.modules]);
      await audit(db, current, "user.invite", created.user.id, { email: input.email, role: input.role, modules: input.modules });
    });
    try {
      await transaction(async db => {
        const current = await manager(db, actor.id), staff = await findStaff(created.user.id);
        if (!staff) throw new StudioError("User not found.", 404);
        targetAccess(current, staff);
        await deliver(() => sendInvitation(current, staff));
      });
    } catch (error) {
      if (error instanceof StudioError && error.status === 502) return response({ ok: true, warning: `Account created, but the invitation could not be sent. ${error.message} Then use Resend invite.` }, 201);
      throw error;
    }
    return response({ ok: true, localMail: localMail() }, 201);
  } catch (error) { return failure(error); }
}
export async function PATCH(request: Request) {
  try {
    originCheck(request);
    const actor = await requireActor(request, { superAdmin: true });
    const input = z.object({ id: z.string().min(1).max(100), action: z.enum(["role", "modules", "disable", "enable", "revoke", "reset", "resend"]), role: z.enum(roles).optional(), modules: grants.optional() }).strict().parse(await jsonBody(request));
    if (["reset", "resend"].includes(input.action)) await throttle(`mail:${actor.id}`, 10);
    await transaction(async db => {
      const current = await manager(db, actor.id);
      const { rows: [target] } = await db.query<Staff & { modules: string[] }>('SELECT * FROM "user" WHERE id=$1 FOR UPDATE', [input.id]);
      if (!target) throw new StudioError("User not found.", 404);
      targetAccess(current, target);
      if (input.action === "role" && (!input.role || !canAssignRole(current, input.role))) throw new StudioError("You cannot assign this role.", 403);
      if ((input.action === "disable" || input.action === "role" && input.role !== "super_admin") && target.role === "super_admin" && !target.disabled) {
        const { rows: [count] } = await db.query('SELECT count(*) FROM "user" WHERE role=\'super_admin\' AND disabled=false');
        if (Number(count.count) <= 1) throw new StudioError("Keep at least one active super admin.", 409);
      }
      if (input.action === "disable" && input.id === actor.id) throw new StudioError("You cannot disable your own account.", 409);
      if (input.action === "role") await db.query('UPDATE "user" SET role=$2,modules=\'{}\',"updatedAt"=now() WHERE id=$1', [input.id, input.role]);
      if (input.action === "modules") {
        if (!input.modules || target.role === "super_admin") throw new StudioError("Choose modules for an admin or staff account. Super admins already have full access.", 422);
        await db.query('UPDATE "user" SET modules=$2,"updatedAt"=now() WHERE id=$1', [input.id, input.modules]);
      }
      if (["disable", "enable"].includes(input.action)) await db.query('UPDATE "user" SET disabled=$2,"updatedAt"=now() WHERE id=$1', [input.id, input.action === "disable"]);
      if (["disable", "role"].includes(input.action)) await clearLinks(input.id, db);
      if (["role", "modules", "disable", "revoke"].includes(input.action)) await db.query('DELETE FROM "session" WHERE "userId"=$1', [input.id]);
      if (input.action === "reset" || input.action === "resend") await deliver(() => input.action === "reset" ? sendAdminPasswordLink(target) : sendInvitation(current, target, { resent: true }));
      await audit(db, current, `user.${input.action}`, input.id, { before: { role: target.role, modules: target.modules, disabled: target.disabled }, role: input.role, modules: input.modules });
    });
    return response({ ok: true, localMail: localMail() });
  } catch (error) { return failure(error); }
}
