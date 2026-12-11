import { test, expect, type Page, confirmDialog } from "./dialog-fixture";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { APIRequestContext } from "@playwright/test";
import type { Bootstrap, ProposalDetail } from "../../components/studio/proposals/types";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const api = "/api/studio/proposals", headsAPI = "/api/studio/module-heads/proposals";
let oldHeads: { head_user_ids: string[]; additional_emails: string[] } | undefined;
let oldUsers: { id: string; modules: string[]; disabled: boolean }[] = [];
const created: string[] = [];
test.beforeEach(async ({ request, baseURL }) => {
  const database = new URL(config.databaseURL), base = new URL(baseURL!);
  if (![database.hostname, base.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local fixture required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits");
    oldUsers = (await db.query('SELECT id,modules,disabled FROM "user" WHERE id=ANY($1::text[])', [[config.users.member2.id, config.users.spare.id]])).rows;
    await db.query('UPDATE "user" SET modules=ARRAY[\'proposals\'],disabled=false WHERE id=ANY($1::text[])', [[config.users.member2.id, config.users.spare.id]]);
  } finally { await db.end(); }
  expect((await request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin })).status()).toBe(200);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
  const heads = await (await request.get(headsAPI)).json(); oldHeads = heads;
  expect((await request.put(headsAPI, { headers: { origin: config.baseURL }, data: { revision: heads.revision, head_user_ids: [config.users.member2.id, config.users.spare.id], additional_emails: [] } })).status()).toBe(200);
});
test.afterEach(async ({ request }) => {
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    if (oldHeads?.head_user_ids.length) {
      const heads = await (await request.get(headsAPI)).json();
      expect((await request.put(headsAPI, { headers: { origin: config.baseURL }, data: { revision: heads.revision, head_user_ids: oldHeads.head_user_ids, additional_emails: oldHeads.additional_emails } })).status()).toBe(200);
    } else if (oldHeads) {
      await db.query("DELETE FROM studio_module_heads WHERE module='proposals'");
      await db.query("UPDATE studio_module_settings SET additional_emails=$1,revision=revision+1 WHERE module='proposals'", [oldHeads.additional_emails]);
    }
    oldHeads = undefined;
    for (const user of oldUsers) await db.query('UPDATE "user" SET modules=$2::text[],disabled=$3 WHERE id=$1', [user.id, user.modules, user.disabled]);
    oldUsers = [];
    for (const id of created.splice(0)) {
      await db.query("DELETE FROM studio_proposal_notifications WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposal_comments WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposal_events WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposal_files WHERE version_id IN (SELECT id FROM studio_proposal_versions WHERE proposal_id=$1)", [id]);
      await db.query("DELETE FROM studio_proposal_versions WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposals WHERE id=$1", [id]);
    }
  } finally { await db.end(); }
});
async function signIn(request: APIRequestContext, key: string) { expect((await request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users[key] })).status()).toBe(200); }
async function proposalBody(request: APIRequestContext, name: string) {
  const boot: Bootstrap = await (await request.get(`${api}/bootstrap`)).json();
  return { location_id: boot.locations[0].id, inputs: { client_name: name, client_descriptor: "Fictional browser workflow", seat_count: 10, price_per_seat: 9000, configuration_type: "Managed office", workstation_size: "4 ft × 2 ft", operations: null, amenities: null, terms: boot.settings.terms, requirements: [{ requirement: "Workstations", proposed: "10 workstations", seat_equivalent: 10 }], proposal_date: new Date().toISOString().slice(0, 10), validity_days: 30 } };
}
async function createProposal(request: APIRequestContext, name: string) {
  const body = await proposalBody(request, name), response = await request.post(api, { headers: { origin: config.baseURL }, data: body });
  expect(response.status()).toBe(201); const proposal: ProposalDetail = await response.json(); created.push(proposal.id); return { proposal, body };
}
async function detail(request: APIRequestContext, id: string): Promise<ProposalDetail> { return (await request.get(`${api}/${id}`)).json(); }
async function reviewViaEmailLink(page: Page, id: string, account = "member2") {
  await page.goto(`/admin/proposals?proposal=${id}`);
  await expect(page).toHaveURL(/\/admin\/login\?returnTo=/);
  expect(new URL(page.url()).searchParams.get("returnTo")).toBe(`/admin/proposals?proposal=${id}`);
  await page.getByLabel("Email address").fill(config.users[account].email);
  await page.getByLabel("Password", { exact: true }).fill(config.users[account].password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(new RegExp(`/admin/proposals\\?proposal=${id}$`));
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toBeVisible();
}

test("an employee corrects an administrator rejection and downloads the approved replacement", async ({ page: review, request, browser, guardNativeDialogs }, info) => {
  test.setTimeout(120000);
  const heads = await (await request.get(headsAPI)).json();
  expect((await request.put(headsAPI, { headers: { origin: config.baseURL }, data: { revision: heads.revision, head_user_ids: [config.users.manager.id], additional_emails: [] } })).status()).toBe(200);
  const context = await browser.newContext({ baseURL: config.baseURL });
  const employee = await context.newPage(); guardNativeDialogs(employee);
  try {
    await signIn(employee.request, "sales"); await employee.goto("/admin/proposals");
    await employee.getByRole("button", { name: "New proposal", exact: true }).first().click();
    const name = `Employee and administrator ${randomUUID().slice(0, 8)}`;
    await employee.getByLabel("Client name", { exact: true }).fill(name);
    await employee.getByLabel("Seat count", { exact: true }).fill("12");
    await employee.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("8500");
    const creation = employee.waitForResponse(response => new URL(response.url()).pathname === api && response.request().method() === "POST");
    await employee.getByRole("button", { name: "Generate & send for approval", exact: true }).click();
    const generated = await creation; expect(generated.status()).toBe(201);
    const proposal: ProposalDetail = await generated.json(); created.push(proposal.id);
    await expect(employee.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(employee.getByRole("button", { name: "Download PDF", exact: true })).toHaveCount(0);
    await expect(employee.locator(".proposal-review-routing")).toContainText(config.users.manager.email);
    await reviewViaEmailLink(review, proposal.id, "manager");
    await review.getByRole("button", { name: "Reject", exact: true }).click();
    const reject = review.getByRole("dialog", { name: "Request changes", exact: true });
    await reject.getByLabel("Changes required", { exact: true }).fill("Please reduce the security deposit to three months.");
    await confirmDialog(review, "Request changes", "Reject proposal");
    await employee.reload();
    await expect(employee.locator(".proposal-inline-error")).toContainText("Please reduce the security deposit to three months.");
    await employee.getByRole("button", { name: "Edit and regenerate", exact: true }).click();
    await employee.getByText("Terms & conditions", { exact: true }).click();
    await employee.getByLabel("Security deposit", { exact: true }).fill("03 Months");
    const regeneration = employee.waitForResponse(response => new URL(response.url()).pathname === `${api}/${proposal.id}/versions` && response.request().method() === "POST");
    await employee.getByRole("button", { name: "Regenerate & send for approval", exact: true }).click();
    expect((await regeneration).status()).toBe(201);
    await expect(employee.locator(".proposal-review-heading")).toContainText("Version 2");
    await expect(employee.getByRole("button", { name: "Download PDF", exact: true })).toHaveCount(0);
    await review.reload();
    await expect(review.getByLabel("Document version", { exact: true })).toHaveValue("2");
    await expect(review.locator(".proposal-version-summary")).toContainText("03 Months");
    await review.getByRole("button", { name: "Approve", exact: true }).click();
    const approve = review.getByRole("dialog", { name: "Approve proposal?", exact: true });
    await approve.getByLabel("Approval note (optional)", { exact: true }).fill("Corrected deposit verified.");
    await confirmDialog(review, "Approve proposal?", "Approve proposal");
    await employee.reload();
    const discussion = employee.getByRole("region", { name: "Proposal discussion", exact: true });
    await expect(discussion.getByText("Please reduce the security deposit to three months.", { exact: true })).toBeVisible();
    await expect(discussion.getByText("Corrected deposit verified.", { exact: true })).toBeVisible();
    const downloadEvent = employee.waitForEvent("download");
    await employee.getByRole("button", { name: "Download PDF", exact: true }).click();
    const download = await downloadEvent;
    expect(await download.failure()).toBeNull();
    expect(download.suggestedFilename()).toBe(`${proposal.ref_no}-v2.pdf`);
    const filename = await download.path(); expect(filename).not.toBeNull();
    expect(fs.readFileSync(filename!).subarray(0, 5).toString()).toBe("%PDF-");
    await employee.screenshot({ path: info.outputPath("employee-admin-approved-proposal.png"), fullPage: true, animations: "disabled" });
  } finally { await context.close(); }
});

test("administrators configure multiple heads and notification copies with safe unsaved and pending states", async ({ page, request }, info) => {
  await signIn(page.request, "admin"); await page.goto("/admin/users");
  const panel = page.getByRole("region", { name: "Module heads and notifications", exact: true });
  await expect(panel.getByRole("checkbox", { name: new RegExp(config.users.member2.email) })).toBeChecked();
  const manager = panel.getByRole("checkbox", { name: new RegExp(config.users.manager.email) });
  await manager.check();
  await panel.getByRole("combobox", { name: "Module", exact: true }).selectOption("blogs");
  const discard = page.getByRole("dialog", { name: "Discard unsaved changes?", exact: true });
  await expect(discard.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await discard.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(panel.getByRole("combobox", { name: "Module", exact: true })).toHaveValue("proposals");
  expect((await (await request.get(headsAPI)).json()).head_user_ids).not.toContain(config.users.manager.id);
  const emails = panel.getByRole("textbox", { name: "Additional notification emails", exact: true });
  await emails.fill("invalid email"); await emails.press("Enter");
  await expect(panel.getByRole("alert")).toContainText("Check the email address");
  for (const email of ["COPY@studio-test.local", "copy@studio-test.local", "finance@studio-test.local"]) { await emails.fill(email); await emails.press("Enter"); }
  let writes = 0, release = () => {};
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${headsAPI}`, async route => { if (route.request().method() === "PUT") { writes++; await waiting; } await route.continue(); });
  try {
    await panel.getByRole("button", { name: "Save module heads", exact: true }).click();
    await expect.poll(() => writes).toBe(1);
    await expect(manager).toBeDisabled();
    await panel.locator("form").dispatchEvent("submit"); expect(writes).toBe(1);
    release(); await expect(panel.locator('.module-heads-footer [role="status"]')).toHaveText("Module heads and notification emails saved.");
    const saved = await (await request.get(headsAPI)).json();
    expect(saved.head_user_ids).toContain(config.users.manager.id);
    expect(saved.additional_emails).toEqual(["copy@studio-test.local", "finance@studio-test.local"]);
    for (const width of [1440, 390]) {
      await page.setViewportSize({ width, height: 900 }); await panel.scrollIntoViewIfNeeded();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
      await panel.screenshot({ path: info.outputPath(`module-heads-${width}.png`), animations: "disabled" });
    }
    for (const checkbox of await panel.getByRole("checkbox").all()) if (await checkbox.isChecked()) await checkbox.uncheck();
    await expect(panel.locator(".module-heads-help")).toContainText("Administrators can review their own proposals without a head assignment");
    await panel.getByRole("button", { name: "Save module heads", exact: true }).click();
    await expect(panel.locator('.module-heads-footer [role="status"]')).toHaveText("Module heads and notification emails saved.");
    expect((await (await request.get(headsAPI)).json()).head_user_ids).toEqual([]);
  } finally { release(); }
});

test("a generated proposal queues review and supports safe comment retry and one confirmed approval", async ({ page, browser, guardNativeDialogs }, info) => {
  test.setTimeout(120000);
  await signIn(page.request, "sales"); await page.goto("/admin/proposals");
  await page.getByRole("button", { name: "New proposal", exact: true }).first().click();
  const name = `Workflow browser ${randomUUID().slice(0, 8)}`;
  await page.getByLabel("Client name", { exact: true }).fill(name);
  await page.getByLabel("Seat count", { exact: true }).fill("10");
  await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("9000");
  const generated = page.waitForResponse(response => new URL(response.url()).pathname === api && response.request().method() === "POST");
  await page.getByRole("button", { name: "Generate & send for approval", exact: true }).click();
  const response = await generated; expect(response.status()).toBe(201);
  const proposal: ProposalDetail = await response.json(); created.push(proposal.id);
  await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
  await expect(page.locator(".proposal-mail-status")).toContainText(/queued|sent/);
  await expect(page.locator(".proposal-review-routing")).toContainText(config.users.member2.email);
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  const discussion = page.getByRole("region", { name: "Proposal discussion", exact: true });
  const comment = '<img src=x onerror="alert(1)"> Please confirm & check the deposit.';
  await discussion.getByLabel(/^Comment/).fill(comment);
  const sent: { request_id: string }[] = [];
  await page.route(`**${api}/${proposal.id}/comments`, async route => {
    sent.push(route.request().postDataJSON());
    if (sent.length === 1) { const committed = await route.fetch(); expect(committed.status()).toBe(200); await route.fulfill({ status: 503, json: { error: "Fixture response lost after saving." } }); }
    else await route.continue();
  });
  await discussion.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(discussion.getByRole("alert")).toContainText("Fixture response lost");
  await expect(discussion.getByLabel(/^Comment/)).toHaveValue(comment);
  await discussion.getByRole("button", { name: "Post comment", exact: true }).click();
  await expect(discussion.getByRole("status")).toHaveText("Comment posted.");
  expect(sent).toHaveLength(2); expect(sent[0].request_id).toBe(sent[1].request_id);
  expect((await detail(page.request, proposal.id)).comments.filter(row => row.body === comment)).toHaveLength(1);
  await expect(discussion.locator("article p").filter({ hasText: comment })).toHaveCount(1);
  await expect(discussion.locator("img,script")).toHaveCount(0);
  const context = await browser.newContext({ baseURL: config.baseURL }), review = await context.newPage(); guardNativeDialogs(review);
  try {
    await reviewViaEmailLink(review, proposal.id);
    await expect(review.getByRole("button", { name: "Edit and regenerate", exact: true })).toHaveCount(0);
    await expect(review.getByRole("button", { name: "Archive", exact: true })).toHaveCount(0);
    const approve = review.getByRole("button", { name: "Approve", exact: true }); await approve.click();
    let dialog = review.getByRole("dialog", { name: "Approve proposal?", exact: true });
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await review.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(approve).toBeFocused();
    expect((await detail(page.request, proposal.id)).status).toBe("pending_approval");
    await approve.click(); dialog = review.getByRole("dialog", { name: "Approve proposal?", exact: true });
    await dialog.getByLabel("Approval note (optional)", { exact: true }).fill("Pricing and deposit checked.");
    await review.setViewportSize({ width: 390, height: 844 });
    expect(await review.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await review.screenshot({ path: info.outputPath("proposal-approval-mobile.png"), animations: "disabled" });
    let calls = 0, release = () => {}; const waiting = new Promise<void>(resolve => { release = resolve; });
    await review.route(`**${api}/${proposal.id}/approve`, async route => { calls++; await waiting; await route.continue(); });
    try {
      await dialog.getByRole("button", { name: "Approve proposal", exact: true }).click();
      await expect.poll(() => calls).toBe(1); await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
      await dialog.locator("form").dispatchEvent("submit"); await review.keyboard.press("Escape"); await expect(dialog).toBeVisible(); expect(calls).toBe(1);
      release(); await expect(dialog).toHaveCount(0); await expect(review.getByRole("button", { name: "Download PDF", exact: true })).toBeVisible();
      expect(calls).toBe(1);
    } finally { release(); }
    await page.reload();
    await expect(discussion.getByText("Pricing and deposit checked.", { exact: true })).toBeVisible();
    await expect(page.locator('iframe[title^="Proposal"]')).toHaveAttribute("src", /view\.pdf$/);
    await page.screenshot({ path: info.outputPath("proposal-discussion-desktop.png"), animations: "disabled", fullPage: true });
  } finally { await context.close(); }
});

test("an open decision stays bound to its reviewed version and rejection feedback remains in discussion", async ({ page, browser }, info) => {
  test.setTimeout(120000);
  const creator = await browser.newContext({ baseURL: config.baseURL });
  try {
    await signIn(creator.request, "sales");
    const { proposal, body } = await createProposal(creator.request, `Stale review ${randomUUID().slice(0, 8)}`);
    await reviewViaEmailLink(page, proposal.id);
    const discussion = page.getByRole("region", { name: "Proposal discussion", exact: true });
    const draft = "Feedback started while reviewing version one.";
    await discussion.getByLabel(/^Comment/).fill(draft);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    const decision = page.getByRole("dialog", { name: "Approve proposal?", exact: true });
    await decision.getByLabel("Approval note (optional)", { exact: true }).fill("Review of version one.");
    const next = await creator.request.post(`${api}/${proposal.id}/versions`, { headers: { origin: config.baseURL }, data: { ...body, expected_version: 1 } }); expect(next.status()).toBe(201);
    // SWR refresh is deliberately allowed while the confirmation is open.
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.locator(".proposal-review-heading")).toContainText("Version 2", { timeout: 25000 });
    await expect(page.getByLabel("Document version", { exact: true })).toHaveValue("1");
    await expect(discussion.getByLabel(/^Comment/)).toHaveCount(0);
    expect((await detail(creator.request, proposal.id)).comments.some(row => row.body === draft)).toBe(false);
    await expect(decision).toContainText("Version 1");
    await decision.getByRole("button", { name: "Approve proposal", exact: true }).click();
    await expect(decision.getByRole("alert")).toContainText(/newer|changed|reload/i);
    expect((await detail(creator.request, proposal.id)).status).toBe("pending_approval");
    await decision.getByRole("button", { name: "Cancel", exact: true }).click();
    await discussion.getByRole("button", { name: "View version 2", exact: true }).click();
    await expect(discussion.getByLabel(/^Comment/)).toHaveValue(draft);
    await discussion.getByRole("button", { name: "Post comment", exact: true }).click();
    await expect(discussion.getByRole("status")).toHaveText("Comment posted.");
    expect((await detail(creator.request, proposal.id)).comments.find(row => row.body === draft)?.version).toBe(2);
    await page.getByRole("button", { name: "Reject", exact: true }).click();
    const reject = page.getByRole("dialog", { name: "Request changes", exact: true });
    await reject.getByRole("button", { name: "Reject proposal", exact: true }).click();
    await expect(reject.getByRole("alert")).toContainText("Explain what needs to change");
    await reject.getByLabel("Changes required", { exact: true }).fill("Please use a three-month deposit.");
    await confirmDialog(page, "Request changes", "Reject proposal");
    await expect(discussion.getByText("Please use a three-month deposit.", { exact: true })).toBeVisible();
    await page.getByLabel("Document version", { exact: true }).selectOption("1");
    await expect(discussion.getByLabel(/^Comment/)).toHaveCount(0);
    await discussion.getByRole("button", { name: "View version 2", exact: true }).click();
    await expect(discussion.getByLabel(/^Comment/)).toBeVisible();
    await page.setViewportSize({ width: 390, height: 844 }); await discussion.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await discussion.screenshot({ path: info.outputPath("proposal-discussion-mobile.png"), animations: "disabled" });
  } finally { await creator.close(); }
});

for (const { account, role } of [{ account: "manager", role: "admin" }, { account: "admin", role: "super admin" }]) {
  test(`the ${role} explicitly approves and downloads their own new and regenerated proposals without assigned heads`, async ({ page, request }, info) => {
    test.setTimeout(120000);
    const heads = await (await request.get(headsAPI)).json();
    expect((await request.put(headsAPI, { headers: { origin: config.baseURL }, data: { revision: heads.revision, head_user_ids: [], additional_emails: [] } })).status()).toBe(200);
    await signIn(page.request, account); await page.goto("/admin/proposals");
    await page.getByRole("button", { name: "New proposal", exact: true }).first().click();
    const name = `${role} self review ${randomUUID().slice(0, 8)}`;
    await page.getByLabel("Client name", { exact: true }).fill(name);
    await page.getByLabel("Seat count", { exact: true }).fill("10");
    await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("9000");
    await expect(page.locator(".proposal-generation-note")).toContainText("You can approve your own proposal");
    const creation = page.waitForResponse(response => new URL(response.url()).pathname === api && response.request().method() === "POST");
    await page.getByRole("button", { name: "Generate draft", exact: true }).click();
    const response = await creation; expect(response.status()).toBe(201);
    const proposal: ProposalDetail = await response.json(); created.push(proposal.id);
    expect(proposal.status).toBe("pending_approval");
    expect(proposal.permissions.can_decide).toBe(true);
    expect(proposal.approvers.map(person => person.id)).toEqual([config.users[account].id]);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await expect(page.locator(".proposal-review-routing")).toContainText(config.users[account].email);
    await expect(page.locator(".proposal-approval-note")).toContainText("you can approve proposals you create or regenerate");
    await expect(page.getByRole("button", { name: "Download PDF", exact: true })).toHaveCount(0);
    expect((await page.request.get(`${api}/${proposal.id}/versions/1/download.pdf`)).status()).toBe(409);
    await page.getByRole("button", { name: "Approve", exact: true }).click();
    const initialDecision = page.getByRole("dialog", { name: "Approve proposal?", exact: true });
    await expect(initialDecision.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    await initialDecision.getByRole("button", { name: "Cancel", exact: true }).click();
    expect((await detail(page.request, proposal.id)).status).toBe("pending_approval");

    for (const version of [1, 2]) {
      if (version === 2) {
        await page.getByRole("button", { name: "Edit and regenerate", exact: true }).click();
        await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("9300");
        const regeneration = page.waitForResponse(item => new URL(item.url()).pathname === `${api}/${proposal.id}/versions` && item.request().method() === "POST");
        await page.getByRole("button", { name: "Regenerate draft", exact: true }).click();
        const regenerated = await regeneration; expect(regenerated.status()).toBe(201);
        const next: ProposalDetail = await regenerated.json();
        expect(next.current_version).toBe(2); expect(next.status).toBe("pending_approval");
        expect(next.permissions.can_decide).toBe(true); expect(next.permissions.can_download).toBe(false);
        await expect(page.locator(".proposal-review-heading")).toContainText("Version 2");
        await expect(page.getByRole("button", { name: "Download PDF", exact: true })).toHaveCount(0);
        expect((await page.request.get(`${api}/${proposal.id}/versions/1/download.pdf`)).status()).toBe(409);
        expect((await page.request.get(`${api}/${proposal.id}/versions/2/download.pdf`)).status()).toBe(409);
        await page.getByLabel("Document version", { exact: true }).selectOption("1");
        await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
        await page.getByLabel("Document version", { exact: true }).selectOption("2");
      }
      await expect(page.locator('iframe[title^="Proposal"]')).toHaveAttribute("src", new RegExp(`/versions/${version}/preview\\.pdf$`));
      await page.getByRole("button", { name: "Approve", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Approve proposal?", exact: true });
      const note = `${role} checked pricing for version ${version}.`;
      await dialog.getByLabel("Approval note (optional)", { exact: true }).fill(note);
      await confirmDialog(page, "Approve proposal?", "Approve proposal");
      const approved = await detail(page.request, proposal.id);
      expect(approved.status).toBe("approved");
      expect(approved.versions.find(item => item.version === version)?.decided_by).toBe(config.users[account].id);
      expect(approved.comments.some(comment => comment.kind === "approval" && comment.version === version && comment.body === note)).toBe(true);
      await expect(page.locator('iframe[title^="Proposal"]')).toHaveAttribute("src", new RegExp(`/versions/${version}/view\\.pdf$`));
      const downloadEvent = page.waitForEvent("download");
      await page.getByRole("button", { name: "Download PDF", exact: true }).click();
      const download = await downloadEvent;
      expect(await download.failure()).toBeNull(); expect(download.suggestedFilename()).toBe(`${proposal.ref_no}-v${version}.pdf`);
      const filename = await download.path(); expect(filename).not.toBeNull();
      expect(fs.readFileSync(filename!).subarray(0, 5).toString()).toBe("%PDF-");
    }
    await page.setViewportSize({ width: 390, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`${account}-self-approved.png`), fullPage: true, animations: "disabled" });
  });
}

test("an employee module head still needs another reviewer for their own proposal", async ({ page, browser }) => {
  await signIn(page.request, "member2");
  const { proposal } = await createProposal(page.request, `Employee head self review ${randomUUID().slice(0, 8)}`);
  expect(proposal.permissions.can_decide).toBe(false);
  expect(proposal.approvers.map(person => person.id)).toEqual([config.users.spare.id]);
  await page.goto(`/admin/proposals?proposal=${proposal.id}`);
  await expect(page.locator(".proposal-approval-note")).toContainText("Another eligible reviewer must approve");
  await expect(page.getByRole("button", { name: "Approve", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Reject", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Download PDF", exact: true })).toHaveCount(0);
  for (const decision of ["approve", "reject"]) {
    const response = await page.request.post(`${api}/${proposal.id}/${decision}`, { headers: { origin: config.baseURL }, data: { version: 1, note: "A staff head must not review their own work." } });
    expect(response.status()).toBe(403);
  }
  expect((await detail(page.request, proposal.id)).status).toBe("pending_approval");
  const reviewer = await browser.newContext({ baseURL: config.baseURL });
  try {
    await signIn(reviewer.request, "spare");
    expect((await reviewer.request.post(`${api}/${proposal.id}/approve`, { headers: { origin: config.baseURL }, data: { version: 1, note: "Independent employee head review." } })).status()).toBe(200);
    await page.reload();
    await expect(page.getByRole("button", { name: "Download PDF", exact: true })).toBeVisible();
  } finally { await reviewer.close(); }
});

test("an employee without an independent reviewer gets an actionable error without losing the draft", async ({ page, request }, info) => {
  const heads = await (await request.get(headsAPI)).json();
  expect((await request.put(headsAPI, { headers: { origin: config.baseURL }, data: { revision: heads.revision, head_user_ids: [config.users.member2.id], additional_emails: ["copy-only@studio-test.local"] } })).status()).toBe(200);
  const db = new Pool({ connectionString: config.databaseURL });
  const counts = () => db.query("SELECT (SELECT count(*) FROM studio_proposals)::int AS proposals,(SELECT count(*) FROM studio_proposal_notifications)::int AS notifications").then(result => result.rows[0]);
  try {
    const before = await counts();
    await signIn(page.request, "member2"); await page.goto("/admin/proposals");
    await page.getByRole("button", { name: "New proposal", exact: true }).first().click();
    const name = `Independent reviewer required ${randomUUID().slice(0, 8)}`;
    await page.getByLabel("Client name", { exact: true }).fill(name);
    await page.getByLabel("Seat count", { exact: true }).fill("10");
    await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("9000");
    const failed = page.waitForResponse(response => new URL(response.url()).pathname === api && response.request().method() === "POST");
    await page.getByRole("button", { name: "Generate & send for approval", exact: true }).click();
    expect((await failed).status()).toBe(409);
    const error = page.locator('.proposal-generation-error[role="alert"]');
    await expect(error).toContainText(/assign.*(?:head|reviewer)/i);
    await expect(page.getByLabel("Client name", { exact: true })).toHaveValue(name);
    await expect(page.getByRole("button", { name: "Generate & send for approval", exact: true })).toBeEnabled();
    expect(await counts()).toEqual(before);
    await expect(error.getByRole("link", { name: /^Configure module heads/ })).toHaveCount(0);
    await page.setViewportSize({ width: 390, height: 844 }); await error.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath("employee-independent-reviewer-required.png"), animations: "disabled" });
  } finally { await db.end(); }
});
