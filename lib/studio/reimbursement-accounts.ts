import type { PoolClient } from 'pg';
import { allowedStaffEmail } from './identity';
import { hasModule, roles } from './permissions';
import type { ReimbursementPerson } from './reimbursement-model';

export async function reimbursementPeople(db: PoolClient): Promise<ReimbursementPerson[]> {
  const { rows } = await db.query('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" ORDER BY lower(name),id');
  return rows.map(person => ({ id: person.id, name: person.name, email: person.email, active: !person.disabled && Boolean(person.activatedAt) && roles.includes(person.role) && allowedStaffEmail(person.email) && hasModule(person, 'reimbursements') }));
}
