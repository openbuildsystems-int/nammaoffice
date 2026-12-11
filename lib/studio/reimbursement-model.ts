import { isAdmin, type Role } from './permissions';

export const reimbursementStatuses = ['draft','pending_department','pending_second','pending_third','ready_for_payment','rejected','paid','withdrawn'] as const;
export type ReimbursementStatus = typeof reimbursementStatuses[number];
export const reimbursementStatusLabels: Record<ReimbursementStatus, string> = {
  draft: 'Draft', pending_department: 'Department review', pending_second: 'Second approval',
  pending_third: 'VP approval (L3)', ready_for_payment: 'Awaiting payment', rejected: 'Rejected', paid: 'Paid', withdrawn: 'Withdrawn',
};
export type ApprovalLevel = 1 | 2 | 3;
export const approvalStatuses = { 1: 'pending_department', 2: 'pending_second', 3: 'pending_third' } as const;
export const defaultApprovalLabels = ['Department review', 'Second approval', 'VP approval'];
export type ReimbursementRoute = {
  approval_levels?: ApprovalLevel[]; level_labels?: string[];
  reviewer_ids: string[]; second_ids: string[]; third_ids?: string[];
};
export type ReimbursementPerson = { id: string; name: string; email: string; active: boolean };
export type ReimbursementDepartment = ReimbursementRoute & { id: string; name: string; active: boolean };
export type ReimbursementSettings = { revision: number; finance_ids: string[]; departments: ReimbursementDepartment[]; people: ReimbursementPerson[] };
export type Reimbursement = ReimbursementRoute & {
  id: string; ref_no: string; created_by: string; creator_name: string; name: string; description: string;
  invoice_number: string; invoice_date: string; amount_paise: number; department_id: string; department_name: string;
  status: ReimbursementStatus; revision: number; reviewer_ids: string[]; second_ids: string[]; finance_ids: string[];
  department_approved_by: string | null; department_approved_at: string | null;
  second_approved_by: string | null; second_approved_at: string | null;
  third_approved_by?: string | null; third_approved_at?: string | null;
  invoice_file_id: string; receipt_file_id: string | null; payment_reference: string | null; payment_date: string | null;
  paid_by: string | null; paid_at: string | null; created_at: string; updated_at: string;
};
export type ReimbursementFile = { id: string; kind: 'invoice' | 'receipt'; filename: string; mime_type: string; size: number; created_at: string };
export type ReimbursementEvent = { id: string; revision: number; kind: string; note: string; actor_name: string; created_at: string; snapshot: Reimbursement };
export type ReimbursementDetail = Reimbursement & {
  files: ReimbursementFile[]; events: ReimbursementEvent[]; people: ReimbursementPerson[];
  permissions: ReturnType<typeof reimbursementPermissions>;
  notifications: { queued: number; sent: number; failed: number; cancelled: number };
};
export type ReimbursementBootstrap = { departments: { id: string; name: string; active: boolean; stages?: { level: ApprovalLevel; label: string; names: string[] }[] }[]; admin: boolean };
type Principal = { id: string; role: Role };

export function reimbursementStages(route: ReimbursementRoute) {
  return (route.approval_levels ?? [1, 2] as ApprovalLevel[]).map(level => ({
    level, label: route.level_labels?.[level - 1] || defaultApprovalLabels[level - 1],
    ids: level === 1 ? route.reviewer_ids : level === 2 ? route.second_ids : route.third_ids ?? [],
  }));
}
export function approvalDecision(r: Reimbursement, level: ApprovalLevel) {
  return level === 1 ? { by: r.department_approved_by, at: r.department_approved_at }
    : level === 2 ? { by: r.second_approved_by, at: r.second_approved_at }
    : { by: r.third_approved_by ?? null, at: r.third_approved_at ?? null };
}
export function pendingApproval(r: Pick<Reimbursement, 'status'>): ApprovalLevel | undefined {
  return r.status === 'pending_department' ? 1 : r.status === 'pending_second' ? 2 : r.status === 'pending_third' ? 3 : undefined;
}
export function canEditReimbursement(r: Reimbursement) {
  return ['draft', 'rejected'].includes(r.status) ||
    (pendingApproval(r) === reimbursementStages(r)[0]?.level && !reimbursementStages(r).some(s => approvalDecision(r, s.level).by));
}
// At most three stages. Explore alternate assignments so a decision cannot strand
// a later stage, even when the same people are nominated at several levels.
export function independentApprovalPath(groups: string[][], excluded: string[] = []): boolean {
  if (!groups.length) return true;
  const [first, ...remaining] = groups;
  return first.some(id => !excluded.includes(id) && independentApprovalPath(remaining, [...excluded, id]));
}
export function liveReimbursement(r: Reimbursement, active: Set<string>): Reimbursement {
  return { ...r, reviewer_ids: r.reviewer_ids.filter(id => active.has(id)), second_ids: r.second_ids.filter(id => active.has(id)), third_ids: (r.third_ids ?? []).filter(id => active.has(id)), finance_ids: r.finance_ids.filter(id => active.has(id)) };
}
export function canReadReimbursement(actor: Principal, r: Reimbursement) {
  if (actor.id === r.created_by || isAdmin(actor)) return true;
  if (r.status === 'draft' || r.status === 'withdrawn') return false;
  return [...reimbursementStages(r).flatMap(s => s.ids), ...r.finance_ids].includes(actor.id);
}
export function reimbursementReviewers(r: Reimbursement): string[] {
  if (r.status === 'ready_for_payment') return r.finance_ids.filter(id => id !== r.created_by);
  const level = pendingApproval(r), stages = reimbursementStages(r), stage = stages.find(s => s.level === level);
  if (!stage) return [];
  const excluded = [r.created_by, ...stages.map(s => approvalDecision(r, s.level).by).filter((id): id is string => !!id)];
  return stage.ids.filter(id => !excluded.includes(id) && independentApprovalPath(stages.filter(s => s.level > stage.level).map(s => s.ids), [...excluded, id]));
}
export function reimbursementPermissions(actor: Principal, r: Reimbursement) {
  const owner = actor.id === r.created_by, editable = canEditReimbursement(r);
  const assigned = reimbursementReviewers(r).includes(actor.id);
  return {
    edit: owner && editable, submit: owner && ['draft','rejected'].includes(r.status),
    withdraw: owner && editable,
    review: assigned && pendingApproval(r) !== undefined,
    pay: assigned && r.status === 'ready_for_payment',
    reroute: isAdmin(actor) && (pendingApproval(r) !== undefined || r.status === 'ready_for_payment'),
    comment: canReadReimbursement(actor, r) && !['draft','withdrawn'].includes(r.status),
  };
}
export function indiaToday(now = new Date()) { return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10); }
export function validExpenseDate(value: string, today = indiaToday()) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && value >= '2000-01-01' && value <= today && !Number.isNaN(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
}
export function parseRupees(value: string): number | null {
  if (!/^(0|[1-9]\d{0,9})(\.\d{1,2})?$/.test(value)) return null;
  const [whole, fraction = ''] = value.split('.');
  const paise = Number(whole) * 100 + Number(fraction.padEnd(2, '0'));
  return paise > 0 && paise <= 999999999999 ? paise : null;
}
export const rupeesInput = (paise: number) => `${Math.floor(paise / 100)}.${String(paise % 100).padStart(2, '0')}`;
export const reimbursementMoney = (paise: number) => new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 2 }).format(paise / 100);
