import { test, expect, type Page } from "./dialog-fixture";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";
import { brokenImages, inspectDecodedImages } from "../../scripts/studio/browser-image-checks";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const actualPoster = ".local/head-poster-redesign/current-poster.webp";
const viewports = [{ width: 1440, height: 900 }, { width: 1440, height: 650 }, { width: 768, height: 1024 }, { width: 390, height: 844 }, { width: 320, height: 568 }, { width: 844, height: 390 }, { width: 1920, height: 900 }, { width: 1024, height: 900 }];
const backgroundAlts = ["NammaOffice modern coworking interior - Salem", "NammaOffice premium workspace - Trichy", "NammaOffice managed office - Tirupur"];
async function pausedCarousel(page: Page) {
  const pause = page.getByRole("button", { name: "Pause autoplay", exact: true });
  await expect.poll(() => pause.evaluate(button => Object.keys(button).some(key => key.startsWith("__reactProps$") && typeof (button as unknown as Record<string, { onClick?: unknown }>)[key]?.onClick === "function"))).toBe(true);
  await pause.click(); await expect(page.getByRole("button", { name: "Resume autoplay", exact: true })).toBeVisible();
  await expect(page.locator(`#hero img[alt="${backgroundAlts[0]}"]`).locator("..")).toHaveCSS("opacity", "1");
}
let snapshot: { id: string; published_revision: string | null }[] | undefined;
let mediaId: string | undefined, entryId: string | undefined;
test.beforeEach(async ({ request, page, baseURL }) => {
  const database = new URL(config.databaseURL), base = new URL(baseURL!);
  if (![database.hostname, base.hostname].every(host => ["127.0.0.1", "localhost"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification fixture required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits");
    snapshot = (await db.query("SELECT id,published_revision FROM studio_entries WHERE kind='promotion'")).rows;
    await db.query("UPDATE studio_entries SET published_revision=NULL WHERE kind='promotion'");
  } finally { await db.end(); }
  expect((await request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin })).status()).toBe(200);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
  await page.route(/googletagmanager|google-analytics|connect\.facebook/, route => route.abort());
});
test.afterEach(async () => {
  if (!snapshot) return;
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    if (entryId) {
      await db.query("DELETE FROM studio_media_usage WHERE entry_id=$1", [entryId]);
      await db.query("DELETE FROM studio_slugs WHERE entry_id=$1", [entryId]);
      await db.query("DELETE FROM studio_revisions WHERE entry_id=$1", [entryId]);
      await db.query("DELETE FROM studio_entries WHERE id=$1", [entryId]);
      await db.query("DELETE FROM studio_audit WHERE entity_id=$1", [entryId]);
    }
    if (mediaId) await db.query("DELETE FROM studio_media WHERE id=$1", [mediaId]);
    for (const row of snapshot) await db.query("UPDATE studio_entries SET published_revision=$2 WHERE id=$1", [row.id, row.published_revision]);
  } finally {
    await db.end();
    if (mediaId) fs.rmSync(path.join(config.dataDir, "media", mediaId), { recursive: true, force: true });
    snapshot = undefined; mediaId = undefined; entryId = undefined;
  }
});

for (const fixture of [{ name: "portrait", width: 739, height: 1600 }, { name: "landscape", width: 1200, height: 675 }, { name: "square", width: 900, height: 900 }]) {
  test(`${fixture.name} poster fits the visible carousel and navigation width across eight viewport sizes`, async ({ page, request }, info) => {
    test.setTimeout(90000);
    mediaId = randomUUID(); entryId = randomUUID();
    const { width, height } = fixture;
    const bytes = await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#8f3f31"/><rect x="12" y="12" width="${width - 24}" height="${height - 24}" fill="none" stroke="#ffebbd" stroke-width="16"/><text x="50%" y="90" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="35">FULL TOP EDGE</text><text x="50%" y="50%" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="40">FICTIONAL ${fixture.name.toUpperCase()}</text><text x="50%" y="${height - 45}" text-anchor="middle" fill="#fff" font-family="sans-serif" font-size="30">FULL BOTTOM EDGE</text></svg>`)).webp().toBuffer();
    const dir = path.join(config.dataDir, "media", mediaId); fs.mkdirSync(dir, { recursive: true });
    for (const variant of ["original.bin", "thumb.webp", "display.webp"]) fs.writeFileSync(path.join(dir, variant), bytes);
    const db = new Pool({ connectionString: config.databaseURL });
    try {
      await db.query("INSERT INTO studio_media(id,filename,mime,bytes,sha256,purpose,options,status,variants) VALUES($1,$2,'image/webp',$3,$4,'image',$5,'ready',$6)", [mediaId, `fictional-${fixture.name}.webp`, bytes.length, createHash("sha256").update(bytes).digest("hex"), JSON.stringify({ processingVersion: 2, padding: 0, trim: false }), JSON.stringify({ display: { width, height, bytes: bytes.length }, thumb: { width, height, bytes: bytes.length } })]);
    } finally { await db.end(); }
    const linked = fixture.name === "landscape";
    const response = await request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: entryId, kind: "promotion", version: 0, data: { promotionMode: "poster", title: `Fictional ${fixture.name} poster`, coverMediaId: mediaId, coverAlt: "Complete fictional poster artwork", ctaUrl: linked ? `${config.baseURL}/news` : "" } } });
    expect(response.status()).toBe(200); const entry = await response.json();
    expect((await request.patch(`/api/studio/entries/${entryId}`, { headers: { origin: config.baseURL }, data: { version: entry.version, action: "publish" } })).status()).toBe(200);
    const hero = page.locator("#hero"), poster = hero.getByRole("complementary", { name: "Featured event", exact: true }), image = poster.locator("picture img");
    const metrics = [];
    for (const viewport of viewports) {
      await page.setViewportSize(viewport); expect((await page.goto("/", { waitUntil: "domcontentloaded" }))?.status()).toBe(200);
      await expect(hero).toHaveAttribute("data-hero-layout", "poster"); await expect(hero).toHaveAttribute("aria-roledescription", "carousel");
      await pausedCarousel(page);
      expect(brokenImages(await inspectDecodedImages(image))).toEqual([]);
      await expect(image).toHaveAttribute("src", `/media/${mediaId}/display`); await expect(image).toHaveCSS("object-fit", "contain");
      await expect(hero.getByRole("button", { name: /^Go to slide/ })).toHaveCount(3);
      const backgrounds = hero.locator('img[alt*="coworking interior"], img[alt*="premium workspace"], img[alt*="managed office"]');
      await expect(backgrounds).toHaveCount(3); expect(brokenImages(await inspectDecodedImages(backgrounds))).toEqual([]);
      const shape = await image.evaluate((element: HTMLImageElement) => {
        const bounds = element.getBoundingClientRect(), card = element.closest("aside")!.getBoundingClientRect();
        const header = document.querySelector("header.nav-neon-border")!.getBoundingClientRect();
        const navigation = document.querySelector("header .content-width")!;
        const navigationBounds = navigation.getBoundingClientRect(), navigationStyle = getComputedStyle(navigation);
        const grid = document.querySelector("[data-hero-container]")!.getBoundingClientRect();
        const unobscured = [0.08, 0.5, 0.92].every(x => [0.04, 0.5, 0.96].every(y => document.elementFromPoint(bounds.left + bounds.width * x, bounds.top + bounds.height * y) === element));
        return { width: bounds.width, height: bounds.height, top: bounds.top, bottom: bounds.bottom, left: bounds.left, right: bounds.right, cardTop: card.top, cardBottom: card.bottom, headerBottom: header.bottom, navigationLeft: navigationBounds.left + parseFloat(navigationStyle.paddingLeft), navigationRight: navigationBounds.right - parseFloat(navigationStyle.paddingRight), gridLeft: grid.left, gridRight: grid.right, unobscured, naturalWidth: element.naturalWidth, naturalHeight: element.naturalHeight, fullWidth: document.documentElement.scrollWidth, viewport: innerWidth, heroBottom: document.querySelector("#hero")!.getBoundingClientRect().bottom };
      });
      expect(shape.naturalWidth).toBe(width); expect(shape.naturalHeight).toBe(height); expect(shape.width / shape.height).toBeCloseTo(width / height, 2);
      expect(shape.fullWidth).toBeLessThanOrEqual(viewport.width + 1);
      expect(shape.width).toBeGreaterThan(30); expect(shape.height).toBeGreaterThan(30);
      expect(shape.top).toBeGreaterThanOrEqual(shape.headerBottom); expect(shape.cardTop).toBeGreaterThanOrEqual(shape.headerBottom);
      expect(shape.bottom).toBeLessThanOrEqual(viewport.height + 1); expect(shape.cardBottom).toBeLessThanOrEqual(viewport.height + 1);
      expect(shape.left).toBeGreaterThanOrEqual(0); expect(shape.right).toBeLessThanOrEqual(viewport.width + 1); expect(shape.heroBottom).toBeLessThanOrEqual(viewport.height + 1);
      expect(Math.abs(shape.gridLeft - shape.navigationLeft), "Hero and menu share their left content edge").toBeLessThan(1);
      expect(Math.abs(shape.gridRight - shape.navigationRight), "Hero and menu share their right content edge").toBeLessThan(1);
      expect(shape.left).toBeGreaterThanOrEqual(shape.navigationLeft - 1); expect(shape.right).toBeLessThanOrEqual(shape.navigationRight + 1);
      expect(shape.unobscured, "The header, controls and floating buttons must not cover the poster").toBe(true);
      if (viewport.width === 320) {
        const book = (await hero.getByRole("link", { name: "Book Now", exact: true }).boundingBox())!, explore = (await hero.getByRole("link", { name: "Explore centres", exact: true }).boundingBox())!;
        expect(Math.abs(book.y - explore.y), "Compact actions share one row to preserve space for the complete artwork").toBeLessThanOrEqual(1);
      }
      if (linked) { await expect(poster.getByRole("link")).toHaveAttribute("href", `${config.baseURL}/news`); await expect(poster.getByRole("link")).toHaveAccessibleName(/\S/); }
      else await expect(poster.getByRole("link")).toHaveCount(0);
      metrics.push({ viewportSize: viewport, ...shape });
      await page.screenshot({ path: info.outputPath(`${fixture.name}-${viewport.width}x${viewport.height}-viewport.png`), animations: "disabled" });
      // The original carousel remains interactive while the poster stays visible.
      await hero.getByRole("button", { name: "Go to slide 2", exact: true }).click();
      await expect(hero.locator(`img[alt="${backgroundAlts[1]}"]`).locator("..")).toHaveAttribute("aria-hidden", "false");
      await expect(hero.locator(`img[alt="${backgroundAlts[1]}"]`).locator("..")).toHaveCSS("opacity", "1");
      await expect(hero.locator("h1")).toContainText("Where Founders Find Their");
      await expect(image).toBeVisible(); expect(brokenImages(await inspectDecodedImages(image))).toEqual([]);
    }
    fs.writeFileSync(info.outputPath(`${fixture.name}-geometry.json`), JSON.stringify(metrics, null, 2));
    if (fixture.name === "portrait" && fs.existsSync(actualPoster)) {
      const actual = await sharp(actualPoster).metadata(); expect([actual.width, actual.height]).toEqual([width, height]);
      await page.route(`**/media/${mediaId}/display`, route => route.fulfill({ status: 200, contentType: "image/webp", path: actualPoster }));
      for (const viewport of viewports) {
        await page.setViewportSize(viewport); await page.goto("/"); await pausedCarousel(page);
        expect(brokenImages(await inspectDecodedImages(image))).toEqual([]);
        await page.screenshot({ path: info.outputPath(`actual-uploaded-poster-${viewport.width}x${viewport.height}-viewport.png`), animations: "disabled" });
      }
    }
    // A fresh anonymous reload must preserve the published artwork and metadata.
    await page.reload(); await expect(hero).toHaveAttribute("data-hero-layout", "poster"); expect(brokenImages(await inspectDecodedImages(image))).toEqual([]);
    if (fixture.name === "landscape") {
      // Existing explicit framing stays intentional; the new viewport sizing
      // must not silently replace a legacy crop with the artwork's natural ratio.
      const current = await (await request.get(`/api/studio/entries/${entryId}`)).json();
      const updated = await request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: entryId, kind: "promotion", version: current.version, data: { ...current.draft, promotionMode: "advanced", posterFrame: "square", posterFit: "cover", posterPositionX: 20, posterPositionY: 75 } } });
      expect(updated.status()).toBe(200); const saved = await updated.json();
      expect((await request.patch(`/api/studio/entries/${entryId}`, { headers: { origin: config.baseURL }, data: { version: saved.version, action: "publish" } })).status()).toBe(200);
      for (const viewport of [viewports[0], viewports[3]]) {
        await page.setViewportSize(viewport); await page.goto("/"); await pausedCarousel(page);
        expect(brokenImages(await inspectDecodedImages(image))).toEqual([]); await expect(image).toHaveCSS("object-fit", "cover"); await expect(image).toHaveCSS("object-position", "20% 75%");
        const bounds = (await image.boundingBox())!; expect(bounds.width / bounds.height).toBeCloseTo(1, 2); expect(bounds.y + bounds.height).toBeLessThanOrEqual(viewport.height + 1);
        await page.screenshot({ path: info.outputPath(`legacy-square-frame-${viewport.width}x${viewport.height}.png`), animations: "disabled" });
      }
    }
  });
}

test("without a published poster the decoded workspace carousel remains available", async ({ page }, info) => {
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 }); await page.goto("/");
    await expect(page.locator('#hero[data-hero-layout="poster"]')).toHaveCount(0);
    await expect(page.locator("#hero h1")).toContainText("Build Your Business From");
    expect(brokenImages(await inspectDecodedImages(page.locator('#hero img[alt="NammaOffice modern coworking interior - Salem"]')))).toEqual([]);
    await expect(page.getByRole("button", { name: "Go to slide 1", exact: true }).filter({ visible: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await page.screenshot({ path: info.outputPath(`no-poster-carousel-${width}.png`), animations: "disabled" });
  }
});
