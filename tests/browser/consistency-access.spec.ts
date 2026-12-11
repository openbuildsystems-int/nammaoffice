import { expectStudioReady, openStudioGroup } from "./studio-navigation";
import { test, expect, type Page } from "./dialog-fixture";
import { confirmDialog } from "./dialog-fixture";
import { contentModules } from "../../lib/studio/permissions";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async ({ page }) => {
  const u = new URL(config.databaseURL);
  if (u.hostname !== "127.0.0.1" || !u.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local database required.");
  const db = new Pool({ connectionString: config.databaseURL }); await db.query('DELETE FROM "rateLimit"'); await db.end();
  await page.route(/googletagmanager|google-analytics|connect\.facebook/, route => route.abort());
  expect((await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.member })).status()).toBe(200);
});
async function action(page: Page, id: string, action: string) {
  const current = await (await page.request.get(`/api/studio/entries/${id}`)).json();
  const result = await page.request.patch(`/api/studio/entries/${id}`, { headers: { origin: config.baseURL }, data: { version: current.version, action } });
  expect(result.status(), await result.text()).toBe(200);
}
test("hero layouts align copy, artwork and controls with the navigation content width", async ({ page }) => {
  const db = new Pool({ connectionString: config.databaseURL });
  const snapshot = (await db.query("SELECT id,published_revision FROM studio_entries WHERE kind='promotion'")).rows;
  let id = "";
  try {
    await db.query("UPDATE studio_entries SET published_revision=NULL WHERE kind='promotion'");
    const media = await (await page.request.get("/api/studio/media")).json();
    const image = media.items.find((m: { status: string }) => m.status === "ready");
    const result = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: randomUUID(), kind: "promotion", version: 0, data: { title: "Container alignment fixture", coverMediaId: image.id, coverAlt: "Local alignment test", imageOnly: true, posterFrame: "portrait", priority: 1000, endsAt: new Date(Date.now() + 86400000).toISOString() } } });
    expect(result.status()).toBe(200); id = (await result.json()).id;
    for (const withPoster of [false, true]) {
      if (withPoster) await action(page, id, "publish");
      for (const viewport of [{ width: 390, height: 900 }, { width: 768, height: 900 }, { width: 1024, height: 900 }, { width: 1440, height: 900 }, { width: 1920, height: 900 }, { width: 844, height: 390 }]) {
        await page.setViewportSize(viewport); await page.goto("/", { waitUntil: "domcontentloaded" });
        await expect(page.locator("#hero h1")).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        const { hero, header } = await page.evaluate(() => {
          const contentBounds = (selector: string) => {
            const element = document.querySelector(selector)!;
            const rect = element.getBoundingClientRect(), style = getComputedStyle(element);
            const left = parseFloat(style.paddingLeft), right = parseFloat(style.paddingRight);
            return { x: rect.x + left, width: rect.width - left - right };
          };
          return { hero: contentBounds("[data-hero-container]"), header: contentBounds("header .content-width") };
        });
        // Compare actual content edges, not unlike outer/inner container boxes.
        expect(Math.abs(hero.x - header.x)).toBeLessThan(1);
        expect(Math.abs(hero.x + hero.width - header.x - header.width)).toBeLessThan(1);
        const heading = (await page.locator("#hero h1").boundingBox())!;
        expect(heading.x).toBeGreaterThanOrEqual(hero.x); expect(heading.x + heading.width).toBeLessThanOrEqual(hero.x + hero.width + 1);
        if (withPoster) {
          const image = page.getByRole("complementary", { name: "Featured event" }).locator("img"); await expect(image).toBeVisible();
          await expect.poll(() => image.evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth > 0)).toBe(true);
          const box = (await image.boundingBox())!;
          const navigation = (await page.locator("header.nav-neon-border").boundingBox())!;
          expect(box.x).toBeGreaterThanOrEqual(hero.x); expect(box.x + box.width).toBeLessThanOrEqual(hero.x + hero.width + 1);
          expect(box.y).toBeGreaterThanOrEqual(navigation.y + navigation.height - 1);
          expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
          for (const control of await page.locator('#hero button, #hero a').all()) {
            await expect(control).toBeVisible();
            const bounds = (await control.boundingBox())!;
            expect(bounds.x).toBeGreaterThanOrEqual(hero.x);
            expect(bounds.x + bounds.width).toBeLessThanOrEqual(hero.x + hero.width + 1);
            expect(bounds.y).toBeGreaterThanOrEqual(navigation.y + navigation.height - 1);
            expect(bounds.y + bounds.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
          }
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
      }
    }
  } finally {
    // Cleanup must survive a browser timeout: its request context may already
    // be disposed, while the isolated database connection remains available.
    try {
      if (id) {
        await db.query("UPDATE studio_entries SET published_revision=NULL,workflow='archived' WHERE id=$1", [id]);
        await db.query("DELETE FROM studio_media_usage WHERE entry_id=$1 AND scope='published'", [id]);
      }
    } finally {
      try { for (const row of snapshot) await db.query("UPDATE studio_entries SET published_revision=$2 WHERE id=$1", [row.id, row.published_revision]); }
      finally { await db.end(); }
    }
  }
});
test("published centres update franchise counts, city totals and the homepage story", async ({ page }) => {
  const initial = await (await page.request.get("/api/public/locations")).json();
  const entries = await (await page.request.get("/api/studio/entries?kind=location")).json();
  const source = await (await page.request.get(`/api/studio/entries/${entries.items.find((entry: { published_revision: string | null }) => entry.published_revision).id}`)).json();
  const ids: string[] = []; const city = `Test city ${Date.now()}`;
  async function counts(centres: number, cities: number) {
    await page.evaluate(() => window.dispatchEvent(new Event("focus")));
    await expect(page.getByText("Operating centres", { exact: true }).locator("..").locator(".display")).toHaveText(String(centres));
    for (const label of await page.getByText("Cities live", { exact: true }).all()) await expect(label.locator("..").locator(".display")).toHaveText(String(cities));
  }
  try {
    await page.goto("/franchise"); await counts(initial.locations.length, initial.cities.length);
    for (let i = 0; i < 2; i++) {
      const title = `Consistency centre ${Date.now()} ${i}`;
      const saved = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: randomUUID(), kind: "location", version: 0, data: { ...source.draft, title, slug: title.toLowerCase().replaceAll(" ", "-"), location: { ...source.draft.location, cityName: city, citySlug: city.toLowerCase().replaceAll(" ", "-") } } } });
      expect(saved.status()).toBe(200); const id = (await saved.json()).id; ids.push(id);
      await counts(initial.locations.length + i, initial.cities.length + (i ? 1 : 0));
      await action(page, id, "publish"); await counts(initial.locations.length + i + 1, initial.cities.length + 1);
    }
    await page.goto("/"); await expect(page.locator("#about strong")).toHaveText(`${initial.locations.length + 2} centres`); await expect(page.locator("#about")).toContainText(city); await expect(page.locator("footer")).toContainText(city);
    await page.goto("/franchise");
    for (const [i, id] of ids.entries()) { await action(page, id, "archive"); await counts(initial.locations.length + 1 - i, initial.cities.length + (i ? 0 : 1)); }
    ids.length = 0;
  } finally { for (const id of ids) await action(page, id, "archive"); }
});
test("changing a staff role signs out an open admin tab and applies the new permissions", async ({ page, browser, guardNativeDialogs }) => {
  const admin = await browser.newContext({ baseURL: config.baseURL });
  expect((await admin.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin })).status()).toBe(200);
  const team = await admin.newPage();
  guardNativeDialogs(team);
  try {
    await team.goto("/admin/users");
    const row = team.getByRole("row").filter({ hasText: config.users.member.email });
    await page.goto("/admin"); await expectStudioReady(page);
    await row.getByRole("combobox").selectOption("admin");
    await confirmDialog(team, /Change role for/, "Apply role");
    await expect(team.getByRole("status").filter({ hasText: "Account updated." })).toBeVisible();
    await expect.poll(async () => { await page.evaluate(() => window.dispatchEvent(new Event("focus"))).catch(() => {}); return new URL(page.url()).pathname; }).toBe("/admin/login");
    await page.getByLabel("Email address").fill(config.users.member.email); await page.getByLabel("Password", { exact: true }).fill(config.users.member.password); await page.getByRole("button", { name: "Sign in", exact: true }).click();
    await expectStudioReady(page);
    await openStudioGroup(page, "Settings");
    await expect(page.getByRole("link", { name: "Team & access", exact: true })).toBeVisible();
    await page.goto("/admin/users"); await expect(page).toHaveURL(/\/admin\/users$/);
    expect((await page.request.get("/api/studio/users")).status()).toBe(200);
    await row.getByRole("button", { name: "Disable", exact: true }).click();
    await confirmDialog(team, /Disable/, "Disable account");
    await expect(row.getByText("Disabled", { exact: true })).toBeVisible();
    await expect.poll(async () => { await page.evaluate(() => window.dispatchEvent(new Event("focus"))).catch(() => {}); return new URL(page.url()).pathname; }).toBe("/admin/login");
    expect((await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.member })).status()).toBe(403);
    await row.getByRole("button", { name: "Enable", exact: true }).click();
    await expect(row.getByText("Active", { exact: true })).toBeVisible();
    expect((await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.member })).status()).toBe(200);
    expect((await page.request.get("/api/studio/users")).status()).toBe(200);
  } finally {
    expect((await admin.request.patch("/api/studio/users", { headers: { origin: config.baseURL }, data: { id: config.users.member.id, action: "enable" } })).status()).toBe(200);
    expect((await admin.request.patch("/api/studio/users", { headers: { origin: config.baseURL }, data: { id: config.users.member.id, action: "role", role: "member" } })).status()).toBe(200);
    expect((await admin.request.patch("/api/studio/users", { headers: { origin: config.baseURL }, data: { id: config.users.member.id, action: "modules", modules: [...contentModules] } })).status()).toBe(200);
    await admin.close();
  }
});
