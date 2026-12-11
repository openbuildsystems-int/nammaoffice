import { test, expect, type Page } from "./dialog-fixture";
import { brokenImages, inspectDecodedImages } from "../../scripts/studio/browser-image-checks";
import fs from "node:fs";
import path from "node:path";
import { createHash, randomUUID } from "node:crypto";
import { Pool } from "pg";
import sharp from "sharp";

// Explicit opt-in only: live read-only runs must never alter publication state.
let publicationSnapshot: { id: string; published_revision: string | null }[] | undefined;
const withPoster = process.env.STUDIO_VERIFY_WITH_POSTER === "1";
let fixture: { media: string; entry: string; revision: string } | undefined;
test.beforeAll(async ({ baseURL }) => {
  if (process.env.STUDIO_VERIFY_NO_POSTERS !== "1" && !withPoster) return;
  if (process.env.STUDIO_VERIFY_NO_POSTERS === "1" && withPoster) throw new Error("Choose one isolated poster fixture mode.");
  const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
  const database = new URL(config.databaseURL), base = new URL(baseURL!);
  if (![database.hostname, base.hostname].every(host => ["127.0.0.1", "localhost"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification fixture required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    publicationSnapshot = (await db.query("SELECT id,published_revision FROM studio_entries WHERE kind='promotion'")).rows;
    await db.query("UPDATE studio_entries SET published_revision=NULL WHERE kind='promotion'");
    if (withPoster) {
      fixture = { media: randomUUID(), entry: randomUUID(), revision: randomUUID() };
      const bytes = await sharp({ create: { width: 739, height: 1600, channels: 3, background: "#8f3f31" } }).webp().toBuffer();
      const dir = path.join(config.dataDir, "media", fixture.media); fs.mkdirSync(dir, { recursive: true });
      for (const name of ["original.bin", "thumb.webp", "display.webp"]) fs.writeFileSync(path.join(dir, name), bytes);
      await db.query("INSERT INTO studio_media(id,filename,mime,bytes,sha256,purpose,options,status,variants) VALUES($1,'carousel-readiness-fixture.webp','image/webp',$2,$3,'image',$4,'ready',$5)", [fixture.media, bytes.length, createHash("sha256").update(bytes).digest("hex"), JSON.stringify({ processingVersion: 2, padding: 0, trim: false }), JSON.stringify({ display: { width: 739, height: 1600, bytes: bytes.length }, thumb: { width: 739, height: 1600, bytes: bytes.length } })]);
      const data = JSON.stringify({ promotionMode: "poster", title: "Fictional carousel readiness poster", coverMediaId: fixture.media, coverAlt: "Fictional carousel readiness artwork", imageOnly: true, posterFrame: "auto", posterFit: "contain", startsAt: "", endsAt: "", priority: 0 });
      await db.query("INSERT INTO studio_entries(id,kind,draft,workflow) VALUES($1,'promotion',$2,'published')", [fixture.entry, data]);
      await db.query("INSERT INTO studio_revisions(id,entry_id,data,reason) VALUES($1,$2,$3,'Isolated browser fixture')", [fixture.revision, fixture.entry, data]);
      await db.query("UPDATE studio_entries SET published_revision=$2,last_published_at=now() WHERE id=$1", [fixture.entry, fixture.revision]);
      await db.query("INSERT INTO studio_media_usage(entry_id,media_id,scope) VALUES($1,$2,'published')", [fixture.entry, fixture.media]);
    }
  } finally { await db.end(); }
});
test.afterAll(async () => {
  if (!publicationSnapshot) return;
  const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    if (fixture) {
      await db.query("DELETE FROM studio_media_usage WHERE entry_id=$1", [fixture.entry]);
      await db.query("DELETE FROM studio_revisions WHERE entry_id=$1", [fixture.entry]);
      await db.query("DELETE FROM studio_entries WHERE id=$1", [fixture.entry]);
      await db.query("DELETE FROM studio_media WHERE id=$1", [fixture.media]);
    }
    for (const row of publicationSnapshot) await db.query("UPDATE studio_entries SET published_revision=$2 WHERE id=$1", [row.id, row.published_revision]);
  } finally {
    if (fixture) fs.rmSync(path.join(config.dataDir, "media", fixture.media), { recursive: true, force: true });
    fixture = undefined; publicationSnapshot = undefined; await db.end();
  }
});

const alternatives = [
  "NammaOffice modern coworking interior - Salem",
  "NammaOffice premium workspace - Trichy",
  "NammaOffice managed office - Tirupur",
];
const headlines = ["Build Your Business From", "Where Founders Find Their", "Workspaces That"];
const image = (page: Page, slide: number) => page.locator(`#hero img[alt="${alternatives[slide - 1]}"]`);
const frame = (page: Page, slide: number) => image(page, slide).locator("..");
const dot = (page: Page, slide: number, mobile = false) => {
  const buttons = page.getByRole("button", { name: `Go to slide ${slide}`, exact: true });
  return mobile ? buttons.last() : buttons.first();
};
function mainBackground(url: URL, slide: number) {
  return url.pathname === "/_next/image" && url.searchParams.get("url")?.endsWith(`/hero-slide-${slide}.jpg`) === true && Number(url.searchParams.get("w")) >= 320;
}
function gate() {
  let release = () => {};
  const wait = new Promise<void>(resolve => { release = resolve; });
  return { wait, release };
}
async function visibleScene(page: Page, slide: number) {
  await expect(frame(page, slide)).toHaveAttribute("aria-hidden", "false");
  await expect(frame(page, slide)).toHaveCSS("opacity", "1");
  expect(brokenImages(await inspectDecodedImages(image(page, slide)))).toEqual([]);
  await expect(page.locator("#hero h1")).toContainText(headlines[slide - 1]);
  if (withPoster) {
    const poster = page.locator('#hero [data-hero-poster] aside[aria-label="Featured event"] img');
    await expect(poster).toBeVisible(); expect(brokenImages(await inspectDecodedImages(poster))).toEqual([]);
    const rect = await poster.boundingBox(); expect(rect).not.toBeNull(); expect(rect!.y + rect!.height).toBeLessThanOrEqual(page.viewportSize()!.height + 1);
  }
}
async function start(page: Page, mobile = false) {
  await page.setViewportSize({ width: mobile ? 390 : 1440, height: 900 });
  await page.goto("/", { waitUntil: "domcontentloaded" });
  // Held images prevent waiting for window.load. Server-rendered controls are
  // already visible before hydration, so wait until their client handler exists.
  await expect.poll(() => dot(page, 1, mobile).evaluate(button => Object.keys(button).some(key => {
    if (!key.startsWith("__reactProps$")) return false;
    return typeof (button as unknown as Record<string, { onClick?: unknown }>)[key]?.onClick === "function";
  }))).toBe(true);
  // Hover also pauses autoplay in the narrow viewport; no artificial clock or
  // unrelated delay can turn this into a test of the seven-second timer.
  await page.locator("#hero h1").hover();
  if (!mobile) {
    await page.getByRole("button", { name: "Pause autoplay", exact: true }).click();
    await expect(page.getByRole("button", { name: "Resume autoplay", exact: true })).toBeVisible();
  }
  await visibleScene(page, 1);
}

test("a delayed next background keeps the decoded scene and copy visible until ready", async ({ page }, info) => {
  const delayed = gate();
  let requests = 0;
  await page.route(url => mainBackground(url, 2), async route => { requests++; await delayed.wait; await route.continue(); });
  try {
    await start(page);
    await expect.poll(() => requests).toBeGreaterThan(0);
    await dot(page, 2).click();
    await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "true");
    await expect(page.locator('#hero [role="status"]')).toHaveText("Loading the next workspace image…");
    await visibleScene(page, 1);
    await expect(frame(page, 2)).toHaveAttribute("aria-hidden", "true");
    await expect(dot(page, 1)).toHaveAttribute("aria-current", "true");
    await page.screenshot({ path: info.outputPath("hero-delayed-keeps-current.png"), animations: "disabled" });
    delayed.release();
    await visibleScene(page, 2);
    await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "false");
    await expect(dot(page, 2)).toHaveAttribute("aria-current", "true");
    await page.screenshot({ path: info.outputPath("hero-ready-next.png"), animations: "disabled" });
  } finally { delayed.release(); }
});

test("an image that returns 200 but cannot decode preserves the mobile scene and can retry", async ({ page }, info) => {
  let requests = 0, allowSuccess = false;
  await page.route(url => mainBackground(url, 3), async route => {
    requests++;
    if (allowSuccess) return route.continue();
    await route.fulfill({ status: 200, contentType: "image/jpeg", body: "Fixture: corrupt image bytes" });
  });
  await start(page, true);
  await expect.poll(() => requests).toBeGreaterThan(0);
  await expect.poll(() => image(page, 3).evaluate((element: HTMLImageElement) => element.complete && element.naturalWidth === 0)).toBe(true);
  const initialRequests = requests;
  await dot(page, 3, true).click();
  await expect.poll(() => requests).toBeGreaterThan(initialRequests);
  await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "false");
  await visibleScene(page, 1);
  await expect(frame(page, 3)).toHaveAttribute("aria-hidden", "true");
  await page.screenshot({ path: info.outputPath("hero-failed-mobile-keeps-current.png"), animations: "disabled" });
  const failedRequests = requests;
  allowSuccess = true;
  await dot(page, 3, true).click();
  await expect.poll(() => requests).toBeGreaterThan(failedRequests);
  await visibleScene(page, 3);
  await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "false");
  await page.screenshot({ path: info.outputPath("hero-mobile-retry-decoded.png"), animations: "disabled" });
});

test("rapid slide choices wait for the latest target while an earlier image finishes", async ({ page }, info) => {
  const second = gate(), third = gate();
  await page.route(url => mainBackground(url, 2), async route => { await second.wait; await route.continue(); });
  await page.route(url => mainBackground(url, 3), async route => { await third.wait; await route.continue(); });
  try {
    await start(page);
    await dot(page, 2).click();
    await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "true");
    await dot(page, 3).click();
    await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "true");
    second.release();
    expect(brokenImages(await inspectDecodedImages(image(page, 2)))).toEqual([]);
    await visibleScene(page, 1);
    await expect(frame(page, 2)).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "true");
    await page.screenshot({ path: info.outputPath("hero-rapid-keeps-current.png"), animations: "disabled" });
    third.release();
    await visibleScene(page, 3);
    await expect(frame(page, 2)).toHaveAttribute("aria-hidden", "true");
    await expect(page.locator("#hero")).toHaveAttribute("aria-busy", "false");
  } finally { second.release(); third.release(); }
});

test("autoplay resumes and advances the decoded background while the poster remains visible", async ({ page }, info) => {
  test.skip(!withPoster, "This regression requires the isolated published-poster fixture.");
  await start(page);
  await page.getByRole("button", { name: "Resume autoplay", exact: true }).click();
  // Leaving the hero also releases its hover pause; the fixed header is outside
  // the carousel. Exercise the real seven-second timer rather than a forced state.
  await page.mouse.move(4, 4);
  await expect(dot(page, 2)).toHaveAttribute("aria-current", "true", { timeout: 12000 });
  await visibleScene(page, 2);
  await page.getByRole("button", { name: "Pause autoplay", exact: true }).click();
  await page.screenshot({ path: info.outputPath("poster-autoplay-advances-decoded-background.png"), animations: "disabled" });
});

test("touch Next and Pause Resume keep autoplay working on the mobile poster carousel", async ({ browser, baseURL, guardNativeDialogs }, info) => {
  test.skip(!withPoster, "This regression requires the isolated published-poster fixture.");
  const context = await browser.newContext({ baseURL, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  const page = await context.newPage(); guardNativeDialogs(page);
  try {
    await page.goto("/", { waitUntil: "domcontentloaded" });
    const next = page.getByRole("button", { name: "Next slide", exact: true });
    await expect.poll(() => next.evaluate(button => Object.keys(button).some(key => key.startsWith("__reactProps$") && typeof (button as unknown as Record<string, { onClick?: unknown }>)[key]?.onClick === "function"))).toBe(true);
    await visibleScene(page, 1);
    await next.tap(); await visibleScene(page, 2);
    await page.getByRole("button", { name: "Pause autoplay", exact: true }).tap();
    await page.getByRole("button", { name: "Resume autoplay", exact: true }).tap();
    await expect(page.getByRole("button", { name: "Pause autoplay", exact: true })).toBeVisible();
    await page.screenshot({ path: info.outputPath("touch-poster-resumed.png"), animations: "disabled" });
    // No synthetic mouse move: a real touch user has no cursor to move out of
    // the hero, so a tap must not leave an enduring hover pause behind.
    await expect(dot(page, 3)).toHaveAttribute("aria-current", "true", { timeout: 12000 });
    await visibleScene(page, 3);
    await page.screenshot({ path: info.outputPath("touch-poster-autoplay-advanced.png"), animations: "disabled" });
  } finally { await context.close(); }
});
