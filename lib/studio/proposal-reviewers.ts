import type { PoolClient } from "pg";
import type { Actor } from "./access";
import { allowedStaffEmail } from "./identity";
import { hasModule, isAdmin, roles } from "./permissions";

export type ProposalReviewerAccount = Actor & { disabled: boolean; activatedAt: Date | null };
export type ProposalAuthors = { created_by: string; generated_by: string };
export const eligibleProposalAccount = (user: ProposalReviewerAccount) =>
  !user.disabled && Boolean(user.activatedAt) && roles.includes(user.role) && allowedStaffEmail(user.email) && hasModule(user, "proposals");

/** Staff need an independent head. Administrators may explicitly review their
 * own work; unrelated administrators still need a module-head assignment. */
export function canReviewProposal(user: ProposalReviewerAccount, authors: ProposalAuthors, assignedHead: boolean) {
  if (!eligibleProposalAccount(user)) return false;
  const own = user.id === authors.created_by || user.id === authors.generated_by;
  return own ? isAdmin(user) : assignedHead;
}

export function effectiveProposalReviewers(users: ProposalReviewerAccount[], headIds: readonly string[], authors: ProposalAuthors) {
  const heads = new Set(headIds);
  return users.filter(user => canReviewProposal(user, authors, heads.has(user.id)));
}

/** Always reload live accounts: historical identities cannot grant review rights. */
export async function proposalReviewers(db: Pick<PoolClient, "query">, authors: ProposalAuthors, headIds: readonly string[]) {
  const ids = [...new Set([...headIds, authors.created_by, authors.generated_by])];
  const { rows } = await db.query<ProposalReviewerAccount>('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" WHERE id=ANY($1::text[]) ORDER BY lower(name),id', [ids]);
  return effectiveProposalReviewers(rows, headIds, authors).map(({ id, name, email }) => ({ id, name, email }));
}
