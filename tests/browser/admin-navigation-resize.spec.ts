import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { expectStudioReady, openStudioNavigation } from "./studio-navigation";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));

test.beforeEach(async ({ page }) => {
  const origin = new URL(config.baseURL), database = new URL(config.databaseURL);
  if (![origin.hostname, database.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification environment required.");
  expect((await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin })).status()).toBe(200);
});

test("an open mobile drawer closes on desktop resize and restores navigation, focus and scrolling", async ({ page }, info) => {
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    await page.goto("/admin/blogs?new=1"); await expectStudioReady(page);
    await page.screenshot({ path: info.outputPath(`workspace-${width}-closed.png`), animations: "disabled" });
    const nav = await openStudioNavigation(page);
    await expect(nav.getByRole("link", { name: "Blogs", exact: true })).toBeFocused();
    await page.screenshot({ path: info.outputPath(`workspace-${width}-open.png`), animations: "disabled" });
    await page.setViewportSize({ width: 1440, height: 900 });
    await expect(page.getByRole("dialog", { name: "Workspace menu", exact: true })).toHaveCount(0);
    const desktop = page.getByRole("navigation", { name: "Studio navigation", exact: true });
    await expect(desktop).toBeVisible();
    await expect(desktop.getByRole("link", { name: "Blogs", exact: true })).toBeFocused();
    await expect(desktop.getByRole("link", { name: "Blogs", exact: true })).toHaveAttribute("aria-current", "page");
    await expect(page.getByRole("button", { name: "Open workspace menu", exact: true })).toHaveCount(0);
    const main = page.locator(".studio-main");
    await main.hover(); await page.mouse.wheel(0, 700);
    await expect.poll(() => main.evaluate(element => element.scrollTop)).toBeGreaterThan(200);
    await desktop.getByRole("link", { name: "News", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/news$/);
  }
  await page.screenshot({ path: info.outputPath("workspace-1440-desktop.png"), animations: "disabled" });
});

test("a 320px location table scrolls horizontally while keeping its accessible Actions label", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  await page.goto("/admin/locations"); await expectStudioReady(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  await expect(page.getByRole("columnheader", { name: "Actions", exact: true })).toHaveCount(1);
  const table = page.locator(".studio-scroll").filter({ has: page.getByRole("table") }).first();
  expect(await table.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(true);
  await table.hover(); await page.mouse.wheel(700, 0);
  await expect.poll(() => table.evaluate(element => element.scrollLeft)).toBeGreaterThan(0);
  await expect(table.getByRole("link", { name: "Edit", exact: true }).first()).toBeInViewport();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});
