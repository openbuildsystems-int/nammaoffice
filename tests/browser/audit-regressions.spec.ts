import { expectStudioReady, openStudioGroup } from "./studio-navigation";
import { test, expect, type Page } from "./dialog-fixture";
import fs from "node:fs";
import { Pool } from "pg";
const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async () => {
  const url = new URL(config.databaseURL);
  if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Requires isolated local fixtures.");
  const db = new Pool({ connectionString: config.databaseURL }); await db.query('DELETE FROM "rateLimit"'); await db.end();
});
async function login(page: Page) {
  await page.goto("/admin/login"); await page.getByLabel("Email address").fill(config.users.member.email); await page.getByLabel("Password", { exact: true }).fill(config.users.member.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await expectStudioReady(page);
}
test("sidebar navigation immediately persists the latest draft", async ({ page }) => {
  await login(page); await page.goto("/admin/blogs?new=1"); const title = `Immediate navigation ${Date.now()}`;
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "News", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/news$/);
  const result = await (await page.request.get(`/api/studio/entries?kind=blog&q=${encodeURIComponent(title)}`)).json();
  expect(result.items[0].draft.title).toBe(title);
});
test("failed navigation saves keep the editor open and recovery survives reload", async ({ page }) => {
  await login(page); await page.goto("/admin/blogs?new=1"); const title = `Recover navigation ${Date.now()}`;
  await page.route("**/api/studio/entries", route => route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "Fixture save failure" } }) : route.continue());
  await page.getByLabel("Title", { exact: true }).fill(title);
  await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "News", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "still on this page" })).toBeVisible(); await expect(page).toHaveURL(/new=1/);
  await page.reload(); await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
  await page.unroute("**/api/studio/entries"); await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "News", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/news$/);
  const result = await (await page.request.get(`/api/studio/entries?kind=blog&q=${encodeURIComponent(title)}`)).json(); expect(result.items).toHaveLength(1);
});
test("resource menus refresh after publication changes without reloading the browser", async ({ page }) => {
  const db = new Pool({ connectionString: config.databaseURL });
  const snapshot = (await db.query("SELECT id,published_revision FROM studio_entries WHERE kind IN ('blog','news','case-study')")).rows;
  try {
    await page.goto("/");
    await db.query("UPDATE studio_entries SET published_revision=NULL WHERE kind IN ('blog','news','case-study')");
    await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("link", { name: "Franchise", exact: true }).click();
    await expect(page).toHaveURL(/\/franchise$/);
    await expect(page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Resources", exact: true })).toHaveCount(0);
  } finally { for (const row of snapshot) await db.query("UPDATE studio_entries SET published_revision=$2 WHERE id=$1", [row.id, row.published_revision]); await db.end(); }
});
test("mobile navigation traps focus, blocks background and restores trigger on Escape", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/");
  const trigger = page.getByRole("button", { name: "Open menu", exact: true }); await trigger.click();
  const dialog = page.getByRole("dialog", { name: "Navigation", exact: true }); await expect(dialog).toBeVisible(); await expect(dialog.getByRole("button", { name: "Close menu" })).toBeFocused();
  await dialog.getByRole("link", { name: "NammaOffice - home" }).focus(); await page.keyboard.press("Shift+Tab");
  await expect(dialog.getByRole("link", { name: "Book Now" })).toBeFocused(); await page.keyboard.press("Tab");
  await expect(dialog.getByRole("link", { name: "NammaOffice - home" })).toBeFocused();
  expect(await page.locator("header.nav-neon-border").evaluate(el => (el as HTMLElement).inert)).toBe(true);
  await page.keyboard.press("Escape"); await expect(dialog).toHaveCount(0); await expect(trigger).toBeFocused();
});
test("article editor is named and staff without enquiry access cannot open enquiries", async ({ page }) => {
  await login(page); await page.goto("/admin/blogs?new=1"); await expect(page.getByRole("textbox", { name: "Article content", exact: true })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "Enquiries", exact: true })).toHaveCount(0);
  await page.goto("/admin/enquiries"); await expect(page).toHaveURL(/\/admin\/locations$/);
});
test("navigation waits for an in-flight save and captures edits typed during it", async ({ page }) => {
  await login(page); await page.goto("/admin/blogs?new=1"); const title = `Slow save ${Date.now()}`;
  let started = false, release: () => void = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/studio/entries", async route => { if (route.request().method() === "POST" && !started) { started = true; await wait; } await route.continue(); });
  await page.getByLabel("Title", { exact: true }).fill(title); await page.getByRole("button", { name: "Save draft", exact: true }).click();
  await expect.poll(() => started).toBe(true); await page.getByLabel("Title", { exact: true }).fill(title + " latest");
  await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "News", exact: true }).click();
  await expect(page).toHaveURL(/new=1/); release(); await expect(page).toHaveURL(/\/admin\/news$/);
  const result = await (await page.request.get(`/api/studio/entries?kind=blog&q=${encodeURIComponent(title)}`)).json(); expect(result.items[0].draft.title).toBe(title + " latest");
});
test("browser back preserves an unsaved draft without rewriting the destination", async ({ page }) => {
  await login(page); await openStudioGroup(page, "Content"); await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "Blogs", exact: true }).click();
  await page.getByRole("link", { name: "Add blog post", exact: true }).click(); const title = `Back draft ${Date.now()}`;
  await page.getByLabel("Title", { exact: true }).fill(title); await page.goBack(); await expect(page).toHaveURL(/\/admin\/blogs$/);
  await expect.poll(async () => (await (await page.request.get(`/api/studio/entries?kind=blog&q=${encodeURIComponent(title)}`)).json()).items[0]?.draft.title).toBe(title);
  await expect(page).toHaveURL(/\/admin\/blogs$/);
});
