import test from "node:test";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import os from "node:os";
import path from "node:path";
import { readLocalMail } from "../lib/studio/local-mail";

async function fixture(work: (directory: string) => Promise<void>) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "namma-local-mail-"));
  try { await work(directory); }
  finally { await fs.rm(directory, { recursive: true, force: true }); }
}

test("the newest invitation remains visible after more than twenty durable proposal messages", async () => fixture(async directory => {
  for (let index = 0; index < 25; index++) await fs.writeFile(path.join(directory, `proposal-submitted-${index}.json`), JSON.stringify({ kind: "proposal-submitted", to: "head@studio-test.local", subject: `Older proposal ${index}`, createdAt: new Date(Date.UTC(2026, 9, 4, 0, index)).toISOString() }));
  const invitation = { kind: "invite", to: "new@studio-test.local", subject: "New invitation", url: "https://example.test/private-invitation", createdAt: "2026-10-04T01:00:00.000Z" };
  await fs.writeFile(path.join(directory, "invite-random-idempotency-hash.json"), JSON.stringify({ ...invitation, text: "Private message content", internal: "excluded" }));
  const messages = await readLocalMail(directory, null);
  assert.equal(messages.length, 20);
  assert.deepEqual(messages[0], invitation);
  assert.equal(messages[1].subject, "Older proposal 24");
  assert.equal(messages.at(-1)?.subject, "Older proposal 6");
}));

test("unauthorized newer messages do not displace an administrator's permitted invitations", async () => fixture(async directory => {
  for (let index = 0; index < 25; index++) await fs.writeFile(path.join(directory, `reset-admin-${index}.json`), JSON.stringify({ kind: "reset-admin", to: "super-admin@studio-test.local", subject: "Privileged password link", url: "https://example.test/secret", createdAt: "2026-10-04T02:00:00.000Z" }));
  await fs.writeFile(path.join(directory, "invite-hash.json"), JSON.stringify({ kind: "invite", to: "STAFF@studio-test.local", subject: "Staff invitation", createdAt: "2026-10-04T01:00:00.000Z" }));
  const messages = await readLocalMail(directory, new Set(["staff@studio-test.local"]));
  assert.equal(messages.length, 1);
  assert.equal(messages[0].subject, "Staff invitation");
  assert.equal(messages.some(message => message.to === "super-admin@studio-test.local"), false);
}));
