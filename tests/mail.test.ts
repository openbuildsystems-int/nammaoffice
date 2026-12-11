import test from "node:test";
import assert from "node:assert/strict";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { promises as fs } from "node:fs";
import { mailSettings, renderMail, sendMail, MailError } from "../lib/studio/mail";

const vars = { name: "<b>Asha</b> Rao", email: "asha@example.test", url: "https://studio.example.test/api/auth/reset-password/abc?callbackURL=x&y=1", inviter: "Ravi & Co" };

test("invitation renders both formats and escapes names and links in HTML", () => {
  const m = renderMail("invite", { ...vars, role: "member" });
  assert.equal(m.subject, "You're invited to NammaOffice Studio");
  assert(!m.html.includes("<b>Asha"), "no raw markup from names");
  assert(m.html.includes("Hi &lt;b&gt;Asha&lt;/b&gt;,"));
  assert(m.html.includes("Ravi &amp; Co"));
  assert(m.html.includes('href="https://studio.example.test/api/auth/reset-password/abc?callbackURL=x&amp;y=1"'));
  assert(m.text.includes(vars.url), "plain text keeps the exact link");
  assert(m.text.includes("Your role is Staff.") && m.text.includes("7 days"));
  assert(!m.text.includes("Google"), "Google is only mentioned when enabled");
  assert(!/<img|https?:\/\/(?!studio\.example\.test)/i.test(m.html), "no external images or tracking links");
});

test("resent invitations, Google mention and administrator role", () => {
  const m = renderMail("invite", { ...vars, role: "admin", resent: true, google: true });
  assert.equal(m.subject, "Your new NammaOffice Studio invitation");
  assert(m.text.includes("Your role is Admin.") && m.text.includes("no longer works") && m.text.includes("sign in with Google"));
});

test("password emails state the right expiry and security guidance", () => {
  assert(renderMail("reset-admin", vars).text.includes("1 hour"));
  const reset = renderMail("reset", vars);
  assert.equal(reset.subject, "Reset your NammaOffice Studio password");
  assert(reset.text.includes("1 hour") && reset.text.includes("Your password will not change"));
  const changed = renderMail("password-changed", { name: "Asha", email: "asha@example.test", changedAt: new Date("2026-09-29T04:30:00Z") });
  assert(changed.text.includes("If this wasn't you, contact your administrator") && changed.text.includes("IST"));
  for (const kind of ["invite", "reset-admin", "reset", "password-changed", "test"] as const) assert(!/—/.test(JSON.stringify(renderMail(kind, vars))), `${kind} copy has no em dash`);
});

test("mail settings report missing Resend configuration", () => {
  assert.equal(mailSettings({}).problem, null);
  assert.equal(mailSettings({ CMS_MAIL_MODE: "local" }).mode, "local");
  assert.match(mailSettings({ CMS_MAIL_MODE: "resend", RESEND_API_KEY: "re_x" }).problem!, /CMS_MAIL_FROM/);
  assert.match(mailSettings({ CMS_MAIL_MODE: "resend", CMS_MAIL_FROM: "a@b.test" }).problem!, /RESEND_API_KEY/);
  assert.match(mailSettings({ CMS_MAIL_MODE: "smtp" }).problem!, /local or resend/);
});

test("local mode writes a private outbox message", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "namma-mail-"));
  await sendMail("reset", vars, { env: { CMS_MAIL_MODE: "local", CMS_DATA_DIR: dir } });
  const [file] = await fs.readdir(path.join(dir, "mail"));
  const saved = JSON.parse(await fs.readFile(path.join(dir, "mail", file), "utf8"));
  assert.equal(saved.kind, "reset"); assert.equal(saved.to, vars.email); assert.equal(saved.url, vars.url);
  assert.equal((await fs.stat(path.join(dir, "mail", file))).mode & 0o777, 0o600);
  await assert.rejects(sendMail("reset", vars, { env: { CMS_MAIL_MODE: "resend", CMS_DATA_DIR: dir } }), MailError);
});

test("Resend mode sends both formats, reply-to and a stable idempotency key, retrying once", async () => {
  const seen: { key: string | undefined; body: Record<string, unknown> }[] = [];
  let fail = 1, reject = false;
  const server = http.createServer((req, res) => {
    let raw = ""; req.on("data", c => raw += c); req.on("end", () => {
      seen.push({ key: req.headers["idempotency-key"] as string | undefined, body: JSON.parse(raw) });
      res.setHeader("content-type", "application/json");
      if (reject) { res.statusCode = 422; res.end(JSON.stringify({ name: "validation_error", message: "The example.test domain is not verified.", statusCode: 422 })); return; }
      if (fail-- > 0) { res.statusCode = 500; res.end(JSON.stringify({ name: "application_error", message: "Temporary failure", statusCode: 500 })); return; }
      res.end(JSON.stringify({ id: "email_123" }));
    });
  });
  await new Promise<void>(r => server.listen(0, "127.0.0.1", r));
  const env = { CMS_MAIL_MODE: "resend", CMS_MAIL_FROM: "NammaOffice Studio <no-reply@notify.example.test>", CMS_MAIL_REPLY_TO: "info@example.test", RESEND_API_KEY: "re_test", RESEND_BASE_URL: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
  try {
    const sent = await sendMail("invite", { ...vars, role: "member" }, { env, key: "token-1" });
    assert.equal(sent.id, "email_123");
    assert.equal(seen.length, 2, "one retry after a server error");
    assert.equal(seen[0].key, seen[1].key, "retry reuses the idempotency key");
    assert.match(seen[0].key!, /^invite-[0-9a-f]{40}$/);
    const body = seen[1].body;
    assert.deepEqual(body.to, [vars.email]); assert.equal(body.reply_to, "info@example.test"); assert.equal(body.from, env.CMS_MAIL_FROM);
    assert(typeof body.html === "string" && typeof body.text === "string");
    reject = true; seen.length = 0;
    await assert.rejects(sendMail("reset", vars, { env, key: "token-2" }), (e: Error) => e instanceof MailError && /not verified/.test(e.message));
    assert.equal(seen.length, 1, "client errors are not retried");
  } finally { server.close(); }
});
