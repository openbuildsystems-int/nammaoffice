import { test, expect, type Page } from "./dialog-fixture";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async ({ page }) => {
  const url = new URL(config.databaseURL);
  if (url.hostname !== "127.0.0.1" || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local fixtures required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); } finally { await db.end(); }
  expect((await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.member })).status()).toBe(200);
});

async function createBlog(page: Page) {
  const response = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: {
    id: randomUUID(), kind: "blog", version: 0,
    data: { title: `Application dialog ${Date.now()}`, body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Selected article text" }] }] } },
  } });
  expect(response.status(), await response.text()).toBe(200);
  return response.json();
}

for (const width of [1440, 390]) {
  test(`content confirmation cancels safely and restores focus at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const entry = await createBlog(page);
    await page.goto(`/admin/blogs?edit=${entry.id}`);
    const trigger = page.getByRole("button", { name: "Move to trash", exact: true });
    let mutations = 0;
    page.on("request", request => { if (request.method() === "PATCH" && request.url().endsWith(`/entries/${entry.id}`)) mutations++; });
    await trigger.click();
    const dialog = page.getByRole("dialog", { name: "Move content to trash?", exact: true });
    await expect(dialog).toBeVisible();
    const cancel = dialog.getByRole("button", { name: "Cancel", exact: true });
    const confirm = dialog.getByRole("button", { name: "Move to trash", exact: true });
    await expect(cancel).toBeFocused();
    await page.keyboard.press("Shift+Tab"); await expect(confirm).toBeFocused();
    await page.keyboard.press("Tab"); await expect(cancel).toBeFocused();
    const box = (await dialog.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0); expect(box.x + box.width).toBeLessThanOrEqual(width);
    expect(box.y).toBeGreaterThanOrEqual(0); expect(box.y + box.height).toBeLessThanOrEqual(900);
    await page.screenshot({ animations: "disabled", path: info.outputPath(`content-dialog-${width}.png`) });
    await cancel.click(); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
    await trigger.click(); await expect(dialog).toBeVisible();
    await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
    expect(mutations).toBe(0);
    const unchanged = await (await page.request.get(`/api/studio/entries/${entry.id}`)).json();
    expect(unchanged.version).toBe(entry.version); expect(unchanged.deleted_at).toBeNull();
  });
}

test("content confirmation executes once and stays open while its request is pending", async ({ page }) => {
  const entry = await createBlog(page);
  await page.goto(`/admin/blogs?edit=${entry.id}`);
  let mutations = 0, release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**/api/studio/entries/${entry.id}`, async route => {
    if (route.request().method() === "PATCH") { mutations++; await pending; }
    await route.continue();
  });
  try {
    await page.getByRole("button", { name: "Move to trash", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Move content to trash?", exact: true });
    await dialog.getByRole("button", { name: "Move to trash", exact: true }).click();
    await expect.poll(() => mutations).toBe(1);
    await expect(dialog).toHaveAttribute("aria-busy", "true");
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await dialog.locator("form").dispatchEvent("submit");
    await page.keyboard.press("Escape"); await expect(dialog).toBeVisible();
    expect(mutations).toBe(1);
    release(); await expect(dialog).toHaveCount(0);
    const changed = await (await page.request.get(`/api/studio/entries/${entry.id}`)).json();
    expect(changed.deleted_at).not.toBeNull(); expect(changed.version).toBe(entry.version + 1);
    expect(mutations).toBe(1);
  } finally { release(); }
});

test("a failed confirmation explains the error and can be cancelled without changing content", async ({ page }) => {
  const entry = await createBlog(page);
  await page.goto(`/admin/blogs?edit=${entry.id}`);
  await page.route(`**/api/studio/entries/${entry.id}`, route => route.request().method() === "PATCH" ? route.fulfill({ status: 503, json: { error: "Fixture service unavailable" } }) : route.continue());
  const trigger = page.getByRole("button", { name: "Move to trash", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Move content to trash?", exact: true });
  await dialog.getByRole("button", { name: "Move to trash", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Fixture service unavailable");
  await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeEnabled();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click(); await expect(trigger).toBeFocused();
  const unchanged = await (await page.request.get(`/api/studio/entries/${entry.id}`)).json();
  expect(unchanged.version).toBe(entry.version); expect(unchanged.deleted_at).toBeNull();
});

test("media trash uses an application confirmation and keeps failed changes reviewable", async ({ page }) => {
  await page.goto("/admin/media");
  const card = page.locator(".studio-media-card").filter({ has: page.getByRole("button", { name: "Adjust crop", exact: true }) }).first();
  const trigger = card.getByRole("button", { name: "Trash", exact: true });
  let mutations = 0;
  await page.route("**/api/studio/media/*", route => {
    if (route.request().method() !== "PATCH") return route.continue();
    mutations++; return route.fulfill({ status: 503, json: { error: "Fixture media unavailable" } });
  });
  await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Move image to trash?", exact: true });
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(trigger).toBeFocused(); expect(mutations).toBe(0);
  await trigger.click(); await dialog.getByRole("button", { name: "Move to trash", exact: true }).click();
  await expect(dialog.getByRole("alert")).toContainText("Fixture media unavailable");
  expect(mutations).toBe(1);
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
});

test("failed saves recover after closing a tab without native prompts and stay scoped to their author", async ({ page, context, guardNativeDialogs }) => {
  const entry = await createBlog(page), changedTitle = `Recovered after close ${Date.now()}`;
  await context.route("**/api/studio/entries", route => route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "Fixture save failure" } }) : route.continue());
  await page.goto(`/admin/blogs?edit=${entry.id}`);
  await page.getByLabel("Title", { exact: true }).fill(changedTitle);
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Fixture save failure" })).toBeVisible();
  await page.close({ runBeforeUnload: true });
  await expect.poll(() => page.isClosed()).toBe(true);
  const reopened = await context.newPage(); guardNativeDialogs(reopened);
  await reopened.goto(`/admin/blogs?edit=${entry.id}`);
  await expect(reopened.getByLabel("Title", { exact: true })).toHaveValue(changedTitle);
  expect((await reopened.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.member2 })).status()).toBe(200);
  await reopened.reload();
  await expect(reopened.getByLabel("Title", { exact: true })).toHaveValue(entry.draft.title);
  await expect(reopened.getByLabel("Title", { exact: true })).not.toHaveValue(changedTitle);
});

test("link dialog preserves the selection, validates URLs, cancels and removes a link", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const entry = await createBlog(page);
  await page.goto(`/admin/blogs?edit=${entry.id}`);
  const editor = page.getByRole("textbox", { name: "Article content", exact: true });
  await expect(editor).toHaveText("Selected article text");
  await editor.focus();
  await editor.evaluate(element => {
    const range = document.createRange(); range.selectNodeContents(element);
    const selection = window.getSelection()!; selection.removeAllRanges(); selection.addRange(range);
  });
  const trigger = page.getByRole("button", { name: "Link", exact: true });
  const original = await editor.innerHTML();
  await trigger.click();
  let dialog = page.getByRole("dialog", { name: "Add a link", exact: true });
  await expect(dialog.getByLabel("Link URL", { exact: true })).toBeFocused();
  await dialog.getByLabel("Link URL", { exact: true }).fill("https://example.com/cancelled");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(trigger).toBeFocused(); expect(await editor.innerHTML()).toBe(original);
  await trigger.click();
  dialog = page.getByRole("dialog", { name: "Add a link", exact: true });
  for (const invalid of ["javascript:alert(1)", "https://"]) {
    await dialog.getByLabel("Link URL", { exact: true }).fill(invalid);
    await dialog.getByRole("button", { name: "Save link", exact: true }).click();
    await expect(dialog.getByRole("alert")).toBeVisible();
    await expect(dialog.getByLabel("Link URL", { exact: true })).toHaveAttribute("aria-invalid", "true");
    await expect(editor.locator("a")).toHaveCount(0);
  }
  await page.screenshot({ animations: "disabled", path: info.outputPath("link-validation-mobile.png") });
  await dialog.getByLabel("Link URL", { exact: true }).fill("https://example.com/selected-article");
  await dialog.getByRole("button", { name: "Save link", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  const link = editor.locator("a");
  await expect(link).toHaveText("Selected article text"); await expect(link).toHaveAttribute("href", "https://example.com/selected-article");
  await link.click(); await trigger.click();
  dialog = page.getByRole("dialog", { name: "Edit link", exact: true });
  await expect(dialog.getByLabel("Link URL", { exact: true })).toHaveValue("https://example.com/selected-article");
  await dialog.getByLabel("Link URL", { exact: true }).fill("");
  await dialog.getByRole("button", { name: "Save link", exact: true }).click();
  await expect(dialog).toHaveCount(0); await expect(editor.locator("a")).toHaveCount(0);
  await expect(editor).toHaveText("Selected article text");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
