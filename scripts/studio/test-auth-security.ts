import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

// Exercises real authentication/session boundaries without sending external mail.
// The shared verification database is disposable and must be used exclusively.
const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(config.databaseURL), base = new URL(config.baseURL);
if (!["localhost", "127.0.0.1"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_") || !["localhost", "127.0.0.1"].includes(base.hostname)) throw new Error("Isolated local verification database and server required.");
const db = new Pool({ connectionString: config.databaseURL });
let checks = 0;
function eq(actual: unknown, expected: unknown, label: string) { assert.equal(actual, expected, label); checks++; }
function check(value: unknown, label: string) { assert(value, label); checks++; }
class Client {
  jar = new Map<string, string>();
  async call(route: string, method = "GET", body?: unknown, headers: Record<string, string> = {}) {
    const response = await fetch(config.baseURL + route, { method, redirect: "manual", headers: { origin: config.baseURL, cookie: [...this.jar].map(([key, value]) => `${key}=${value}`).join("; "), "content-type": "application/json", ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
    for (const cookie of response.headers.getSetCookie()) {
      const [pair] = cookie.split(";"), separator = pair.indexOf("="), key = pair.slice(0, separator);
      if (/max-age=0/i.test(cookie)) this.jar.delete(key); else this.jar.set(key, pair.slice(separator + 1));
    }
    return response;
  }
  async login(role: string) {
    const result = await this.call("/api/auth/sign-in/email", "POST", config.users[role]);
    eq(result.status, 200, `${role} login`);
    return result;
  }
}
const resetLimits = () => db.query('DELETE FROM "rateLimit"');
const first = new Client(), second = new Client(), admin = new Client(), manager = new Client(), anonymous = new Client();
const userId = config.users.member2.id;
const { rows: [original] } = await db.query('SELECT disabled FROM "user" WHERE id=$1', [userId]);

try {
  await resetLimits();
  const login = await first.login("member2");
  const cookies = login.headers.getSetCookie().filter(value => value.includes("session_token="));
  eq(cookies.length, 1, "Login sets one signed session cookie");
  check(/httponly/i.test(cookies[0]) && /samesite=lax/i.test(cookies[0]), "Session cookie is HTTP-only and SameSite=Lax");
  await second.login("member2"); await admin.login("admin"); await manager.login("manager");
  const status = await admin.call("/api/studio/status");
  eq((await status.json()).localMail, true, "Verification uses only local email delivery");
  const user = await first.call("/api/studio/session");
  eq(user.status, 200, "Signed-in session is accepted");
  check(user.headers.get("cache-control")?.includes("no-store"), "Private session response cannot be cached");

  const outsider = new Client();
  outsider.jar = new Map(first.jar);
  for (const [key, value] of outsider.jar) if (key.includes("session_token")) outsider.jar.set(key, value.slice(0, -1) + (value.endsWith("a") ? "b" : "a"));
  eq((await outsider.call("/api/studio/session")).status, 401, "Tampered session signature is rejected");
  eq((await anonymous.call("/api/auth/list-sessions")).status, 401, "Anonymous session enumeration is rejected");

  const sessions = await (await first.call("/api/auth/list-sessions")).json() as { userId: string; token: string }[];
  check(sessions.length >= 2 && sessions.every(session => session.userId === userId), "Session list contains only the current account");
  const adminSession = await (await admin.call("/api/auth/get-session")).json();
  eq((await first.call("/api/auth/revoke-session", "POST", { token: adminSession.session.token })).status, 200, "Unknown session revocation has a generic response");
  eq((await admin.call("/api/studio/session")).status, 200, "Staff cannot revoke another account's session");
  eq((await first.call("/api/auth/revoke-other-sessions", "POST", {})).status, 200, "Revoke other sessions succeeds");
  eq((await first.call("/api/studio/session")).status, 200, "Current session survives revocation");
  eq((await second.call("/api/studio/session")).status, 401, "Other session is immediately invalidated");

  await db.query('UPDATE "user" SET disabled=true WHERE id=$1', [userId]);
  eq((await first.call("/api/studio/session")).status, 401, "Database-disabled account is denied even if its session row remains");
  await db.query('UPDATE "user" SET disabled=$2 WHERE id=$1', [userId, original.disabled]);
  const active = await (await first.call("/api/auth/get-session")).json();
  await db.query('UPDATE "session" SET "expiresAt"=now()-interval \'1 second\' WHERE token=$1', [active.session.token]);
  eq((await first.call("/api/studio/session")).status, 401, "Expired session is rejected without relying on the browser cookie expiry");
  eq((await first.call("/admin/proposals")).headers.get("location")?.startsWith("/admin/login"), true, "Expired page session returns to sign in");

  const unsafeOrigins: Record<string, string>[] = [{ origin: "https://attacker.invalid" }, { origin: "" }, { origin: config.baseURL, "sec-fetch-site": "cross-site" }];
  for (const headers of unsafeOrigins) {
    eq((await admin.call("/api/studio/users", "PATCH", { id: userId, action: "revoke" }, headers)).status, 403, "Staff mutations reject cross-site or missing-origin requests");
  }
  eq((await admin.call("/api/auth/sign-out", "POST", {}, { origin: "https://attacker.invalid" })).status, 403, "Cross-origin sign-out is rejected");
  eq((await admin.call("/api/studio/session")).status, 200, "Rejected cross-origin request preserves the valid session");
  eq((await anonymous.call("/api/auth/sign-in/email", "POST", config.users.member2, { origin: "https://attacker.invalid", "sec-fetch-site": "cross-site", "sec-fetch-mode": "navigate" })).status, 403, "Cross-site login navigation is rejected");

  for (const role of ["admin", "super_admin"]) {
    eq((await manager.call("/api/studio/users", "POST", { name: "Denied role escalation", email: `denied-${randomUUID()}@studio-test.local`, role })).status, 403, `Admin cannot invite ${role}`);
    eq((await manager.call("/api/studio/users", "PATCH", { id: userId, action: "role", role })).status, 403, `Admin cannot promote staff to ${role}`);
  }
  for (const action of ["disable", "revoke", "reset", "resend"]) eq((await manager.call("/api/studio/users", "PATCH", { id: config.users.admin.id, action })).status, 403, `Admin cannot ${action} a super admin`);
  eq((await manager.call("/api/studio/users")).status, 403, "Only super admin can view or manage team access");

  await resetLimits();
  for (const callbackURL of ["https://attacker.invalid/reset", "//attacker.invalid/reset", "/\\attacker.invalid/reset"]) {
    eq((await anonymous.call("/api/auth/request-password-reset", "POST", { email: config.users.member2.email, redirectTo: callbackURL })).status, 403, "Password recovery rejects an external callback");
    eq((await anonymous.call(`/api/auth/reset-password/${"a".repeat(32)}?callbackURL=${encodeURIComponent(callbackURL)}`)).status, 403, "Password link callback cannot redirect externally");
  }
  for (const route of ["sign-up/email", "update-user", "change-email", "delete-user", "set-password", "link-social", "revoke-sessions"]) eq((await admin.call(`/api/auth/${route}`, "POST", {})).status, 404, `Unexposed auth endpoint ${route} remains disabled`);
  const oversized = await admin.call("/api/auth/change-password", "POST", { currentPassword: "x".repeat(33000), newPassword: "unused-password" });
  eq(oversized.status, 413, "Oversized auth payload is bounded before credential handling");

  await resetLimits();
  for (let attempt = 0; attempt < 10; attempt++) eq((await anonymous.call("/api/auth/sign-in/email", "POST", { email: `invalid-${randomUUID()}@studio-test.local`, password: "incorrect-password" })).status, 401, "Failed login remains generic within the limit");
  const limited = await anonymous.call("/api/auth/sign-in/email", "POST", config.users.member2);
  eq(limited.status, 429, "Repeated login attempts are rate limited");
  check(Number(limited.headers.get("retry-after") ?? limited.headers.get("x-retry-after")) > 0, "Rate-limit response provides a retry interval");

  await resetLimits();
  await first.login("member2");
  eq((await first.call("/api/auth/sign-out", "POST", {})).status, 200, "Explicit sign-out succeeds");
  eq((await first.call("/api/studio/session")).status, 401, "Signed-out cookie cannot access private APIs");
  eq((await first.call("/admin/users")).headers.get("location"), "/admin/login", "Signed-out private page returns to login");
  await fs.writeFile(".local/auth-security-verification.json", JSON.stringify({ passed: true, checks, at: new Date().toISOString() }, null, 2));
  console.log(`PASS: ${checks} authentication, session, and authorization edge checks.`);
} finally {
  await db.query('UPDATE "user" SET disabled=$2 WHERE id=$1', [userId, original.disabled]);
  await resetLimits();
  await db.end();
}
