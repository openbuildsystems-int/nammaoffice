import { test, expect } from "./dialog-fixture";
import type { Locator } from "@playwright/test";
import fs from "node:fs";
import { Pool } from "pg";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const endpoint = "/api/studio/module-heads/proposals";
let original: { head_user_ids: string[]; additional_emails: string[] } | undefined;
test.beforeEach(async ({ page, request, baseURL }) => {
  const database = new URL(config.databaseURL), base = new URL(baseURL!);
  if (![database.hostname, base.hostname].every(host => ["127.0.0.1", "localhost"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification fixture required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  for (const client of [request, page.request]) expect((await client.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin })).status()).toBe(200);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
  const current = await (await request.get(endpoint)).json(); original = current;
  expect((await request.put(endpoint, { headers: { origin: config.baseURL }, data: { revision: current.revision, head_user_ids: current.head_user_ids, additional_emails: [] } })).status()).toBe(200);
  await page.goto("/admin/users");
});
test.afterEach(async ({ request }) => {
  if (!original) return;
  const current = await (await request.get(endpoint)).json();
  expect((await request.put(endpoint, { headers: { origin: config.baseURL }, data: { revision: current.revision, head_user_ids: original.head_user_ids, additional_emails: original.additional_emails } })).status()).toBe(200);
  original = undefined;
});
async function paste(input: Locator, text: string) {
  await input.evaluate((element, value) => {
    const data = new DataTransfer(); data.setData("text/plain", value);
    element.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, text);
}

test("email tags support explicit add, separators, paste, deduplication and keyboard removal without saving", async ({ page, request, browser, guardNativeDialogs }, info) => {
  const panel = page.getByRole("region", { name: "Module heads and notifications", exact: true });
  const input = panel.getByRole("textbox", { name: "Additional notification emails", exact: true });
  const list = panel.getByRole("list", { name: "Notification recipients", exact: true });
  const remove = (email: string) => panel.getByRole("button", { name: `Remove ${email}`, exact: true });
  let writes = 0;
  await page.route(`**${endpoint}`, async route => { if (route.request().method() === "PUT") writes++; await route.continue(); });
  await input.fill(" FIRST@studio-test.local "); await input.press("Enter");
  await expect(remove("first@studio-test.local")).toBeVisible(); await expect(input).toHaveValue("");
  await input.fill("second@studio-test.local"); await input.press(",");
  await input.fill("third@studio-test.local"); await input.press(";");
  await paste(input, "SECOND@studio-test.local, fourth@studio-test.local; fifth@studio-test.local\nfirst@studio-test.local");
  await expect(list.getByRole("listitem")).toHaveCount(5);
  expect(writes).toBe(0);
  expect((await (await request.get(endpoint)).json()).additional_emails).toEqual([]);
  await input.fill("not-an-email"); await input.press("Enter");
  await expect(panel.getByRole("alert")).toContainText("Check the email address");
  await expect(input).toHaveValue("not-an-email"); await expect(list.getByRole("listitem")).toHaveCount(5);
  await input.fill(""); await input.press("Backspace");
  await expect(remove("fifth@studio-test.local")).toBeFocused(); await expect(list.getByRole("listitem")).toHaveCount(5);
  await page.keyboard.press("Delete"); await expect(remove("fifth@studio-test.local")).toHaveCount(0);
  await expect(remove("fourth@studio-test.local")).toBeFocused();
  await page.keyboard.press("Backspace"); await expect(remove("fourth@studio-test.local")).toHaveCount(0);
  await expect(remove("third@studio-test.local")).toBeFocused();
  const longEmail = `team-notification-recipient-${"x".repeat(30)}@studio-test.local`;
  await input.fill(longEmail); await panel.getByRole("button", { name: "Add email", exact: true }).click();
  await expect(remove(longEmail)).toBeVisible(); expect(writes).toBe(0);
  await panel.getByRole("combobox", { name: "Module", exact: true }).selectOption("blogs");
  const dialog = page.getByRole("dialog", { name: "Discard unsaved changes?", exact: true });
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0);
  await expect(remove(longEmail)).toBeVisible(); await expect(panel.getByRole("combobox", { name: "Module", exact: true })).toHaveValue("proposals");
  for (const width of [1440, 768, 390, 320]) {
    await page.setViewportSize({ width, height: 900 }); await panel.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await panel.screenshot({ path: info.outputPath(`module-head-tags-${width}.png`), animations: "disabled" });
  }
  await panel.getByRole("button", { name: "Save module heads", exact: true }).click();
  await expect(panel.locator('.module-heads-footer [role="status"]')).toHaveText("Module heads and notification emails saved.");
  expect(writes).toBe(1);
  const expected = ["first@studio-test.local", "second@studio-test.local", "third@studio-test.local", longEmail];
  expect((await (await request.get(endpoint)).json()).additional_emails).toEqual(expected);
  await page.reload(); for (const email of expected) await expect(remove(email)).toBeVisible();
  await expect(list.getByRole("listitem")).toHaveCount(4);
  // Fresh viewport contexts avoid sticky navigation/resize artefacts in review
  // captures. Only the GET response is changed to use realistic example tags.
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ baseURL: config.baseURL, viewport: { width, height: 900 }, storageState: await page.context().storageState() });
    const capture = await context.newPage(); guardNativeDialogs(capture);
    try {
      await capture.route(`**${endpoint}`, async route => {
        expect(route.request().method()).toBe("GET"); const response = await route.fetch();
        await route.fulfill({ response, json: { ...await response.json(), additional_emails: ["operations@example.com", "finance@example.com", "legal@example.com"] } });
      });
      await capture.goto("/admin/users");
      const capturedPanel = capture.getByRole("region", { name: "Module heads and notifications", exact: true });
      await expect(capturedPanel.getByRole("button", { name: "Remove operations@example.com", exact: true })).toBeVisible();
      await capturedPanel.evaluate(element => { const main = element.closest("main")!; main.scrollTop += element.getBoundingClientRect().top - main.getBoundingClientRect().top - 16; });
      await capture.screenshot({ path: info.outputPath(`module-head-tags-fresh-${width}-top.png`), animations: "disabled" });
      if (width === 390) {
        await capturedPanel.locator(".module-heads-emails").evaluate(element => { const main = element.closest("main")!; main.scrollTop += element.getBoundingClientRect().top - main.getBoundingClientRect().top - 16; });
        await capture.screenshot({ path: info.outputPath(`module-head-tags-fresh-${width}-emails.png`), animations: "disabled" });
      }
    } finally { await context.close(); }
  }
});

test("email tags enforce the twenty-address limit and include pending text in one locked save", async ({ page, request }) => {
  const panel = page.getByRole("region", { name: "Module heads and notifications", exact: true });
  const input = panel.getByRole("textbox", { name: "Additional notification emails", exact: true });
  const list = panel.getByRole("list", { name: "Notification recipients", exact: true });
  await expect(input).toBeVisible();
  const addresses = Array.from({ length: 20 }, (_, index) => `recipient${index + 1}@studio-test.local`);
  await paste(input, addresses.join("\n")); await expect(list.getByRole("listitem")).toHaveCount(20);
  await input.fill("overflow@studio-test.local"); await input.press("Enter");
  await expect(panel.getByRole("alert")).toContainText("Add up to 20 notification emails.");
  await expect(list.getByRole("listitem")).toHaveCount(20); await expect(input).toHaveValue("overflow@studio-test.local");
  await input.fill(""); await panel.getByRole("button", { name: `Remove ${addresses[19]}`, exact: true }).click();
  await input.fill("pending@studio-test.local");
  let writes = 0, payload: { additional_emails: string[] } | undefined, release = () => {};
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${endpoint}`, async route => {
    if (route.request().method() === "PUT") { writes++; payload = route.request().postDataJSON(); await waiting; }
    await route.continue();
  });
  try {
    await panel.getByRole("button", { name: "Save module heads", exact: true }).click();
    await expect.poll(() => writes).toBe(1);
    await expect(input).toBeDisabled(); await expect(panel.getByRole("button", { name: `Remove ${addresses[0]}`, exact: true })).toBeDisabled();
    await panel.locator("form").dispatchEvent("submit"); expect(writes).toBe(1);
    expect(payload?.additional_emails).toEqual([...addresses.slice(0, 19), "pending@studio-test.local"]);
    release(); await expect(panel.locator('.module-heads-footer [role="status"]')).toHaveText("Module heads and notification emails saved.");
    expect((await (await request.get(endpoint)).json()).additional_emails).toEqual(payload?.additional_emails);
    await page.reload(); await expect(list.getByRole("listitem")).toHaveCount(20);
    await expect(panel.getByRole("button", { name: "Remove pending@studio-test.local", exact: true })).toBeVisible();
  } finally { release(); }
});

test("touch Save includes an uncommitted address even when the button does not take focus", async ({ page, browser, request, guardNativeDialogs }) => {
  const context = await browser.newContext({ baseURL: config.baseURL, viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, storageState: await page.context().storageState() });
  const touch = await context.newPage(); guardNativeDialogs(touch);
  try {
    await touch.goto("/admin/users");
    const panel = touch.getByRole("region", { name: "Module heads and notifications", exact: true });
    const input = panel.getByRole("textbox", { name: "Additional notification emails", exact: true });
    await input.fill("touch-pending@studio-test.local");
    const save = panel.getByRole("button", { name: "Save module heads", exact: true });
    await save.evaluate(button => button.addEventListener("pointerdown", event => {
      event.preventDefault();
      // Mobile buttons can blur the keyboard input without becoming the next
      // focused element, leaving FocusEvent.relatedTarget null.
      if (document.activeElement instanceof HTMLInputElement) document.activeElement.blur();
    }));
    let writes = 0;
    await touch.route(`**${endpoint}`, async route => { if (route.request().method() === "PUT") writes++; await route.continue(); });
    await save.tap();
    await expect(panel.locator('.module-heads-footer [role="status"]')).toHaveText("Module heads and notification emails saved.");
    expect(writes).toBe(1);
    expect((await (await request.get(endpoint)).json()).additional_emails).toEqual(["touch-pending@studio-test.local"]);
  } finally { await context.close(); }
});
