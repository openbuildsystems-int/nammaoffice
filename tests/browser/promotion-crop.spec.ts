import { test, expect, type Page, confirmDialog } from "./dialog-fixture";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import sharp from "sharp";
import { Pool } from "pg";
import { brokenImages, inspectDecodedImages } from "../../scripts/studio/browser-image-checks";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
let publishedSnapshot: { id: string; published_revision: string | null }[] | null = null;
test.beforeEach(async ({ page }) => {
  const url = new URL(config.databaseURL);
  if (url.hostname !== "127.0.0.1" || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Use an isolated local verification database.");
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    await db.query('DELETE FROM "rateLimit"');
    publishedSnapshot = (await db.query("SELECT id,published_revision FROM studio_entries WHERE kind='promotion'")).rows;
    await db.query("UPDATE studio_entries SET published_revision=NULL WHERE kind='promotion'");
  } finally { await db.end(); }
  await page.route(/googletagmanager|google-analytics|connect\.facebook/, route => route.abort());
  const response = await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.member });
  expect(response.status()).toBe(200);
});
test.afterEach(async () => {
  if (!publishedSnapshot) return;
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    await db.query("UPDATE studio_entries SET published_revision=NULL WHERE kind='promotion'");
    for (const row of publishedSnapshot) await db.query("UPDATE studio_entries SET published_revision=$2 WHERE id=$1", [row.id, row.published_revision]);
  } finally { publishedSnapshot = null; await db.end(); }
});

async function publishedPromotion(page: Page, title: string, priority: number, endsAt: string) {
  const media = await (await page.request.get("/api/studio/media")).json();
  const image = media.items.find((item: { status: string }) => item.status === "ready"); expect(image).toBeTruthy();
  const response = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: randomUUID(), kind: "promotion", version: 0, data: { title, coverMediaId: image.id, coverAlt: "Browser legacy event poster", endsAt, priority } } });
  expect(response.status()).toBe(200); const entry = await response.json();
  expect((await page.request.patch(`/api/studio/entries/${entry.id}`, { headers: { origin: config.baseURL }, data: { version: entry.version, action: "publish" } })).status()).toBe(200);
  return entry.id;
}
async function artwork(name: string, color = "#a64a30") {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="1100"><rect width="800" height="1100" fill="${color}"/><rect x="15" y="15" width="770" height="1070" fill="none" stroke="#fff5df" stroke-width="12"/><text x="400" y="150" text-anchor="middle" fill="white" font-family="sans-serif" font-size="46">FICTIONAL POSTER</text><text x="400" y="1000" text-anchor="middle" fill="white" font-family="sans-serif" font-size="30">Full artwork stays visible</text><text x="400" y="1040" text-anchor="middle" fill="white" font-family="sans-serif" font-size="12">${randomUUID()}</text></svg>`;
  return { name, mimeType: "image/png", buffer: await sharp(Buffer.from(svg)).png().toBuffer() };
}
async function readyPoster(page: Page) {
  const preview = page.locator(".promotion-poster-preview img");
  await expect(preview).toHaveAttribute("src", /\/media\/[^/]+\/display$/, { timeout: 30000 });
  await expect(page.getByRole("button", { name: /^(Publish poster|Update poster)$/ })).toBeEnabled();
  return (await preview.getAttribute("src"))!.split("/")[2];
}
async function readPoster(page: Page) {
  await expect(page).toHaveURL(/edit=/);
  const id = new URL(page.url()).searchParams.get("edit");
  return (await page.request.get(`/api/studio/entries/${id}`)).json();
}
async function publishPoster(page: Page) {
  await page.getByRole("button", { name: /^(Publish poster|Update poster)$/ }).click();
  await expect(page.locator('.poster-editor-footer [role="status"]')).toContainText("Your poster is now on the homepage.");
  return readPoster(page);
}

test("logo crop supports drag, keyboard and adjusting a preserved original",async({page})=>{
 await page.goto("/admin/logos?new=1");await page.getByLabel("Client name",{exact:true}).fill(`Crop demo ${Date.now()}`);await page.getByRole("button",{name:"Choose artwork"}).click();await page.getByRole("button",{name:"Upload image",exact:true}).click();
 const bytes=await sharp(Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="#6a8438"/><text x="20" y="210" font-size="20" fill="white">${randomUUID()}</text></svg>`)).png().toBuffer();await page.locator('input[type="file"]').setInputFiles({name:"drag-crop.png",mimeType:"image/png",buffer:bytes});await page.getByLabel("Crop the original").check();
 const selection=page.getByRole("group",{name:"Move crop selection"});const initial=(await selection.boundingBox())!;const handle=(await page.getByRole("button",{name:"Resize crop bottom right"}).boundingBox())!;
 await page.mouse.move(handle.x+handle.width/2,handle.y+handle.height/2);await page.mouse.down();await page.mouse.move(handle.x-65,handle.y-40,{steps:8});await page.mouse.up();expect((await selection.boundingBox())!.width).toBeLessThan(initial.width-30);
 const before=(await selection.boundingBox())!;await selection.focus();await page.keyboard.press("ArrowRight");expect((await selection.boundingBox())!.x).toBeGreaterThan(before.x);
 await page.getByRole("button",{name:"Prepare image",exact:true}).click();await expect(page.getByRole("img",{name:"Processed image preview"})).toBeVisible();await page.getByRole("button",{name:"Use this image"}).click();await page.getByRole("button",{name:"Publish now",exact:true}).click();await expect(page.getByRole("status")).toContainText("Published.");
 const id=new URL(page.url()).searchParams.get("edit");const old=(await(await page.request.get(`/api/studio/entries/${id}`)).json()).draft.mediaId;
 await page.getByRole("button",{name:"Adjust crop",exact:true}).click();await expect(page.getByRole("img",{name:"Original artwork",exact:true})).toBeVisible();await page.getByLabel("Crop shape").selectOption("1");await page.getByRole("button",{name:"Prepare image",exact:true}).click();await expect(page.getByRole("img",{name:"Processed image preview"})).toBeVisible();await page.getByRole("button",{name:"Use this image"}).click();await expect(page.getByRole("status")).toContainText("Draft saved automatically");
 const revised=(await(await page.request.get(`/api/studio/entries/${id}`)).json()).draft.mediaId;expect(revised).not.toBe(old);const publicHome=await(await page.request.get("/")).text();expect(publicHome).toContain(old);expect(publicHome).not.toContain(revised);
 await page.getByRole("button",{name:"Publish changes"}).click();await expect(page.getByRole("status")).toContainText("Published.");expect(await(await page.request.get("/")).text()).toContain(revised);
});

test("a single poster upload stays private until publication and decodes for anonymous visitors after reload", async ({ page, browser, guardNativeDialogs }, info) => {
  await page.goto("/admin/promotions?new=1");
  await expect(page.getByRole("heading", { name: "New poster", exact: true })).toBeVisible();
  const publish = page.getByRole("button", { name: "Publish poster", exact: true });
  await expect(publish).toBeDisabled();
  for (const label of ["Event title", "Display until", "Display from", "Priority", "Poster frame", "Image fit", "Schedule publication"]) await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Revision history", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Choose mobile poster", exact: true })).toHaveCount(0);
  await page.getByLabel("Poster image file", { exact: true }).setInputFiles(await artwork(`Upload-only-poster-${Date.now()}.png`));
  const mediaId = await readyPoster(page);
  const preview = page.locator(".promotion-poster-preview img");
  await expect(preview).toHaveCSS("object-fit", "contain");
  await expect(page.getByRole("button", { name: "Prepare image", exact: true })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Use this image", exact: true })).toHaveCount(0);
  await expect(page.locator(".poster-editor-heading")).toContainText("Draft only. Select Publish poster");
  expect(brokenImages(await inspectDecodedImages(preview))).toEqual([]);
  const visitor = await browser.newContext({ baseURL: config.baseURL });
  const anonymous = await visitor.newPage(); guardNativeDialogs(anonymous);
  try {
  expect((await visitor.request.get(`/media/${mediaId}/display`)).status()).toBe(404);
  await anonymous.goto("/");
  await expect(anonymous.locator(`[src="/media/${mediaId}/display"]`)).toHaveCount(0);
  const entry = await publishPoster(page);
  expect(entry.draft).toMatchObject({ promotionMode: "poster", coverMediaId: mediaId, imageOnly: true, posterFrame: "auto", posterFit: "contain", posterPositionX: 50, posterPositionY: 50, startsAt: "", endsAt: "", mobileMediaId: "", priority: 0 });
  expect(entry.draft.title).toBeTruthy();
  expect((await visitor.request.get(`/media/${mediaId}/display`)).status()).toBe(200);
  expect((await visitor.request.get(`/media/${mediaId}/original`)).status()).toBe(404);
  await anonymous.reload();
  const poster = anonymous.getByRole("complementary", { name: "Featured event", exact: true });
  const image = poster.locator("img");
  await expect(image).toHaveAttribute("src", `/media/${mediaId}/display`);
  await expect(poster.getByText("What’s happening", { exact: true })).toHaveCount(0);
  await expect(poster.getByRole("link")).toHaveCount(0);
  await expect(anonymous.locator("#hero h1")).toBeVisible();
  for (const width of [1440, 390]) {
    await anonymous.setViewportSize({ width, height: 900 }); await image.scrollIntoViewIfNeeded();
    await expect(image).toHaveCSS("object-fit", "contain");
    expect(brokenImages(await inspectDecodedImages(image))).toEqual([]);
    const shape = await image.evaluate((element: HTMLImageElement) => ({ natural: element.naturalWidth / element.naturalHeight, rendered: element.getBoundingClientRect().width / element.getBoundingClientRect().height }));
    expect(shape.rendered).toBeCloseTo(shape.natural, 2);
    expect(await anonymous.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    await anonymous.screenshot({ path: info.outputPath(`poster-full-art-${width}.png`), animations: "disabled" });
    await anonymous.reload(); await expect(image).toHaveAttribute("src", `/media/${mediaId}/display`);
    expect(brokenImages(await inspectDecodedImages(image))).toEqual([]);
  }
  } finally { await visitor.close(); }
});

test("optional poster details autosave privately until Update poster and removal is confirmed", async ({ page }) => {
  await page.goto("/admin/promotions?new=1");
  await page.getByLabel("Poster image file", { exact: true }).setInputFiles(await artwork(`Optional-poster-${Date.now()}.png`, "#2e5a66"));
  await readyPoster(page); const original = await publishPoster(page);
  await page.getByText("Optional details", { exact: true }).click();
  const description = `Accessible poster description ${Date.now()}`;
  await page.getByLabel(/^Poster description/).fill(description);
  await page.getByLabel(/^Poster link/).fill(config.baseURL + "/news");
  await expect.poll(async () => (await (await page.request.get(`/api/studio/entries/${original.id}`)).json()).draft.ctaUrl).toBe(config.baseURL + "/news");
  await page.goto("/");
  const poster = page.getByRole("complementary", { name: "Featured event", exact: true });
  await expect(poster.getByRole("link")).toHaveCount(0);
  await page.goto(`/admin/promotions?edit=${original.id}`);
  await expect(page.getByRole("heading", { name: "Edit poster", exact: true })).toBeVisible();
  await publishPoster(page); await page.goto("/");
  await expect(poster.locator("img")).toHaveAttribute("alt", description);
  await expect(poster.getByRole("link")).toHaveAttribute("href", config.baseURL + "/news");
  await page.goto(`/admin/promotions?edit=${original.id}`);
  await page.getByText("Optional details", { exact: true }).click();
  await page.getByLabel(/^Poster link/).fill("");
  await publishPoster(page); await page.goto("/"); await expect(poster.getByRole("link")).toHaveCount(0);
  await page.goto(`/admin/promotions?edit=${original.id}`);
  await page.getByRole("button", { name: "Remove from homepage", exact: true }).click();
  const dialog = page.getByRole("dialog"); await expect(dialog).toBeVisible();
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect((await (await page.request.get(`/api/studio/entries/${original.id}`)).json()).published_revision).not.toBeNull();
  await page.getByRole("button", { name: "Remove from homepage", exact: true }).click();
  await confirmDialog(page, "Remove this poster?", "Remove poster");
  await page.goto("/"); await expect(poster).toHaveCount(0);
});

test("poster upload errors can retry and pending upload or publication cannot submit twice", async ({ page }) => {
  await page.goto("/admin/promotions?new=1");
  let uploads = 0, publishes = 0, releaseUpload = () => {}, releasePublish = () => {};
  const uploadWait = new Promise<void>(resolve => { releaseUpload = resolve; });
  const publishWait = new Promise<void>(resolve => { releasePublish = resolve; });
  await page.route("**/api/studio/media", async route => {
    if (route.request().method() !== "POST") return route.continue();
    uploads++;
    if (uploads === 1) return route.fulfill({ status: 503, json: { error: "Fixture upload unavailable" } });
    await uploadWait; await route.continue();
  });
  await page.route("**/api/studio/entries/*", async route => {
    if (route.request().method() === "PATCH" && route.request().postDataJSON()?.action === "publish") { publishes++; await publishWait; }
    await route.continue();
  });
  try {
    const file = page.getByLabel("Poster image file", { exact: true });
    await file.setInputFiles(await artwork(`Retry-poster-${Date.now()}.png`, "#716644"));
    await expect(page.getByRole("alert").filter({ hasText: "Fixture upload unavailable" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Publish poster", exact: true })).toBeDisabled();
    await page.getByRole("button", { name: "Try again", exact: true }).click();
    await expect.poll(() => uploads).toBe(2);
    await expect(file).toBeDisabled();
    await expect(page.getByRole("button", { name: "Publish poster", exact: true })).toBeDisabled();
    await file.dispatchEvent("change"); expect(uploads).toBe(2);
    releaseUpload(); await readyPoster(page);
    await page.getByRole("button", { name: "Publish poster", exact: true }).click();
    await expect.poll(() => publishes).toBe(1);
    const pending = page.locator(".studio-heading button.primary");
    await expect(pending).toBeDisabled(); await pending.dispatchEvent("click");
    expect(publishes).toBe(1); releasePublish();
    await expect(page.locator('.poster-editor-footer [role="status"]')).toContainText("Your poster is now on the homepage.");
    expect(uploads).toBe(2); expect(publishes).toBe(1);
  } finally { releaseUpload(); releasePublish(); }
});

test("failed replacements preserve the visible poster and draft recovery stays private until update", async ({ page }) => {
  await page.goto("/admin/promotions?new=1");
  const file = page.getByLabel("Poster image file", { exact: true });
  await file.setInputFiles(await artwork(`Original-poster-${Date.now()}.png`, "#234b40"));
  const originalMedia = await readyPoster(page), original = await publishPoster(page);
  await page.route("**/api/studio/media", route => route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "Fixture replacement upload failed" } }) : route.continue());
  await file.setInputFiles(await artwork(`Replacement-poster-${Date.now()}.png`, "#634778"));
  await expect(page.getByRole("alert").filter({ hasText: "Fixture replacement upload failed" })).toBeVisible();
  await expect(page.locator(".promotion-poster-preview img")).toHaveAttribute("src", `/media/${originalMedia}/display`);
  await expect(page.getByRole("button", { name: "Update poster", exact: true })).toBeEnabled();
  expect((await (await page.request.get(`/api/studio/entries/${original.id}`)).json()).draft.coverMediaId).toBe(originalMedia);
  await page.unroute("**/api/studio/media");
  await page.route("**/api/studio/entries", route => route.request().method() === "POST" ? route.fulfill({ status: 503, json: { error: "Fixture poster save unavailable" } }) : route.continue());
  await page.getByRole("button", { name: "Try again", exact: true }).click();
  const replacement = await readyPoster(page); expect(replacement).not.toBe(originalMedia);
  await expect(page.getByRole("alert").filter({ hasText: "Fixture poster save unavailable" })).toBeVisible();
  await page.reload();
  await expect(page.locator(".promotion-poster-preview img")).toHaveAttribute("src", `/media/${replacement}/display`);
  const liveHtml = await (await page.request.get("/")).text();
  expect(liveHtml).toContain(`/media/${originalMedia}/display`); expect(liveHtml).not.toContain(`/media/${replacement}/display`);
  await page.unroute("**/api/studio/entries"); await publishPoster(page);
  await page.goto("/"); await expect(page.getByRole("complementary", { name: "Featured event", exact: true }).locator("img")).toHaveAttribute("src", `/media/${replacement}/display`);
  expect((await page.request.get(`/media/${originalMedia}/original`)).status()).toBe(200);
  expect((await (await page.request.get(`/api/studio/entries/${original.id}`)).json()).draft.coverMediaId).toBe(replacement);
});

test("a legacy dated poster still disappears from an open homepage when it expires", async ({ page }) => {
  const title = `Legacy expiring event ${Date.now()}`;
  await publishedPromotion(page, title, 1000, new Date(Date.now() + 7000).toISOString());
  await page.goto("/");
  await expect(page.getByRole("heading", { name: title, exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: title, exact: true })).toHaveCount(0, { timeout: 12000 });
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
});
