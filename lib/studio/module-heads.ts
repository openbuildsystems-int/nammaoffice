import type { PoolClient } from "pg";
import { z } from "zod";
import { lockActor, requireModule, StudioError, type Actor } from "./access";
import { allowedStaffEmail } from "./identity";
import { hasModule, isAdmin, modules, roles, type Module } from "./permissions";
import { transaction } from "./db";
import { audit } from "./entries";

export type ModuleHead = { id: string; name: string; email: string };
type Account = Actor & { disabled: boolean; activatedAt: Date | null };
type Settings = { revision: number; additional_emails: string[] };
const eligible = (user: Account, module: Module) => !user.disabled && Boolean(user.activatedAt) && roles.includes(user.role) && allowedStaffEmail(user.email) && hasModule(user, module);

export async function moduleConfiguration(db: PoolClient, module: Module) {
  const { rows: [settings] } = await db.query<Settings>("SELECT revision,additional_emails FROM studio_module_settings WHERE module=$1 FOR SHARE", [module]);
  if (!settings) throw new StudioError("Module settings are not available. Contact an administrator.", 503);
  const { rows } = await db.query<Account>(`SELECT u.id,u.name,u.email,u.role,u.modules,u.disabled,u."activatedAt" FROM studio_module_heads h JOIN "user" u ON u.id=h.user_id WHERE h.module=$1 ORDER BY lower(u.name),u.id`, [module]);
  return { ...settings, heads: rows.filter(user => eligible(user, module)).map(({ id, name, email }) => ({ id, name, email })) };
}

export async function proposalApprovalAccess(db: PoolClient, actor: Actor) {
  const { heads, revision } = await moduleConfiguration(db, "proposals");
  return { heads, revision, is_head: heads.some(head => head.id === actor.id) };
}

async function configurationView(db: PoolClient, module: Module) {
  const config = await moduleConfiguration(db, module);
  const { rows } = await db.query<Account>('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" ORDER BY lower(name),id');
  return { module, revision: config.revision, head_user_ids: config.heads.map(head => head.id), additional_emails: config.additional_emails, heads: config.heads, eligible_users: rows.filter(user => eligible(user, module)).map(({ id, name, email, role }) => ({ id, name, email, role })), can_manage: true };
}

export async function getModuleHeads(actor: Actor, module: Module) {
  return transaction(async db => {
    const current = await lockActor(db, actor);
    requireModule(current, module);
    if (!isAdmin(current)) throw new StudioError("Administrator access is required.", 403);
    return configurationView(db, module);
  });
}

const inputSchema = z.object({
  revision: z.number().int().positive(),
  head_user_ids: z.array(z.string().min(1).max(100)).max(30).refine(ids => new Set(ids).size === ids.length, "Choose each person once."),
  additional_emails: z.array(z.string().trim().email().max(254).transform(email => email.toLowerCase())).max(20),
}).strict();

export async function saveModuleHeads(actor: Actor, module: Module, body: unknown) {
  const input = inputSchema.parse(body);
  return transaction(async db => {
    // Same lock as account management: grants cannot change during validation.
    await db.query("SELECT pg_advisory_xact_lock(934876)");
    const current = await lockActor(db, actor);
    requireModule(current, module);
    if (!isAdmin(current)) throw new StudioError("Administrator access is required.", 403);
    const { rows: [settings] } = await db.query<Settings>("SELECT revision,additional_emails FROM studio_module_settings WHERE module=$1 FOR UPDATE", [module]);
    if (!settings || settings.revision !== input.revision) throw new StudioError("These settings changed. Reload them before saving.", 409);
    const { rows: users } = await db.query<Account>('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" WHERE id=ANY($1::text[])', [input.head_user_ids]);
    if (users.length !== input.head_user_ids.length || users.some(user => !eligible(user, module))) throw new StudioError("Choose active accounts with access to this module. Grant module access in Team & access first.", 422);
    const emails = [...new Set(input.additional_emails)];
    await db.query("DELETE FROM studio_module_heads WHERE module=$1", [module]);
    await db.query("INSERT INTO studio_module_heads(module,user_id) SELECT $1,unnest($2::text[])", [module, input.head_user_ids]);
    await db.query("UPDATE studio_module_settings SET additional_emails=$2,revision=revision+1,updated_by=$3,updated_at=now() WHERE module=$1", [module, emails, current.id]);
    await audit(db, current, "module.heads", module, { head_user_ids: input.head_user_ids, additional_emails: emails });
    return configurationView(db, module);
  });
}

export const moduleSchema = z.enum(modules);
