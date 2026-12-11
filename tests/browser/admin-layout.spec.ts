import { test, expect, type Page, type APIRequestContext } from "@playwright/test";
import { openStudioGroup, openStudioNavigation } from "./studio-navigation";
import fs from "node:fs";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
let auth: Awaited<ReturnType<APIRequestContext["storageState"]>>;

test.beforeAll(async ({ playwright }) => {
  const origin = new URL(config.baseURL), database = new URL(config.databaseURL);
  if (!["127.0.0.1", "localhost"].includes(origin.hostname) || !["127.0.0.1", "localhost"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Use the isolated local verification environment.");
  // One sign-in for the whole file; layout checks never reset rate limits or
  // alter staff accounts, content, permissions, mail or proposal records.
  const api = await playwright.request.newContext({ baseURL: config.baseURL });
  try {
    const response = await api.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin });
    expect(response.status(), "The local admin can sign in once for these layout checks").toBe(200);
    auth = await api.storageState();
  } finally { await api.dispose(); }
});

test.beforeEach(async ({ context }) => { await context.addCookies(auth.cookies); });

async function openAdmin(page: Page, route: string) {
  await page.goto(route);
  await expect(page.locator(".studio-main h1")).toBeVisible();
  await page.waitForLoadState("networkidle");
}

async function containedWorkspace(page: Page) {
  return page.evaluate(() => {
    const main = document.querySelector<HTMLElement>(".studio-main")!;
    const header = document.querySelector<HTMLElement>(".studio-header")!;
    const mainBox = main.getBoundingClientRect();
    const overflowingSections = Array.from(main.children).filter(el => {
      const rect = el.getBoundingClientRect();
      return rect.left < mainBox.left - 1 || rect.right > mainBox.right + 1;
    }).map(el => el.className);
    return {
      documentOverflow: document.documentElement.scrollWidth > innerWidth + 1,
      mainOverflow: main.scrollWidth > main.clientWidth + 1,
      headerOverflow: header.scrollWidth > header.clientWidth + 1,
      overflowingSections,
    };
  });
}

for (const viewport of [
  { width: 1440, height: 1000, label: "desktop" },
  { width: 768, height: 1000, label: "tablet" },
  { width: 390, height: 844, label: "phone" },
  { width: 320, height: 700, label: "small phone" },
  // A 1440×900 browser at 200% zoom has this CSS layout viewport.
  { width: 720, height: 450, label: "200-percent-zoom reflow" },
]) {
  test(`shared admin pages keep their content and controls contained at ${viewport.label}`, async ({ page }, testInfo) => {
    await page.setViewportSize(viewport);
    for (const route of ["/admin", "/admin/locations", "/admin/media", "/admin/users", "/admin/security", "/admin/audit", "/admin/locations?new=1", "/admin/promotions?new=1", "/admin/proposals"]) {
      await openAdmin(page, route);
      expect(await containedWorkspace(page), route).toEqual({ documentOverflow: false, mainOverflow: false, headerOverflow: false, overflowingSections: [] });
      const nav = await openStudioNavigation(page);
      const currentLink = nav.locator('a[aria-current="page"]');
      await expect(currentLink, `${route}: the current section is identified`).toHaveCount(1);
      expect(await currentLink.evaluate(element => {
        const link = element.getBoundingClientRect(), nav = element.closest("nav")!.getBoundingClientRect();
        return link.left >= nav.left - 1 && link.right <= nav.right + 1 && link.top >= nav.top - 1 && link.bottom <= nav.bottom + 1;
      }), `${route}: the current menu item is visible without hunting through the menu`).toBe(true);
      const drawer = page.getByRole("dialog", { name: "Workspace menu", exact: true });
      if (await drawer.isVisible()) await page.keyboard.press("Escape");
      const undersized = await page.locator('.studio-main input:not([type="checkbox"]):not([type="radio"]):not([type="range"]):not([type="hidden"]), .studio-main select').evaluateAll(elements => elements.filter(element => element.getClientRects().length && element.getBoundingClientRect().height < 36).map(element => element.getAttribute("aria-label") || element.closest("label")?.textContent?.trim() || element.tagName));
      expect(undersized, `${route}: readable text fields and selects`).toEqual([]);
    }
    await page.screenshot({ path: testInfo.outputPath(`admin-${viewport.label.replaceAll(" ", "-")}.png`) });
    const nav = await openStudioGroup(page, "Settings");
    await nav.getByRole("link", { name: "Account security", exact: true }).scrollIntoViewIfNeeded();
    await expect(nav.getByRole("link", { name: "Account security", exact: true })).toBeVisible();
  });
}

test("workspace checkboxes have separate readable labels and keyboard focus", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of ["/admin/locations?new=1"]) {
    await openAdmin(page, route);
    const checkboxes = page.locator('.studio-main input[type="checkbox"]');
    expect(await checkboxes.count()).toBeGreaterThan(0);
    const metrics = await checkboxes.evaluateAll(elements => elements.map(element => {
      const input = element as HTMLInputElement;
      const label = input.closest("label")!;
      const box = input.getBoundingClientRect(), labelBox = label.getBoundingClientRect();
      const walker = document.createTreeWalker(label, NodeFilter.SHOW_TEXT);
      let textNode: Node | null = null;
      while (walker.nextNode()) if (walker.currentNode.textContent?.trim()) { textNode = walker.currentNode; break; }
      const range = document.createRange();
      if (textNode) range.selectNodeContents(textNode);
      const text = textNode ? range.getBoundingClientRect() : null;
      return { label: label.textContent?.trim(), width: box.width, height: box.height, labelHeight: labelBox.height, gap: text ? text.left - box.right : -1 };
    }));
    for (const metric of metrics) {
      expect(metric.width, metric.label).toBeGreaterThanOrEqual(16);
      expect(metric.width, metric.label).toBeLessThanOrEqual(28);
      expect(metric.height, metric.label).toBeGreaterThanOrEqual(16);
      expect(metric.labelHeight, metric.label).toBeGreaterThanOrEqual(32);
      expect(metric.gap, metric.label).toBeGreaterThanOrEqual(6);
    }
    await checkboxes.first().scrollIntoViewIfNeeded();
    await checkboxes.first().focus();
    await expect(checkboxes.first()).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(checkboxes.first()).not.toBeFocused();
  }
});

test("mobile file upload stays inside its dialog and returns keyboard focus on close", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdmin(page, "/admin/media");
  const trigger = page.getByRole("button", { name: "Upload image", exact: true });
  await trigger.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  const file = dialog.locator('input[type="file"]');
  await expect(file).toBeVisible();
  const contained = await file.evaluate(element => {
    const control = element.getBoundingClientRect(), modal = element.closest('[role="dialog"]')!.getBoundingClientRect();
    return control.left >= modal.left && control.right <= modal.right && modal.left >= 0 && modal.right <= innerWidth;
  });
  expect(contained).toBe(true);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(trigger).toBeFocused();
});

test("activity log announces loading, recovers from failure and explains an empty result", async ({ page }) => {
  let completeFirst: () => void = () => {};
  const first = new Promise<void>(resolve => { completeFirst = resolve; });
  let calls = 0;
  await page.route("**/api/studio/audit", async route => {
    calls++;
    if (calls === 1) { await first; await route.fulfill({ status: 503, json: { error: "The activity service is temporarily unavailable." } }); }
    else await route.fulfill({ json: [] });
  });
  await page.goto("/admin/audit");
  await expect(page.locator(".studio-main").getByRole("status")).toContainText(/loading/i);
  completeFirst();
  await expect(page.locator(".studio-main").getByRole("alert")).toContainText("temporarily unavailable");
  await page.getByRole("button", { name: /try again|retry/i }).click();
  await expect(page.locator(".studio-main").getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".studio-main")).toContainText(/no activity|no changes|no events/i);
  expect(calls).toBe(2);
});

test("a long staff name cannot push sign-out or the mobile workspace off screen", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openAdmin(page, "/admin/security");
  await page.locator(".studio-user-name").evaluate(element => { element.textContent = "VeryLongUnbrokenAdministratorNameForResponsiveCoverage"; });
  expect(await containedWorkspace(page)).toEqual({ documentOverflow: false, mainOverflow: false, headerOverflow: false, overflowingSections: [] });
  const signOut = await page.getByRole("button", { name: "Sign out", exact: true }).boundingBox();
  expect(signOut!.x).toBeGreaterThanOrEqual(0);
  expect(signOut!.x + signOut!.width).toBeLessThanOrEqual(390);
});

test("the active menu item stays visible when the workspace changes orientation or height", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await openAdmin(page, "/admin/security");
  const current = page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "Account security", exact: true });
  await expect(current).toHaveAttribute("aria-current", "page");
  for (const viewport of [{ width: 390, height: 844 }, { width: 768, height: 1000 }, { width: 1440, height: 550 }, { width: 1440, height: 1000 }]) {
    await page.setViewportSize(viewport);
    const visibleCurrent = (await openStudioNavigation(page)).getByRole("link", { name: "Account security", exact: true });
    await expect.poll(() => visibleCurrent.evaluate(element => {
      const link = element.getBoundingClientRect(), nav = element.closest("nav")!.getBoundingClientRect();
      return link.left >= nav.left - 1 && link.right <= nav.right + 1 && link.top >= nav.top - 1 && link.bottom <= nav.bottom + 1;
    }), { message: `The current section remains visible at ${viewport.width}×${viewport.height}` }).toBe(true);
    await expect(page).toHaveURL(/\/admin\/security$/);
    if (await page.getByRole("dialog", { name: "Workspace menu", exact: true }).isVisible()) await page.keyboard.press("Escape");
  }
});
