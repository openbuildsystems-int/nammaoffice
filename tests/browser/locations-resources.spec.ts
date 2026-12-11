import { expectStudioReady, openStudioNavigation } from "./studio-navigation";
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import sharp from "sharp";
import { Pool } from "pg";
const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async () => {
  const u = new URL(config.databaseURL);
  if (!["127.0.0.1", "localhost"].includes(u.hostname) || !u.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Use isolated local fixtures.");
  const db = new Pool({ connectionString: config.databaseURL }); await db.query('DELETE FROM "rateLimit"'); await db.end();
});
async function login(page: Page, role = "member") {
  await page.goto("/admin/login"); await page.getByLabel("Email address").fill(config.users[role].email); await page.getByLabel("Password", { exact: true }).fill(config.users[role].password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click(); await expectStudioReady(page);
}
test("staff can add a new city and centre with a photo, then publish address edits", async ({ page, browser }) => {
  const suffix = Date.now();
  const centre = `Browser centre ${suffix}`;
  const city = `Browser city ${suffix}`;
  await login(page); await page.goto("/admin/locations?new=1");
  await expect(page.locator(".tiptap")).toHaveCount(0);
  await page.getByLabel("Centre name", { exact: true }).fill(centre);
  await page.getByLabel("City", { exact: true }).fill(city);
  await page.getByLabel("Full address").fill(`123 Browser Street, ${city}`);
  await page.getByLabel("Contact phone").fill("+91 9092109213"); await page.getByLabel("Contact email").fill("info@nammaoffice.com");
  await page.getByLabel(/Opening hours/).fill("Mon–Sat: 8 AM – 9 PM"); await page.getByLabel("About this centre", { exact: false }).fill("A centre created through the simplified admin form.");
  await page.getByLabel("Private cabin", { exact: true }).check();
  await page.getByRole("button", { name: "Add photos", exact: true }).click(); await page.getByRole("button", { name: "Upload image", exact: true }).click();
  const png = await sharp({ create: { width: 900, height: 600, channels: 3, background: "#ab7446" } }).png().toBuffer();
  await page.locator('input[type="file"]').setInputFiles({ name: "centre.png", mimeType: "image/png", buffer: png });
  await page.getByRole("button", { name: "Prepare image", exact: true }).click(); await expect(page.getByRole("img", { name: "Processed image preview" })).toBeVisible();
  await page.getByRole("button", { name: "Use this image" }).click(); await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Preview", exact: true }).click(); await expect(page.getByRole("dialog")).toContainText("123 Browser Street"); await page.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Publish now", exact: true }).click(); await expect(page.locator(".studio-alert.success")).toContainText("Published.");
  const reader = await browser.newPage(); await reader.goto(`${config.baseURL}/locations/browser-city-${suffix}/browser-centre-${suffix}`);
  await expect(reader.locator("h1")).toHaveText(centre); await expect(reader.getByText(`123 Browser Street, ${city}`, { exact: true })).toBeVisible();
  await expect(reader.locator('img[src*="/media/"]').first()).toBeVisible();
  await page.getByLabel("Full address").fill(`456 Updated Street, ${city}`); await expect(page.locator(".studio-alert.success")).toContainText("Draft saved automatically");
  await reader.reload(); await expect(reader.getByText(`123 Browser Street, ${city}`, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Publish changes" }).click(); await expect(page.locator(".studio-alert.success")).toContainText("Published.");
  await reader.reload(); await expect(reader.getByText(`456 Updated Street, ${city}`, { exact: true })).toBeVisible();
  await expect(reader.locator(`iframe[title="${centre}, ${city}"]`)).toHaveAttribute("src", /456/);
  await page.setViewportSize({ width: 390, height: 844 }); expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.screenshot({ path: ".local/locations-admin-mobile.png", fullPage: true });
  await reader.close();
});
test("Resources has only direct submenu links on desktop and mobile; every member can manage centres", async ({ page }) => {
  await login(page);
  const kinds = ["blog", "case-study", "news"];
  const fixtures: { id: string; published_revision: string }[] = [];
  for (const kind of kinds) {
    const saved = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: {
      id: crypto.randomUUID(), kind, version: 0, data: {
        title: `Navigation fixture ${kind}`, slug: `navigation-${kind}-${Date.now()}`, excerpt: "Local menu visibility fixture.",
        body: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "Published content for navigation verification." }] }] },
        client: "Test client", challenge: "A challenge", solution: "A solution", results: "A result",
      },
    } });
    expect(saved.ok()).toBeTruthy(); const draft = await saved.json();
    const published = await page.request.patch(`/api/studio/entries/${draft.id}`, { headers: { origin: config.baseURL }, data: { action: "publish", version: draft.version } });
    expect(published.ok()).toBeTruthy(); fixtures.push(await published.json());
  }
  const links = [["Blogs", "/blogs"], ["Client Stories", "/case-studies"], ["News & Videos", "/news"]];
  const db = new Pool({ connectionString: config.databaseURL });
  const snapshot = (await db.query("SELECT id,published_revision,scheduled_revision,scheduled_at,deleted_at,workflow FROM studio_entries WHERE kind=ANY($1::text[])", [kinds])).rows;
  try {
    for (let mask = 0; mask < 8; mask++) {
      await db.query("UPDATE studio_entries SET published_revision=NULL,scheduled_revision=NULL,scheduled_at=NULL WHERE kind=ANY($1::text[])", [kinds]);
      for (const [i, fixture] of fixtures.entries()) {
        await db.query("UPDATE studio_entries SET published_revision=$2,deleted_at=NULL,workflow='draft' WHERE id=$1", [fixture.id, mask & (1 << i) ? fixture.published_revision : null]);
      }
      if (mask === 0) {
        // Neither a scheduled-only story nor a trashed public revision should expose a menu.
        await db.query("UPDATE studio_entries SET scheduled_revision=$2,scheduled_at=now()+interval '1 day',workflow='scheduled' WHERE id=$1", [fixtures[1].id, fixtures[1].published_revision]);
        await db.query("UPDATE studio_entries SET published_revision=$2,deleted_at=now() WHERE id=$1", [fixtures[2].id, fixtures[2].published_revision]);
      }
      await page.setViewportSize({ width: 1280, height: 800 }); await page.goto("/");
      const resources = page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Resources", exact: true });
      if (mask === 0) await expect(resources).toHaveCount(0);
      else {
        await resources.hover(); const menu = page.getByRole("menu", { name: "Resources", exact: true });
        await expect(menu.getByRole("menuitem")).toHaveCount(links.filter((_, i) => mask & (1 << i)).length);
        for (const [i, [label, href]] of links.entries()) {
          const item = menu.getByRole("menuitem", { name: label, exact: true });
          if (mask & (1 << i)) await expect(item).toHaveAttribute("href", href); else await expect(item).toHaveCount(0);
        }
        await page.keyboard.press("Escape");
      }
      await page.setViewportSize({ width: 390, height: 844 }); await page.getByRole("button", { name: "Open menu", exact: true }).click();
      const mobileResources = page.getByRole("button", { name: /Resources/ }).filter({ visible: true });
      if (mask === 0) await expect(mobileResources).toHaveCount(0);
      else {
        await mobileResources.click();
        for (const [i, [label, href]] of links.entries()) {
          const item = page.getByRole("link", { name: label, exact: true }).filter({ visible: true });
          if (mask & (1 << i)) await expect(item).toHaveAttribute("href", href); else await expect(item).toHaveCount(0);
        }
      }
      await page.getByRole("button", { name: "Close menu", exact: true }).click();
    }
  } finally {
    for (const row of snapshot) await db.query("UPDATE studio_entries SET published_revision=$2,scheduled_revision=$3,scheduled_at=$4,deleted_at=$5,workflow=$6 WHERE id=$1", [row.id,row.published_revision,row.scheduled_revision,row.scheduled_at,row.deleted_at,row.workflow]);
    await db.end();
  }
  await page.setViewportSize({ width: 1280, height: 800 }); await page.goto("/");
  for (const [label, href] of links) {
    await page.getByRole("navigation", { name: "Main navigation", exact: true }).getByRole("button", { name: "Resources", exact: true }).hover();
    const menu = page.getByRole("menu", { name: "Resources", exact: true }); await expect(menu.getByRole("menuitem")).toHaveCount(3);
    await expect(menu.getByRole("menuitem", { name: label, exact: true })).toHaveAttribute("href", href);
    await menu.getByRole("menuitem", { name: label, exact: true }).click(); await expect(page).toHaveURL(config.baseURL + href);
  }
  await page.setViewportSize({ width: 390, height: 844 });
  for (const [label, href] of links) {
    await page.getByRole("button", { name: "Open menu", exact: true }).click(); await page.getByRole("button", { name: /Resources/ }).filter({ visible: true }).click();
    await page.getByRole("link", { name: label, exact: true }).filter({ visible: true }).click(); await expect(page).toHaveURL(config.baseURL + href);
  }
  await login(page, "member2"); await expect((await openStudioNavigation(page)).getByRole("link", { name: "Locations", exact: true })).toBeVisible();
  await page.goto("/admin/locations"); await expect(page).toHaveURL(/\/admin\/locations$/);
});
test("testimonials preserve long quotes, support navigation and fit mobile", async ({ page }) => {
  await login(page);
  for (let i = 0; i < 12; i++) {
    const saved = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: crypto.randomUUID(), kind: "testimonial", version: 0, data: { name: `Browser client ${i}`, quote: "A thoughtful workspace for our growing team. ".repeat(16), company: "Browser test company", order: i } } });
    expect(saved.ok()).toBeTruthy(); const e = await saved.json();
    expect((await page.request.patch(`/api/studio/entries/${e.id}`, { headers: { origin: config.baseURL }, data: { action: "publish", version: e.version } })).ok()).toBeTruthy();
  }
  await page.goto("/"); await page.locator("#testimonials").scrollIntoViewIfNeeded();
  const first = page.locator("#testimonial-quotes figure").first(); await first.getByRole("button", { name: "Read full testimonial" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByRole("dialog").locator("blockquote")).toHaveText("A thoughtful workspace for our growing team. ".repeat(16).trim());
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).not.toBeVisible();
  await expect(first.getByRole("button", { name: "Read full testimonial" })).toBeFocused();
  const widths = await page.locator("#testimonial-quotes").evaluate(e => ({ rail:e.clientWidth, card:(e.firstElementChild as HTMLElement).offsetWidth }));
  expect(widths.card / widths.rail).toBeLessThan(.35);
  await page.getByRole("button", { name: "Next testimonial", exact: true }).click(); await expect.poll(() => page.locator("#testimonial-quotes").evaluate(e => e.scrollLeft)).toBeGreaterThan(0);
  await expect(page.getByRole("button", { name: "Previous testimonial", exact: true })).toBeEnabled(); await page.getByRole("button", { name: "Previous testimonial", exact: true }).focus(); await page.keyboard.press("Enter"); await expect.poll(() => page.locator("#testimonial-quotes").evaluate(e => e.scrollLeft)).toBe(0);
  await page.getByRole("button", { name: "Previous testimonial", exact: true }).click();
  await expect.poll(() => page.locator("#testimonial-quotes").evaluate(e => Math.abs(e.scrollWidth - e.clientWidth - e.scrollLeft))).toBeLessThan(4);
  await page.getByRole("button", { name: "Next testimonial", exact: true }).click(); await expect.poll(() => page.locator("#testimonial-quotes").evaluate(e => e.scrollLeft)).toBe(0);
  await page.setViewportSize({ width: 390, height: 844 }); await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Next testimonial", exact: true }).click(); await expect.poll(() => page.locator("#testimonial-quotes").evaluate(e => e.scrollLeft)).toBeGreaterThan(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBeTruthy();
  await page.locator("#testimonial-quotes figure").first().getByRole("button", { name: "Read full testimonial" }).click();
  await expect(page.getByRole("dialog")).toBeVisible(); await page.getByRole("dialog").hover(); await page.mouse.wheel(0, 800);
  await expect.poll(() => page.getByRole("dialog").evaluate(e => e.scrollTop)).toBeGreaterThan(0);
  await page.keyboard.press("Escape"); await expect(page.getByRole("dialog")).not.toBeVisible();
});
