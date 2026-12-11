import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import os from "node:os";
import { renderProposalMail } from "../lib/studio/proposal-notifications";
import { MailError, sendMailMessage } from "../lib/studio/mail";

const vars = { event: "submitted" as const, ref: "NO-2026-0012", version: 2, client: '<img src=x onerror="alert(1)"> Fictional & Co', actor: "Asha <script>alert(1)</script>", name: "Ravi & team", url: "https://studio.example.test/admin/proposals?proposal=00000000-0000-4000-8000-000000000012", reviewer: true };

test("approval request identifies exact proposal and version without granting authority by email", () => {
  const mail = renderProposalMail(vars);
  assert.equal(mail.subject, "Ready for approval: NO-2026-0012 · v2");
  assert(mail.text.includes(vars.client) && mail.text.includes(vars.actor));
  assert(mail.text.includes("Review proposal: " + vars.url));
  assert(mail.text.includes("Sign in to review") && mail.text.includes("first decision"));
  assert(mail.text.includes("This email does not grant access"));
  assert(!mail.html.includes("<img") && !mail.html.includes("<script>"));
  assert(mail.html.includes("&lt;img") && mail.html.includes("&lt;script&gt;") && mail.html.includes("Fictional &amp; Co"));
  assert(!/token=|approve\?|reject\?|download\.pdf/.test(mail.html));
});

test("additional email copies clearly identify notification-only recipients", () => {
  const mail = renderProposalMail({ ...vars, reviewer: false });
  assert(mail.text.includes("Open proposal: " + vars.url));
  assert(mail.text.includes("notification copies") && mail.text.includes("Eligible reviewers approve or reject in the application"));
  assert(!mail.text.includes("Review proposal:"));
});

test("approval and rejection emails include escaped decision comments and exact version", () => {
  for (const event of ["approved", "rejected"] as const) {
    const note = '<a href="javascript:alert(1)">Recheck</a> & confirm.';
    const mail = renderProposalMail({ ...vars, event, reviewer: false, note });
    assert(mail.subject.includes(`Proposal ${event}`) && mail.subject.endsWith("v2"));
    assert(mail.text.includes(note));
    assert(!mail.html.includes('<a href="javascript:'));
    assert(mail.html.includes("&lt;a href=&quot;javascript:"));
    assert(mail.text.includes("Open the proposal to see the decision and discussion"));
  }
});

test("concurrent local retries create one private notification for a stable event key", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "namma-proposal-mail-"));
  const env = { CMS_MAIL_MODE: "local", CMS_DATA_DIR: dir };
  const message = renderProposalMail(vars);
  try {
    await Promise.all(Array.from({ length: 4 }, () => sendMailMessage("proposal-submitted", "head@studio-test.local", message, { env, key: "v2:submitted:head@studio-test.local", url: vars.url })));
    const files = await fs.readdir(path.join(dir, "mail"));
    assert.equal(files.length, 1);
    const filename = path.join(dir, "mail", files[0]);
    const saved = JSON.parse(await fs.readFile(filename, "utf8"));
    assert.equal(saved.kind, "proposal-submitted");
    assert.equal(saved.to, "head@studio-test.local");
    assert.equal(saved.url, vars.url);
    assert.equal(saved.subject, message.subject);
    assert.equal((await fs.stat(filename)).mode & 0o777, 0o600);
    assert.equal((await fs.stat(path.join(dir, "mail"))).mode & 0o777, 0o700);
    await sendMailMessage("proposal-submitted", "head@studio-test.local", { ...message, text: "Changed retry must not overwrite the original" }, { env, key: "v2:submitted:head@studio-test.local" });
    assert.equal((JSON.parse(await fs.readFile(filename, "utf8"))).text, message.text);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("separate recipients and proposal versions have independent notification identities", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "namma-proposal-mail-"));
  const env = { CMS_MAIL_MODE: "local", CMS_DATA_DIR: dir }, message = renderProposalMail(vars);
  try {
    for (const [version, email] of [[2, "head@studio-test.local"], [2, "second@studio-test.local"], [3, "head@studio-test.local"]] as const) await sendMailMessage("proposal-submitted", email, message, { env, key: `v${version}:submitted:${email}` });
    assert.equal((await fs.readdir(path.join(dir, "mail"))).length, 3);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});

test("an unwritable local outbox surfaces failure so the durable queue can retry", async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "namma-proposal-mail-"));
  try {
    const file = path.join(dir, "not-a-directory"); await fs.writeFile(file, "blocked");
    await assert.rejects(sendMailMessage("proposal-submitted", "head@studio-test.local", renderProposalMail(vars), { env: { CMS_MAIL_MODE: "local", CMS_DATA_DIR: file }, key: "retryable-notification" }), MailError);
  } finally { await fs.rm(dir, { recursive: true, force: true }); }
});
