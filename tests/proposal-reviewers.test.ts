import assert from "node:assert/strict";
import { test } from "node:test";
import { canReviewProposal, effectiveProposalReviewers, type ProposalReviewerAccount } from "../lib/studio/proposal-reviewers";

const account = (id: string, role: ProposalReviewerAccount["role"] = "member"): ProposalReviewerAccount => ({
  id, name: id, email: `${id}@studio-test.local`, role, modules: ["proposals"], disabled: false, activatedAt: new Date(),
});
const authors = { created_by: "creator", generated_by: "generator" };

for (const role of ["admin", "super_admin"] as const) {
  for (const id of [authors.created_by, authors.generated_by]) test(`${role} ${id} may explicitly review its own work with or without a head assignment`, () => {
    assert.equal(canReviewProposal(account(id, role), authors, false), true);
    assert.equal(canReviewProposal(account(id, role), authors, true), true);
  });
  test(`unrelated ${role} still needs a head assignment`, () => {
    assert.equal(canReviewProposal(account("outsider", role), authors, false), false);
    assert.equal(canReviewProposal(account("outsider", role), authors, true), true);
  });
}
test("member creator and generator cannot self-review even when assigned as a head", () => {
  for (const id of [authors.created_by, authors.generated_by]) for (const assigned of [true, false]) assert.equal(canReviewProposal(account(id), authors, assigned), false);
  assert.equal(canReviewProposal(account("independent"), authors, true), true);
  assert.equal(canReviewProposal(account("independent"), authors, false), false);
});
test("effective reviewers include current admin authors and independent eligible heads only", () => {
  const users = [account("creator", "admin"), account("generator", "super_admin"), account("member-head"), account("unassigned", "admin")];
  assert.deepEqual(effectiveProposalReviewers(users, ["member-head"], authors).map(user => user.id), ["creator", "generator", "member-head"]);
  assert.deepEqual(effectiveProposalReviewers(users, [], authors).map(user => user.id), ["creator", "generator"]);
  assert.deepEqual(effectiveProposalReviewers([], ["removed"], authors), []);
});
test("disabled, unactivated, revoked and demoted accounts lose review rights", () => {
  for (const role of ["admin", "super_admin"] as const) {
    assert.equal(canReviewProposal({ ...account("creator", role), disabled: true }, authors, true), false);
    assert.equal(canReviewProposal({ ...account("creator", role), activatedAt: null }, authors, true), false);
  }
  assert.equal(canReviewProposal(account("creator", "member"), authors, true), false);
  assert.equal(canReviewProposal({ ...account("independent"), modules: [] }, authors, true), false);
  assert.equal(canReviewProposal({ ...account("creator", "admin"), modules: [] }, authors, true), false);
  assert.equal(canReviewProposal({ ...account("independent", "admin"), modules: [] }, authors, true), false);
  assert.equal(canReviewProposal({ ...account("creator"), role: "author" as ProposalReviewerAccount["role"] }, authors, true), false);
});
test("current staff-email eligibility also applies to administrator self-review", () => {
  const beforeEmails = process.env.CMS_ALLOWED_EMAILS, beforeDomain = process.env.CMS_GOOGLE_WORKSPACE_DOMAIN;
  try {
    process.env.CMS_ALLOWED_EMAILS = "allowed@studio-test.local";
    delete process.env.CMS_GOOGLE_WORKSPACE_DOMAIN;
    assert.equal(canReviewProposal(account("creator", "admin"), authors, false), false);
    assert.equal(canReviewProposal({ ...account("creator", "super_admin"), email: "allowed@studio-test.local" }, authors, false), true);
  } finally {
    if (beforeEmails === undefined) delete process.env.CMS_ALLOWED_EMAILS; else process.env.CMS_ALLOWED_EMAILS = beforeEmails;
    if (beforeDomain === undefined) delete process.env.CMS_GOOGLE_WORKSPACE_DOMAIN; else process.env.CMS_GOOGLE_WORKSPACE_DOMAIN = beforeDomain;
  }
});
