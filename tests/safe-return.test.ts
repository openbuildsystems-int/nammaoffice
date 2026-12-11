import test from "node:test";
import assert from "node:assert/strict";
import { adminAuthHref, proposalReturnTo, safeAdminReturnTo } from "../lib/studio/safe-return";

const id = "5b0842fa-8a3d-4d7a-b8c2-813ad2a76234";
const target = `/admin/proposals?proposal=${id}`;

test("review email destinations survive login and password recovery links", () => {
  assert.equal(proposalReturnTo(id), target);
  assert.equal(safeAdminReturnTo(target), target);
  for (const step of ["login", "forgot-password", "reset-password"] as const) {
    const link = new URL(adminAuthHref(step, target), "https://example.test");
    assert.equal(link.pathname, `/admin/${step}`);
    assert.equal(link.searchParams.get("returnTo"), target);
    assert.equal(safeAdminReturnTo(link.searchParams.get("returnTo")), target);
  }
});

test("untrusted return destinations cannot leave the allowlisted Studio pages", () => {
  for (const value of [
    undefined, null, [], [target], {}, 123,
    "https://evil.test/admin/proposals", "https://example.test/admin/proposals",
    "//evil.test/admin/proposals", "/\\evil.test/admin/proposals", "\\\\evil.test",
    "javascript:alert(1)", "data:text/html,test", " /admin/proposals",
    "/%2f%2fevil.test", "/admin%2fproposals", "/admin/users", "/admin/login", "/api/auth/sign-out",
    `${target}\n`, `${target}\r`, `${target}\t`, `/admin/${"x".repeat(600)}`,
  ]) assert.equal(safeAdminReturnTo(value), "/admin", String(value));
  assert.equal(adminAuthHref("login", "https://evil.test"), "/admin/login");
});

test("only a single valid proposal ID is carried through authentication", () => {
  for (const value of ["invalid", "../users", "https://evil.test", "javascript:alert(1)", [id], undefined]) assert.equal(proposalReturnTo(value), "/admin/proposals");
  for (const query of ["proposal=invalid", `proposal=${id}&proposal=${id}`, "proposal=%2f%2fevil.test", "proposal="]) assert.equal(safeAdminReturnTo(`/admin/proposals?${query}`), "/admin/proposals");
  assert.equal(safeAdminReturnTo(`${target}&next=https://evil.test#outside`), target);
  assert.equal(safeAdminReturnTo("/admin/proposals?next=https://evil.test"), "/admin/proposals");
});

test("ordinary sign-in keeps the permission-aware workspace entry destination", () => {
  assert.equal(safeAdminReturnTo(undefined), "/admin");
  assert.equal(safeAdminReturnTo("/admin?returnTo=https://evil.test"), "/admin");
  assert.equal(adminAuthHref("login", "/admin"), "/admin/login");
  assert.equal(adminAuthHref("forgot-password", "/admin"), "/admin/forgot-password");
});
