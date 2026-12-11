import assert from 'node:assert/strict';
import { test } from 'node:test';
import { canReadReimbursement, reimbursementPermissions, parseRupees, rupeesInput, indiaToday, validExpenseDate, reimbursementReviewers, canEditReimbursement, independentApprovalPath, liveReimbursement, type Reimbursement } from '../lib/studio/reimbursement-model';
import { safeAdminReturnTo } from '../lib/studio/safe-return';

const r = { created_by: 'owner', status: 'pending_department', reviewer_ids: ['head','owner','second'], second_ids: ['second'], finance_ids: ['finance','owner'], department_approved_by: null } as Reimbursement;
const actor = (id: string, role: 'admin' | 'member' = 'member') => ({ id, role });
test('amounts retain paise exactly and reject ambiguous or non-positive inputs', () => {
  for (const [value, paise] of [['0.01',1],['1280.10',128010],['9999999999.99',999999999999],['10',1000]] as const) { assert.equal(parseRupees(value), paise); assert.equal(parseRupees(rupeesInput(paise)), paise); }
  for (const bad of ['0','0.00','-1','+1','1e2','1,000','1.234','NaN','Infinity','01','1.',' 1','10000000000']) assert.equal(parseRupees(bad), null, bad);
});
test('invoice dates use India calendar boundaries and reject impossible or future dates', () => {
  assert.equal(indiaToday(new Date('2026-10-15T19:00:00Z')), '2026-10-16');
  assert.equal(validExpenseDate('2024-02-29', '2026-10-16'), true);
  for (const bad of ['2025-02-29','2026-02-30','2026-10-17','1999-12-31','2026-1-01','2026-10-16T00:00:00Z']) assert.equal(validExpenseDate(bad, '2026-10-16'), false, bad);
});
test('default module access does not reveal unrelated claims or private drafts', () => {
  assert.equal(canReadReimbursement(actor('outsider'), r), false);
  assert.equal(canReadReimbursement(actor('head'), r), true);
  assert.equal(canReadReimbursement(actor('head'), { ...r, status: 'draft' }), false);
  assert.equal(canReadReimbursement(actor('owner'), { ...r, status: 'draft' }), true);
  assert.equal(canReadReimbursement(actor('admin','admin'), r), true);
  assert.equal(reimbursementPermissions(actor('admin','admin'), r).review, false);
});
test('requesters never approve themselves, and a first reviewer must leave an independent second reviewer', () => {
  assert.equal(reimbursementPermissions(actor('owner','admin'), r).review, false);
  assert.equal(reimbursementPermissions(actor('owner'), r).edit, true);
  assert.equal(reimbursementPermissions(actor('head'), r).review, true);
  assert.equal(reimbursementPermissions(actor('second'), r).review, false);
  const next = { ...r, status: 'pending_second' as const, department_approved_by: 'head', second_ids: ['head','second','owner'] };
  assert.equal(reimbursementPermissions(actor('head'), next).review, false);
  assert.equal(reimbursementPermissions(actor('second'), next).review, true);
  assert.equal(reimbursementPermissions(actor('owner'), next).edit, false);
});
test('payment only follows both approvals, edits reopen only after rejection, paid records cannot be changed', () => {
  assert.equal(reimbursementPermissions(actor('finance'), r).pay, false);
  assert.equal(reimbursementPermissions(actor('finance'), { ...r, status: 'ready_for_payment' }).pay, true);
  assert.equal(reimbursementPermissions(actor('owner','admin'), { ...r, status: 'ready_for_payment' }).pay, false);
  assert.equal(reimbursementPermissions(actor('owner'), { ...r, status: 'rejected' }).edit, true);
  for (const id of ['owner','head','second','finance']) {
    const permissions = reimbursementPermissions(actor(id), { ...r, status: 'paid' });
    assert.equal(permissions.edit || permissions.review || permissions.pay || permissions.withdraw, false);
  }
});
test('notification sign-in links retain only a valid reimbursement destination', () => {
  const id = '73cb7e18-bbfa-45ae-b9ac-18ae31839084';
  assert.equal(safeAdminReturnTo(`/admin/reimbursements?request=${id}`), `/admin/reimbursements?request=${id}`);
  assert.equal(safeAdminReturnTo(`/admin/reimbursements?request=${id}&request=bad`), '/admin/reimbursements');
  assert.equal(safeAdminReturnTo('/admin/reimbursements?request=https://evil.example'), '/admin/reimbursements');
});

test('three levels exclude previous approvers and require an independent path through all remaining heads', () => {
  const three = { ...r, approval_levels: [1,2,3] as const, reviewer_ids: ['head','second','vp'], second_ids: ['second'], third_ids: ['vp'] } as Reimbursement;
  assert.deepEqual(reimbursementReviewers(three), ['head']);
  assert.equal(canReadReimbursement(actor('vp'), three), true);
  const second = { ...three, status: 'pending_second' as const, department_approved_by: 'head', second_ids: ['head','second','vp'] };
  assert.deepEqual(reimbursementReviewers(second), ['second']);
  const third = { ...second, status: 'pending_third' as const, second_approved_by: 'second', third_ids: ['owner','head','second','vp'] };
  assert.deepEqual(reimbursementReviewers(third), ['vp']);
  assert.equal(reimbursementPermissions(actor('vp'), third).review, true);
  assert.equal(reimbursementPermissions(actor('owner'), third).edit, false);
  assert.equal(reimbursementPermissions(actor('finance'), third).pay, false);
});

test('Sales starts at L2 and Common starts at L3; editing locks only after their first required approval', () => {
  const sales = { ...r, approval_levels: [2,3], status: 'pending_second', department_approved_by: null, second_ids: ['second'], third_ids: ['vp'] } as Reimbursement;
  assert.deepEqual(reimbursementReviewers(sales), ['second']);
  assert.equal(canEditReimbursement(sales), true);
  assert.equal(canReadReimbursement(actor('head'), sales), false, 'A disabled level cannot grant access');
  assert.equal(canEditReimbursement({ ...sales, status: 'pending_third', second_approved_by: 'second' }), false);
  const common = { ...sales, approval_levels: [3], status: 'pending_third' } as Reimbursement;
  assert.deepEqual(reimbursementReviewers(common), ['vp']);
  assert.equal(reimbursementPermissions(actor('owner'), common).edit, true);
  assert.equal(reimbursementPermissions(actor('owner'), common).withdraw, true);
  assert.equal(canReadReimbursement(actor('second'), common), false);
  assert.equal(canEditReimbursement({ ...common, status: 'ready_for_payment', third_approved_by: 'vp' }), false);
});

test('overlapping teams are matched without greedy dead ends; disabled VP and requester-only paths are unusable', () => {
  assert.equal(independentApprovalPath([['a','b'],['a'],['c']]), true);
  assert.equal(independentApprovalPath([['a','b'],['a','b'],['a','b']]), false);
  assert.equal(independentApprovalPath([['a','b'],['a'],['c']], ['b']), false);
  const three = { ...r, approval_levels: [1,2,3], reviewer_ids: ['head'], second_ids: ['second'], third_ids: ['vp'] } as Reimbursement;
  const live = liveReimbursement(three, new Set(['head','second','finance']));
  assert.deepEqual(reimbursementReviewers(live), []);
  assert.deepEqual(reimbursementReviewers({ ...three, third_ids: ['owner'] }), []);
});
