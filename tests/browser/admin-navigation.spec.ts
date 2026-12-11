import { test, expect, type Page } from "./dialog-fixture";
import type { APIRequestContext } from "@playwright/test";
import { expectStudioReady, openStudioGroup, openStudioNavigation } from "./studio-navigation";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
let originalModules: string[] | undefined;

async function signIn(request: APIRequestContext, account = "admin") {
  expect((await request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users[account] })).status()).toBe(200);
}

async function login(page: Page, account: string) {
  await page.getByLabel("Email address").fill(config.users[account].email);
  await page.getByLabel("Password", { exact: true }).fill(config.users[account].password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectStudioReady(page);
}

async function grant(request: APIRequestContext, modules: string[]) {
  expect((await request.patch("/api/studio/users", { headers: { origin: config.baseURL }, data: { id: config.users.member2.id, action: "modules", modules } })).status()).toBe(200);
}

test.beforeEach(async ({ request }) => {
  const origin = new URL(config.baseURL), database = new URL(config.databaseURL);
  if (![origin.hostname, database.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification environment required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); } finally { await db.end(); }
  await signIn(request);
  const users = await (await request.get("/api/studio/users")).json();
  originalModules = users.find((user: { id: string }) => user.id === config.users.member2.id).modules;
});

test.afterEach(async ({ request }) => {
  if (originalModules) await grant(request, originalModules);
  originalModules = undefined;
});

test("desktop groups use the keyboard and reveal the active section on deep navigation", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await signIn(page.request); await page.goto("/admin");
  await expect(page).toHaveURL(/\/admin\/proposals$/);
  const nav = await openStudioNavigation(page);
  for (const name of ["Content", "Website", "Settings"]) await expect(nav.getByRole("button", { name, exact: true })).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: "Proposal generator", exact: true })).toHaveAttribute("aria-current", "page");
  await expect(nav.getByRole("link", { name: "Locations", exact: true })).toBeVisible();
  for (const removed of ["Overview", "Enquiries"]) await expect(nav.getByRole("link", { name: removed, exact: true, includeHidden: true })).toHaveCount(0);
  const content = nav.getByRole("button", { name: "Content", exact: true });
  await content.focus(); await page.keyboard.press("Space");
  await expect(content).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("link", { name: "Blogs", exact: true })).toBeVisible();
  await expect(page).toHaveURL(/\/admin\/proposals$/);
  const website = nav.getByRole("button", { name: "Website", exact: true });
  await website.focus(); await page.keyboard.press("Enter");
  await expect(website).toHaveAttribute("aria-expanded", "true");
  await expect(content).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("link", { name: "Blogs", exact: true })).toHaveCount(0);
  await nav.getByRole("link", { name: "Client logos", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/logos$/);
  await expect(nav.getByRole("link", { name: "Client logos", exact: true })).toHaveAttribute("aria-current", "page");
  for (const [route, group, label] of [["/admin/news?new=1", "Content", "News"], ["/admin/promotions?new=1", "Website", "Homepage posters"], ["/admin/security", "Settings", "Account security"]]) {
    await page.goto(route); await expectStudioReady(page);
    await expect(nav.getByRole("button", { name: group, exact: true })).toHaveAttribute("aria-expanded", "true");
    await expect(nav.getByRole("link", { name: label, exact: true })).toHaveAttribute("aria-current", "page");
    await expect(nav.locator('a[aria-current="page"]')).toHaveCount(1);
  }
});

const allLinks = ["proposals", "opportunities", "locations", "blogs", "news", "case-studies", "promotions", "logos", "testimonials", "media", "reimbursements", "ai-review", "users", "audit", "security"];
for (const scenario of [
  { label: "super admin", account: "admin", landing: "proposals", links: allLinks, groups: ["Content", "Website", "Settings"] },
  { label: "admin", account: "manager", landing: "proposals", links: allLinks.filter(id => !["users", "audit"].includes(id)), groups: ["Content", "Website", "Settings"] },
  { label: "proposal employee", account: "sales", landing: "proposals", links: ["proposals", "reimbursements", "ai-review", "security"], groups: ["Settings"] },
  { label: "content employee", account: "member2", grants: ["locations", "blogs", "news", "logos"], landing: "locations", links: ["locations", "blogs", "news", "logos", "security"], groups: ["Content", "Website", "Settings"] },
  { label: "opportunities employee", account: "member2", grants: ["opportunities"], landing: "opportunities", links: ["opportunities", "security"], groups: ["Settings"] },
  { label: "blog-only employee", account: "member2", grants: ["blogs"], landing: "blogs", links: ["blogs", "security"], groups: ["Content", "Settings"] },
  { label: "employee without modules", account: "member2", grants: [], landing: "security", links: ["security"], groups: ["Settings"] },
  { label: "enquiries-only employee", account: "member2", grants: ["enquiries"], landing: "security", links: ["security"], groups: ["Settings"] },
]) test(`${scenario.label} lands in permitted work and sees only permitted menu children`, async ({ page, request }) => {
  if (scenario.grants) await grant(request, scenario.grants);
  await page.goto("/admin/login"); await login(page, scenario.account);
  await expect(page).toHaveURL(`${config.baseURL}/admin/${scenario.landing}`);
  const nav = await openStudioNavigation(page);
  const destinations = new Set(await nav.getByRole("link").evaluateAll(links => links.map(link => link.getAttribute("href")!).filter(href => href.startsWith("/admin/"))));
  for (const group of ["Content", "Website", "Settings"] as const) {
    const button = nav.getByRole("button", { name: group, exact: true });
    if (!scenario.groups.includes(group)) await expect(button).toHaveCount(0);
    else {
      await openStudioGroup(page, group);
      const controlled = await button.getAttribute("aria-controls");
      expect(controlled).toBeTruthy();
      const children = page.locator(`[id="${controlled}"]`).getByRole("link");
      expect(await children.count(), `${group} is not an empty disclosure`).toBeGreaterThan(0);
      for (const child of await children.all()) { await expect(child).toBeVisible(); destinations.add((await child.getAttribute("href"))!); }
    }
  }
  expect([...destinations].sort()).toEqual(scenario.links.map(route => `/admin/${route}`).sort());
  await page.goto("/admin");
  await expect(page).toHaveURL(`${config.baseURL}/admin/${scenario.landing}`);
});

test("sign-in preserves an exact proposal review link and the brand returns to the default workspace", async ({ page, request }) => {
  const boot = await (await request.get("/api/studio/proposals/bootstrap")).json();
  const name = `Navigation review ${randomUUID()}`;
  const response = await request.post("/api/studio/proposals", { headers: { origin: config.baseURL }, data: {
    location_id: boot.locations[0].id,
    inputs: { client_name: name, client_descriptor: "Local navigation verification", seat_count: 10, price_per_seat: 9000, configuration_type: "Managed office", workstation_size: "4 ft × 2 ft", operations: null, amenities: null, terms: boot.settings.terms, requirements: [{ requirement: "Workstations", proposed: "10 workstations", seat_equivalent: 10 }], proposal_date: new Date().toISOString().slice(0, 10), validity_days: 30 },
  } });
  expect(response.status()).toBe(201); const proposal = await response.json();
  try {
    const destination = `/admin/proposals?proposal=${proposal.id}`;
    await page.goto(destination);
    await expect(page).toHaveURL(/\/admin\/login\?returnTo=/);
    expect(new URL(page.url()).searchParams.get("returnTo")).toBe(destination);
    await login(page, "admin");
    await expect(page).toHaveURL(config.baseURL + destination);
    await expect(page.getByRole("heading", { name, exact: true })).toBeVisible();
    await page.locator(".studio-brand").click();
    await expect(page).toHaveURL(/\/admin\/proposals$/);
  } finally {
    expect((await request.post(`/api/studio/proposals/${proposal.id}/archive`, { headers: { origin: config.baseURL }, data: { version: 1 } })).status()).toBe(200);
  }
});

for (const width of [320, 390, 768, 1440]) test(`workspace navigation fits ${width}px and mobile keyboard focus returns safely`, async ({ page }, info) => {
  await page.setViewportSize({ width, height: 844 });
  await signIn(page.request); await page.goto("/admin/news"); await expectStudioReady(page);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  const main = await page.locator(".studio-main").boundingBox();
  expect(main!.y, "Navigation leaves room for the workspace").toBeLessThan(180);
  expect(main!.width).toBeGreaterThan(width < 801 ? width - 35 : width / 2);
  const trigger = page.getByRole("button", { name: "Open workspace menu", exact: true });
  if (width === 1440) {
    await expect(trigger).toHaveCount(0);
    await expect(page.getByRole("navigation", { name: "Studio navigation" })).toBeVisible();
  } else {
    await expect(page.getByRole("navigation", { name: "Studio navigation" })).toHaveCount(0);
    await expect(page.locator(".studio-current-section")).toHaveText("News");
    await trigger.focus(); await page.keyboard.press("Enter");
    const drawer = page.getByRole("dialog", { name: "Workspace menu", exact: true });
    await expect(drawer).toBeVisible();
    await expect(drawer.getByRole("link", { name: "News", exact: true })).toBeFocused();
    const box = await drawer.boundingBox();
    expect(box!.x).toBeGreaterThanOrEqual(0); expect(box!.x + box!.width).toBeLessThanOrEqual(width + 1);
    const focusable = drawer.locator('a[href],button:not([disabled]),[tabindex="0"]').filter({ visible: true });
    await focusable.first().focus(); await page.keyboard.press("Shift+Tab");
    await expect(focusable.last()).toBeFocused(); await page.keyboard.press("Tab");
    await expect(focusable.first()).toBeFocused();
    await page.keyboard.press("Escape"); await expect(drawer).toHaveCount(0); await expect(trigger).toBeFocused();
    await openStudioGroup(page, "Website");
    await drawer.getByRole("link", { name: "Client logos", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/logos$/); await expect(drawer).toHaveCount(0);
    await expect(page.locator(".studio-current-section")).toHaveText("Client logos");
  }
  await page.screenshot({ path: info.outputPath(`workspace-${width}.png`), animations: "disabled" });
});

test("mobile menu preserves unsaved text and visible failure feedback until navigation can save", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await signIn(page.request, "member"); await page.goto("/admin/blogs?new=1");
  let saves = 0;
  await page.route("**/api/studio/entries", route => {
    if (route.request().method() !== "POST") return route.continue();
    saves++; return route.fulfill({ status: 503, json: { error: "Navigation test save unavailable." } });
  });
  await openStudioNavigation(page); await page.keyboard.press("Escape");
  expect(saves, "Opening and closing the menu alone does not save an untouched editor").toBe(0);
  await expect(page).toHaveURL(/\/admin\/blogs\?new=1$/);
  const title = `Mobile guarded draft ${randomUUID()}`;
  try {
    await page.getByLabel("Title", { exact: true }).fill(title);
    await (await openStudioGroup(page, "Content")).getByRole("link", { name: "News", exact: true }).click();
    await expect(page.getByRole("dialog", { name: "Workspace menu", exact: true })).toHaveCount(0);
    await expect(page).toHaveURL(/\/admin\/blogs\?new=1$/);
    await expect(page.getByLabel("Title", { exact: true })).toHaveValue(title);
    await expect(page.getByRole("alert").filter({ hasText: "still on this page" })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "still on this page" })).toBeInViewport();
    await page.unroute("**/api/studio/entries");
    await (await openStudioGroup(page, "Content")).getByRole("link", { name: "News", exact: true }).click();
    await expect(page).toHaveURL(/\/admin\/news$/);
    const entries = await (await request.get(`/api/studio/entries?kind=blog&q=${encodeURIComponent(title)}`)).json();
    expect(entries.items).toHaveLength(1); expect(entries.items[0].draft.title).toBe(title);
  } finally {
    await page.unroute("**/api/studio/entries");
    const entries = await (await request.get(`/api/studio/entries?kind=blog&q=${encodeURIComponent(title)}`)).json();
    for (const entry of entries.items) expect((await request.patch(`/api/studio/entries/${entry.id}`, { headers: { origin: config.baseURL }, data: { action: "archive", version: entry.version } })).status()).toBe(200);
  }
});
