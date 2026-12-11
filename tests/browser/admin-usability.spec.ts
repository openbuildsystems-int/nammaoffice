import { expectStudioReady, openStudioGroup, openStudioNavigation } from "./studio-navigation";
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import { Pool } from "pg";
const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async () => {
  const u = new URL(config.databaseURL);
  if (!["127.0.0.1", "localhost"].includes(u.hostname) || !u.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Use isolated local fixtures.");
  const db = new Pool({ connectionString: config.databaseURL }); await db.query('DELETE FROM "rateLimit"'); await db.end();
});
async function login(page: Page) {
  await page.goto("/admin/login"); await page.getByLabel("Email address").fill(config.users.member.email); await page.getByLabel("Password", { exact: true }).fill(config.users.member.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await expectStudioReady(page);
}
async function editCentre(page: Page) {
  await page.goto("/admin/locations"); await page.locator("tbody tr").filter({ hasText: "Anushka Tower" }).getByRole("link", { name: "Edit", exact: true }).click();
  await expect(page.getByLabel("Centre name", { exact: true })).toHaveValue("Anushka Tower (Fairlands)");
}
test("admin chrome stays fixed and short screens keep the full menu reachable", async ({ page }) => {
  await login(page); await editCentre(page);
  const nav = page.getByRole("navigation", { name: "Studio navigation" }); const header = page.locator(".studio-header");
  const before = { nav: await nav.boundingBox(), header: await header.boundingBox() };
  await page.locator(".studio-main").evaluate(e => { e.scrollTop = 900; });
  expect(await page.locator(".studio-main").evaluate(e => e.scrollTop)).toBeGreaterThan(500);
  expect((await nav.boundingBox())?.y).toBe(before.nav?.y); expect((await header.boundingBox())?.y).toBe(before.header?.y);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  await page.setViewportSize({ width: 1280, height: 600 });
  await openStudioGroup(page, "Website");
  await nav.getByRole("link", { name: "View website", exact: true }).scrollIntoViewIfNeeded();
  await expect(nav.getByRole("link", { name: "View website", exact: true })).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 }); await page.getByLabel("Full address").scrollIntoViewIfNeeded();
  await expect(nav).toHaveCount(0);
  await page.locator(".studio-main").evaluate(e => { e.scrollTop += 500; });
  const mobileMenu = await openStudioNavigation(page);
  await expect(mobileMenu.getByRole("link", { name: "Locations", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
});
test("locations keep the original amenities without CMS customization controls", async ({ page }) => {
  await login(page); await editCentre(page);
  await expect(page.getByText("Amenities at this centre", { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add custom amenity", exact: true })).toHaveCount(0);
  await expect(page.getByRole("checkbox", { name: "High-Speed Wi-Fi", exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Full address")).toBeVisible();
  await page.goto("/locations/salem/fairlands");
  await expect(page.getByText("High-Speed Wi-Fi", { exact: true })).toBeVisible();
  await page.goto("/");
  await expect(page.locator("#amenities").getByRole("heading", { name: "High-speed internet", exact: true })).toBeVisible();
  await expect(page.locator("#amenities").locator("h3")).toHaveCount(12);
});
test("media previews work without disabled overlays or repeated idle requests", async ({ page }) => {
  await login(page);
  const response = await page.request.get("/api/studio/media"); const result = await response.json();
  const ready = result.items.filter((m: { status: string }) => m.status === "ready").slice(0, 2); expect(ready.length).toBeGreaterThan(0);
  let requests = 0;
  await page.route("**/api/studio/media?*", route => { requests++; return route.fulfill({ json: { items: ready, total: ready.length, page: 1 } }); });
  await page.goto("/admin/media"); await expect(page.locator(".studio-media-card")).toHaveCount(ready.length);
  const thumb = page.getByRole("button", { name: `Preview ${ready[0].filename}`, exact: true }); await expect(thumb).toBeEnabled(); await expect(thumb).toHaveCSS("opacity", "1");
  await thumb.click(); await expect(page.getByRole("dialog")).toBeVisible(); await expect(page.getByRole("dialog").getByRole("img")).toBeVisible(); await page.getByRole("button", { name: "Close dialog" }).click();
  await page.clock.install(); await page.clock.fastForward(16000); expect(requests).toBe(1);
  await page.getByRole("button", { name: "Refresh library", exact: true }).click(); await expect.poll(() => requests).toBe(2);
});
test("media errors are recoverable and stale search requests cannot replace current results", async ({ page }) => {
  await login(page); const response = await page.request.get("/api/studio/media"); const result = await response.json();
  let fail = true;
  await page.route("**/api/studio/media?*", async route => {
    if (fail) return route.abort();
    const q = new URL(route.request().url()).searchParams.get("q");
    if (q === "timeout") return;
    if (q === "slow") await new Promise(resolve => setTimeout(resolve, 1000));
    await route.fulfill({ json: q ? { items: [], total: 0, page: 1 } : result }).catch(() => {});
  });
  await page.goto("/admin/media"); await expect(page.locator(".studio-main").getByRole("alert")).toContainText("Could not load images"); await expect(page.getByText("Loading media…", { exact: true })).toHaveCount(0);
  fail = false; await page.getByRole("button", { name: "Try again", exact: true }).click(); await expect(page.locator(".studio-media-card").first()).toBeVisible(); await expect(page.locator(".studio-main").getByRole("alert")).toHaveCount(0);
  await page.getByLabel("Search media").fill("slow"); await page.waitForRequest(r => r.url().includes("q=slow")); await page.getByLabel("Search media").fill("");
  await expect(page.locator(".studio-media-card")).toHaveCount(result.items.length); await page.waitForTimeout(1300); await expect(page.locator(".studio-media-card")).toHaveCount(result.items.length);
  await page.getByLabel("Search media").fill("timeout");
  await expect(page.locator(".studio-main").getByRole("alert")).toContainText("Loading took too long", { timeout: 20000 });
  await expect(page.getByText("Loading media…", { exact: true })).toHaveCount(0);
  await page.getByLabel("Search media").fill(""); await expect(page.locator(".studio-main").getByRole("alert")).toHaveCount(0);
});
