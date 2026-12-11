import { createHash } from 'node:crypto';
import { z } from 'zod';
import type { PoolClient } from 'pg';
import { StudioError, jsonBody, lockActor, requireModule, multipartBody, response, throttle, type Actor } from './access';
import { transaction } from './db';
import { isAdmin } from './permissions';
import { readReimbursementUpload, reimbursementFileLimit, type ReimbursementUpload } from './reimbursement-files';
import { reimbursementPeople } from './reimbursement-accounts';
import { enqueueReimbursementNotification, retryReimbursementNotifications } from './reimbursement-notifications';
import { canReadReimbursement, reimbursementPermissions, reimbursementStatuses, parseRupees, validExpenseDate, type Reimbursement, type ReimbursementDepartment, type ReimbursementSettings, indiaToday, approvalStatuses, defaultApprovalLabels, reimbursementStages, pendingApproval, approvalDecision, canEditReimbursement, independentApprovalPath, liveReimbursement, type ApprovalLevel } from './reimbursement-model';

const uuid = z.string().uuid();
const text = (max: number) => z.string().trim().min(1).max(max);
const userIds = z.array(text(128)).max(200).refine(ids => new Set(ids).size === ids.length, 'Choose each person only once.');
const date = z.string().refine(value => validExpenseDate(value), 'Choose a valid date from 2000 through today (India time).');
const recordSchema = z.object({
  request_id: uuid, revision: z.number().int().positive().optional(),
  name: text(160), description: text(5000), invoice_number: text(100), invoice_date: date,
  amount: z.string().refine(value => parseRupees(value) !== null, 'Enter a positive INR amount with at most two decimal places.'),
  department_id: uuid, submit: z.boolean().default(false),
}).strict();
const actionSchema = z.object({ request_id: uuid, revision: z.number().int().positive(), note: z.string().trim().max(4000).default(''), payment_reference: text(150).optional(), payment_date: date.optional(), amount: z.string().optional() }).strict();
const settingsSchema = z.object({ revision: z.number().int().positive(), finance_ids: userIds, departments: z.array(z.object({
  id: uuid, name: text(100), active: z.boolean(), reviewer_ids: userIds, second_ids: userIds, third_ids: userIds.default([]),
  approval_levels: z.array(z.union([z.literal(1),z.literal(2),z.literal(3)])).min(1).max(3).refine(levels => levels.every((level, i) => i === 0 || level > levels[i - 1]), 'Approval levels must be unique and in order.').default([1,2]),
  level_labels: z.array(text(100)).length(3).default(defaultApprovalLabels),
}).strict()).max(200) }).strict();
const columns = 'r.*,r.invoice_date::text AS invoice_date,r.payment_date::text AS payment_date';
const fingerprint = (action: string, body: unknown, file?: ReimbursementUpload | null) => createHash('sha256').update(JSON.stringify([action, body, file?.hash ?? null])).digest('hex');

async function load(db: PoolClient, id: string, actor: Actor, lock = false): Promise<Reimbursement> {
  const { rows: [r] } = await db.query<Reimbursement>(`SELECT ${columns} FROM studio_reimbursements r WHERE r.id=$1${lock ? ' FOR UPDATE' : ''}`, [id]);
  if (!r || !canReadReimbursement(actor, r)) throw new StudioError('Reimbursement not found.', 404);
  return r;
}
async function currentPermissions(db: PoolClient, r: Reimbursement, actor: Actor) {
  const active = new Set((await reimbursementPeople(db)).filter(p => p.active).map(p => p.id));
  return reimbursementPermissions(actor, liveReimbursement(r, active));
}
async function detail(db: PoolClient, r: Reimbursement, actor: Actor) {
  const { rows: files } = await db.query('SELECT id,kind,filename,mime_type,octet_length(data) AS size,created_at FROM studio_reimbursement_files WHERE reimbursement_id=$1 ORDER BY created_at,id', [r.id]);
  const { rows: events } = await db.query('SELECT id,revision,kind,note,actor_name,snapshot,created_at FROM studio_reimbursement_events WHERE reimbursement_id=$1 ORDER BY created_at,id', [r.id]);
  const { rows: [notifications] } = await db.query(`SELECT count(*) FILTER(WHERE status IN ('queued','sending'))::int AS queued,count(*) FILTER(WHERE status='sent')::int AS sent,count(*) FILTER(WHERE status='failed')::int AS failed,count(*) FILTER(WHERE status='cancelled')::int AS cancelled FROM studio_reimbursement_notifications WHERE reimbursement_id=$1`, [r.id]);
  const ids = new Set([r.created_by, ...reimbursementStages(r).flatMap(s => s.ids), ...r.finance_ids, r.department_approved_by, r.second_approved_by, r.third_approved_by, r.paid_by]);
  return { ...r, files, events, notifications, people: (await reimbursementPeople(db)).filter(p => ids.has(p.id)), permissions: await currentPermissions(db, r, actor) };
}
async function settings(db: PoolClient): Promise<ReimbursementSettings> {
  const { rows: [config] } = await db.query('SELECT revision,finance_ids FROM studio_reimbursement_settings WHERE singleton');
  const { rows: departments } = await db.query<ReimbursementDepartment>('SELECT * FROM studio_reimbursement_departments ORDER BY lower(name),id');
  return { ...config, departments, people: await reimbursementPeople(db) };
}
async function department(db: PoolClient, id: string, allowInactive = false) {
  const { rows: [d] } = await db.query<ReimbursementDepartment>('SELECT * FROM studio_reimbursement_departments WHERE id=$1', [id]);
  if (!d || (!d.active && !allowInactive)) throw new StudioError('Choose an active department. Ask an administrator to configure departments if none are available.', 422);
  return d;
}
async function routing(db: PoolClient, d: ReimbursementDepartment, r: Pick<Reimbursement, 'created_by'>) {
  const config = await settings(db), active = new Set(config.people.filter(p => p.active).map(p => p.id));
  const live = (ids: string[]) => ids.filter(id => active.has(id) && id !== r.created_by);
  return { approval_levels: d.approval_levels ?? [1,2] as ApprovalLevel[], level_labels: d.level_labels ?? defaultApprovalLabels,
    reviewer_ids: live(d.reviewer_ids), second_ids: live(d.second_ids), third_ids: live(d.third_ids ?? []), finance_ids: live(config.finance_ids) };
}
function validateRoute(r: Reimbursement) {
  const stages = reimbursementStages(r), level = pendingApproval(r);
  const excluded = [r.created_by, ...stages.map(s => approvalDecision(r, s.level).by).filter((id): id is string => !!id)];
  if (level && !independentApprovalPath(stages.filter(s => s.level >= level).map(s => s.ids), excluded)) throw new StudioError('Every remaining approval level needs a different active reviewer with Reimbursements access, other than the requester. Ask an administrator to assign or reassign the missing heads.', 409);
  if (!r.finance_ids.some(id => id !== r.created_by)) throw new StudioError('An active finance person with Reimbursements access, other than the requester, must be assigned in reimbursement settings.', 409);
}
async function saveFile(db: PoolClient, rId: string, actor: Actor, kind: 'invoice' | 'receipt', file: ReimbursementUpload) {
  await db.query('INSERT INTO studio_reimbursement_files(id,reimbursement_id,kind,filename,mime_type,data,sha256,uploaded_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8)', [file.id, rId, kind, file.filename, file.mime, file.data, file.hash, actor.id]);
}
async function replay(db: PoolClient, rId: string, actor: Actor, key: string, hash: string) {
  const { rows: [event] } = await db.query('SELECT reimbursement_id,actor_id,fingerprint FROM studio_reimbursement_events WHERE request_id=$1', [key]);
  if (!event) return false;
  if (event.reimbursement_id !== rId || event.actor_id !== actor.id || event.fingerprint !== hash) throw new StudioError('This request was already used for different information. Reload before trying again.', 409);
  return true;
}
async function event(db: PoolClient, r: Reimbursement, actor: Actor, kind: string, key: string, hash: string, note = '') {
  const { rows: [e] } = await db.query('INSERT INTO studio_reimbursement_events(reimbursement_id,request_id,fingerprint,revision,kind,note,actor_id,actor_name,snapshot) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING id', [r.id, key, hash, r.revision, kind, note, actor.id, actor.name, JSON.stringify(r)]);
  await db.query('INSERT INTO studio_audit(actor_id,action,entity_id,detail) VALUES($1,$2,$3,$4)', [actor.id, `reimbursement.${kind}`, r.id, JSON.stringify({ ref: r.ref_no, revision: r.revision, status: r.status })]);
  await enqueueReimbursementNotification(db, r, actor, e.id, kind, note);
}
function checkVersion(r: Reimbursement, revision?: number) {
  if (revision !== r.revision) throw new StudioError('This reimbursement changed while you were viewing it. Reload and review the latest information before trying again.', 409);
}
async function mutation<T>(actor: Actor, work: (db: PoolClient, actor: Actor) => Promise<T>) {
  return transaction(async db => {
    // Same lock as team access changes. Decisions, settings and role revocations
    // have a single order, including concurrent first/second/payment decisions.
    await db.query('SELECT pg_advisory_xact_lock(934876)');
    const current = await lockActor(db, actor);
    requireModule(current, 'reimbursements');
    return work(db, current);
  });
}
async function uploadForm(request: Request) {
  const form = await multipartBody(request, reimbursementFileLimit + 64 * 1024);
  if (form.getAll('file').length > 1 || form.getAll('data').length !== 1 || [...form.keys()].some(key => !['data','file'].includes(key))) throw new StudioError('Send one document and the reimbursement information.', 422);
  let data: unknown;
  try { data = JSON.parse(String(form.get('data'))); } catch { throw new StudioError('The reimbursement information could not be read.', 422); }
  return { data, file: await readReimbursementUpload(form.get('file')) };
}

async function saveRequest(request: Request, actor: Actor, id?: string) {
  const { data, file } = await uploadForm(request), body = recordSchema.parse(data);
  const rId = id ?? body.request_id, hash = fingerprint(id ? 'edit' : 'create', body, file);
  return mutation(actor, async (db, actor) => {
    if (await replay(db, rId, actor, body.request_id, hash)) return response(await detail(db, await load(db, rId, actor), actor));
    const old = id ? await load(db, id, actor, true) : null;
    if (old) {
      if (old.created_by !== actor.id || !canEditReimbursement(old)) throw new StudioError('Only the requester can edit, before the first approval or after rejection.', 403);
      checkVersion(old, body.revision);
    }
    if (!old && !file) throw new StudioError('Upload the invoice before saving or submitting.', 422);
    const wasPending = old && pendingApproval(old) !== undefined, pending = body.submit || wasPending;
    const d = await department(db, body.department_id, Boolean(wasPending && old.department_id === body.department_id));
    // Editing invoice facts does not silently adopt a later settings change.
    const route = wasPending && old.department_id === d.id ? { approval_levels: old.approval_levels!, level_labels: old.level_labels!, reviewer_ids: old.reviewer_ids, second_ids: old.second_ids, third_ids: old.third_ids ?? [], finance_ids: old.finance_ids } : await routing(db, d, { created_by: actor.id });
    const status = pending ? approvalStatuses[route.approval_levels[0]] : old?.status === 'rejected' ? 'rejected' : 'draft';
    if (pending) {
      const active = new Set((await reimbursementPeople(db)).filter(p => p.active).map(p => p.id));
      validateRoute(liveReimbursement({ ...route, created_by: actor.id, status, department_approved_by: null, second_approved_by: null, third_approved_by: null } as Reimbursement, active));
    }
    if (file) await saveFile(db, rId, actor, 'invoice', file);
    const values = [rId, actor.id, actor.name, body.name, body.description, body.invoice_number, body.invoice_number.normalize('NFKC').trim().toLowerCase().replace(/\s+/g, ' '), body.invoice_date, parseRupees(body.amount), d.id, d.name, status, file?.id ?? old!.invoice_file_id, route.reviewer_ids, route.second_ids, route.finance_ids, route.third_ids, route.approval_levels, route.level_labels];
    try {
      if (!old) await db.query(`INSERT INTO studio_reimbursements(id,created_by,creator_name,name,description,invoice_number,invoice_key,invoice_date,amount_paise,department_id,department_name,status,invoice_file_id,reviewer_ids,second_ids,finance_ids,third_ids,approval_levels,level_labels) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19)`, values);
      else await db.query(`UPDATE studio_reimbursements SET name=$4,description=$5,invoice_number=$6,invoice_key=$7,invoice_date=$8,amount_paise=$9,department_id=$10,department_name=$11,status=$12,invoice_file_id=$13,reviewer_ids=$14,second_ids=$15,finance_ids=$16,third_ids=$17,approval_levels=$18,level_labels=$19,department_approved_by=NULL,department_approved_at=NULL,second_approved_by=NULL,second_approved_at=NULL,third_approved_by=NULL,third_approved_at=NULL,revision=revision+1,updated_at=now() WHERE id=$1 AND created_by=$2 AND $3::text IS NOT NULL`, values);
    } catch (error) {
      if ((error as { constraint?: string }).constraint === 'studio_reimbursement_invoice_unique') throw new StudioError('You already have a reimbursement with this invoice number and date. Edit that request, or withdraw an incorrect draft first.', 409);
      throw error;
    }
    const r = await load(db, rId, actor);
    await event(db, r, actor, pending ? wasPending ? 'updated' : 'submitted' : old ? 'updated' : 'created', body.request_id, hash);
    return response(await detail(db, r, actor), old ? 200 : 201);
  });
}

async function act(request: Request, actor: Actor, id: string, action: string) {
  const upload = action === 'pay' ? await uploadForm(request) : { data: await jsonBody(request), file: null };
  const body = actionSchema.parse(upload.data), hash = fingerprint(action, body, upload.file);
  return mutation(actor, async (db, actor) => {
    const r = await load(db, id, actor, true);
    if (await replay(db, id, actor, body.request_id, hash)) return response(await detail(db, r, actor));
    checkVersion(r, body.revision);
    const permissions = await currentPermissions(db, r, actor);
    let kind: string = action;
    if (action === 'comment') {
      if (!permissions.comment) throw new StudioError('Comments are available to the requester and assigned teams on submitted requests.', 403);
      if (!body.note) throw new StudioError('Write a comment before posting.', 422);
    } else if (action === 'submit') {
      if (!permissions.submit) throw new StudioError('Only the requester can submit a draft or rejected reimbursement.', 403);
      const d = await department(db, r.department_id), route = await routing(db, d, r), status = approvalStatuses[route.approval_levels[0]];
      validateRoute({ ...r, ...route, status, department_approved_by: null, second_approved_by: null, third_approved_by: null });
      await db.query(`UPDATE studio_reimbursements SET status=$6,department_name=$2,reviewer_ids=$3,second_ids=$4,finance_ids=$5,third_ids=$7,approval_levels=$8,level_labels=$9,department_approved_by=NULL,department_approved_at=NULL,second_approved_by=NULL,second_approved_at=NULL,third_approved_by=NULL,third_approved_at=NULL WHERE id=$1`, [id, d.name, route.reviewer_ids, route.second_ids, route.finance_ids, status, route.third_ids, route.approval_levels, route.level_labels]);
      kind = 'submitted';
    } else if (action === 'approve' || action === 'reject') {
      if (!permissions.review) throw new StudioError('Only an active assigned reviewer can decide at this stage. Every approval must be by a different person, and requesters cannot approve their own claims.', 403);
      if (action === 'reject') {
        if (!body.note) throw new StudioError('Explain why this reimbursement is rejected.', 422);
        await db.query("UPDATE studio_reimbursements SET status='rejected' WHERE id=$1", [id]);
        kind = 'rejected';
      } else {
        // A next stage must be usable before recording an irrevocable approval.
        const active = new Set((await reimbursementPeople(db)).filter(p => p.active).map(p => p.id));
        validateRoute(liveReimbursement(r, active));
        const level = pendingApproval(r)!, next = reimbursementStages(r).find(s => s.level > level);
        const column = level === 1 ? 'department' : level === 2 ? 'second' : 'third';
        await db.query(`UPDATE studio_reimbursements SET status=$3,${column}_approved_by=$2,${column}_approved_at=now() WHERE id=$1`, [id, actor.id, next ? approvalStatuses[next.level] : 'ready_for_payment']);
        kind = `${column}_approved`;
      }
    } else if (action === 'pay') {
      if (!permissions.pay) throw new StudioError('Only assigned finance staff can record payment after all required approvals. Requesters cannot mark their own claims paid.', 403);
      if (!upload.file || !body.payment_reference || !body.payment_date) throw new StudioError('Upload the transfer receipt and enter its date and transaction reference.', 422);
      if (!body.amount || parseRupees(body.amount) !== r.amount_paise) throw new StudioError('The transferred amount must match the approved reimbursement amount.', 422);
      if (body.payment_date < r.invoice_date) throw new StudioError('The transfer date cannot be before the invoice date.', 422);
      const finalApproval = approvalDecision(r, reimbursementStages(r).at(-1)!.level);
      if (!finalApproval.at || body.payment_date < indiaToday(new Date(finalApproval.at))) throw new StudioError('The transfer date cannot be before final approval.', 422);
      await saveFile(db, id, actor, 'receipt', upload.file);
      await db.query("UPDATE studio_reimbursements SET status='paid',receipt_file_id=$2,payment_reference=$3,payment_date=$4,paid_by=$5,paid_at=now() WHERE id=$1", [id, upload.file.id, body.payment_reference, body.payment_date, actor.id]);
      kind = 'paid';
    } else if (action === 'withdraw') {
      if (!permissions.withdraw) throw new StudioError('Only the requester can withdraw before department approval or after rejection.', 403);
      await db.query("UPDATE studio_reimbursements SET status='withdrawn' WHERE id=$1", [id]);
      kind = 'withdrawn';
    } else if (action === 'reroute') {
      if (!permissions.reroute) throw new StudioError('Only administrators can reassign a pending reimbursement.', 403);
      if (!body.note) throw new StudioError('Explain why this request needs to be reassigned.', 422);
      const { rows: [d] } = await db.query<ReimbursementDepartment>('SELECT * FROM studio_reimbursement_departments WHERE id=$1', [r.department_id]);
      const route = await routing(db, d, r), level = pendingApproval(r);
      // Keep the submitted levels and completed decisions. Only people at pending
      // stages change, including recovery when a department has been deactivated.
      const next = { ...r, reviewer_ids: level && level <= 1 ? route.reviewer_ids : r.reviewer_ids, second_ids: level && level <= 2 ? route.second_ids : r.second_ids, third_ids: level && level <= 3 ? route.third_ids : r.third_ids, finance_ids: route.finance_ids };
      validateRoute(next);
      await db.query('UPDATE studio_reimbursements SET reviewer_ids=$2,second_ids=$3,finance_ids=$4,third_ids=$5 WHERE id=$1', [id, next.reviewer_ids, next.second_ids, next.finance_ids, next.third_ids]);
      kind = 'reassigned';
    } else if (action === 'retry-mail') {
      if (!isAdmin(actor)) throw new StudioError('Administrator access is required.', 403);
      await retryReimbursementNotifications(db, id);
      kind = 'mail_retried';
    } else throw new StudioError('Action not found.', 404);
    if (!['comment','retry-mail'].includes(action)) await db.query('UPDATE studio_reimbursements SET revision=revision+1,updated_at=now() WHERE id=$1', [id]);
    const updated = await load(db, id, actor);
    await event(db, updated, actor, kind, body.request_id, hash, body.note);
    return response(await detail(db, updated, actor));
  });
}

async function saveSettings(request: Request, actor: Actor) {
  const body = settingsSchema.parse(await jsonBody(request));
  return mutation(actor, async (db, actor) => {
    if (!isAdmin(actor)) throw new StudioError('Administrator access is required.', 403);
    const old = await settings(db);
    if (body.revision !== old.revision) throw new StudioError('Reimbursement settings changed. Reload before saving.', 409);
    if (old.departments.some(d => !body.departments.some(next => next.id === d.id))) throw new StudioError('Deactivate departments instead of deleting their history.', 422);
    if (new Set(body.departments.map(d => d.id)).size !== body.departments.length || new Set(body.departments.map(d => d.name.toLowerCase())).size !== body.departments.length) throw new StudioError('Department names must be unique.', 422);
    const active = new Set(old.people.filter(p => p.active).map(p => p.id));
    const assignments = [...body.finance_ids, ...body.departments.filter(d => d.active).flatMap(d => reimbursementStages(d).flatMap(s => s.ids))];
    if (assignments.some(id => !active.has(id))) throw new StudioError('Choose active staff who have accepted their invitations. Remove unavailable people from active assignments.', 422);
    for (const d of body.departments.filter(d => d.active)) {
      if (!independentApprovalPath(reimbursementStages(d).map(s => s.ids)) || !body.finance_ids.length) throw new StudioError(`${d.name} needs a different active reviewer at every enabled approval level and a finance team. Keep the department inactive until it is ready.`, 422);
    }
    await db.query('UPDATE studio_reimbursement_settings SET finance_ids=$1,revision=revision+1,updated_at=now(),updated_by=$2 WHERE singleton', [body.finance_ids, actor.id]);
    for (const d of body.departments) await db.query('INSERT INTO studio_reimbursement_departments(id,name,active,reviewer_ids,second_ids,third_ids,approval_levels,level_labels) VALUES($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET name=EXCLUDED.name,active=EXCLUDED.active,reviewer_ids=EXCLUDED.reviewer_ids,second_ids=EXCLUDED.second_ids,third_ids=EXCLUDED.third_ids,approval_levels=EXCLUDED.approval_levels,level_labels=EXCLUDED.level_labels', [d.id, d.name, d.active, d.reviewer_ids, d.second_ids, d.third_ids, d.approval_levels, d.level_labels]);
    await db.query('INSERT INTO studio_audit(actor_id,action,entity_id,detail) VALUES($1,$2,$3,$4)', [actor.id, 'reimbursement.settings', 'reimbursements', JSON.stringify({ before: { revision: old.revision, finance_ids: old.finance_ids, departments: old.departments }, after: body })]);
    return response(await settings(db));
  });
}

export async function reimbursementsRequest(request: Request, actor: Actor, path: string[]) {
  requireModule(actor, 'reimbursements');
  const method = request.method;
  if (method !== 'GET') await throttle(`reimbursements:${actor.id}`, 60);
  if (path.length === 1 && path[0] === 'settings' && method === 'PUT') return saveSettings(request, actor);
  if (!path.length && method === 'POST') return saveRequest(request, actor);
  if (path.length && !['bootstrap','settings'].includes(path[0]) && !uuid.safeParse(path[0]).success) throw new StudioError('Reimbursement not found.', 404);
  if (path.length === 1 && method === 'PUT') return saveRequest(request, actor, path[0]);
  if (path.length === 2 && method === 'POST') return act(request, actor, path[0], path[1]);
  if (method !== 'GET') throw new StudioError('Action not found.', 404);
  return transaction(async db => {
    actor = await lockActor(db, actor);
    requireModule(actor, 'reimbursements');
    if (path.length === 1 && path[0] === 'bootstrap') {
      const config = await settings(db);
      const departments = config.departments.map(d => ({ id: d.id, name: d.name, active: d.active, stages: reimbursementStages(d).map(s => ({ level: s.level, label: s.label, names: s.ids.map(id => config.people.find(p => p.id === id)).filter(p => p?.active).map(p => p!.name) })) }));
      return response({ departments, admin: isAdmin(actor) });
    }
    if (path.length === 1 && path[0] === 'settings') {
      if (!isAdmin(actor)) throw new StudioError('Administrator access is required.', 403);
      return response(await settings(db));
    }
    if (!path.length) {
      const url = new URL(request.url), view = z.enum(['mine','review','all']).parse(url.searchParams.get('view') ?? 'mine');
      const status = url.searchParams.get('status') ? z.enum(reimbursementStatuses).parse(url.searchParams.get('status')) : null;
      const search = (url.searchParams.get('q') ?? '').trim().slice(0, 160).replace(/[\\%_]/g, '\\$&');
      const page = z.coerce.number().int().min(1).max(100000).parse(url.searchParams.get('page') ?? 1);
      const where = `($2::boolean OR r.created_by=$1 OR (r.status NOT IN ('draft','withdrawn') AND ((1=ANY(r.approval_levels) AND $1=ANY(r.reviewer_ids)) OR (2=ANY(r.approval_levels) AND $1=ANY(r.second_ids)) OR (3=ANY(r.approval_levels) AND $1=ANY(r.third_ids)) OR $1=ANY(r.finance_ids))))
        AND ($3='all' OR ($3='mine' AND r.created_by=$1) OR ($3='review' AND r.created_by<>$1 AND ((r.status='pending_department' AND $1=ANY(r.reviewer_ids)) OR (r.status='pending_second' AND $1=ANY(r.second_ids) AND r.department_approved_by IS DISTINCT FROM $1) OR (r.status='pending_third' AND $1=ANY(r.third_ids) AND r.department_approved_by IS DISTINCT FROM $1 AND r.second_approved_by IS DISTINCT FROM $1) OR (r.status='ready_for_payment' AND $1=ANY(r.finance_ids)))))
        AND ($4::text IS NULL OR r.status=$4) AND ($5='' OR r.ref_no ILIKE '%' || $5 || '%' OR r.name ILIKE '%' || $5 || '%' OR r.invoice_number ILIKE '%' || $5 || '%' OR r.creator_name ILIKE '%' || $5 || '%')`;
      const args = [actor.id, isAdmin(actor), view, status, search];
      if (view === 'review') {
        // The action queue follows the same independent-reviewer checks as the
        // decision endpoint, including disabled people and overlapping teams.
        const active = new Set((await reimbursementPeople(db)).filter(p => p.active).map(p => p.id));
        const { rows } = await db.query<Reimbursement>(`SELECT ${columns} FROM studio_reimbursements r WHERE ${where} ORDER BY r.updated_at DESC,r.id`, args);
        const actionable = rows.filter(r => { const p = reimbursementPermissions(actor, liveReimbursement(r, active)); return p.review || p.pay; });
        return response({ items: actionable.slice((page - 1) * 50, page * 50).map(({ id, ref_no, name, creator_name, created_by, department_name, amount_paise, status, revision, invoice_number, invoice_date, updated_at }) => ({ id, ref_no, name, creator_name, created_by, department_name, amount_paise, status, revision, invoice_number, invoice_date, updated_at })), total: actionable.length, page });
      }
      const { rows: [count] } = await db.query(`SELECT count(*)::int AS total FROM studio_reimbursements r WHERE ${where}`, args);
      const { rows: items } = await db.query(`SELECT r.id,r.ref_no,r.name,r.creator_name,r.created_by,r.department_name,r.amount_paise,r.status,r.revision,r.invoice_number,r.invoice_date::text AS invoice_date,r.updated_at FROM studio_reimbursements r WHERE ${where} ORDER BY r.updated_at DESC,r.id LIMIT 50 OFFSET $6`, [...args, (page - 1) * 50]);
      return response({ items, total: count.total, page });
    }
    const r = await load(db, path[0], actor);
    if (path.length === 1) return response(await detail(db, r, actor));
    if (path.length === 3 && path[1] === 'files' && uuid.safeParse(path[2]).success) {
      const { rows: [file] } = await db.query('SELECT filename,mime_type,data FROM studio_reimbursement_files WHERE reimbursement_id=$1 AND id=$2', [r.id, path[2]]);
      if (!file) throw new StudioError('Document not found.', 404);
      return new Response(new Uint8Array(file.data), { headers: { 'Content-Type': file.mime_type, 'Content-Length': String(file.data.length), 'Content-Disposition': `attachment; filename="document.${file.filename.split('.').at(-1)}"; filename*=UTF-8''${encodeURIComponent(file.filename).replace(/['()*]/g, character => `%${character.charCodeAt(0).toString(16)}`)}`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" } });
    }
    throw new StudioError('Action not found.', 404);
  });
}
