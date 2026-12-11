import { test, expect, type Page, confirmDialog } from "./dialog-fixture";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import { modules, moduleLabels } from "../../lib/studio/permissions";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async ({ page }) => {
  const url = new URL(config.databaseURL);
  if (url.hostname !== "127.0.0.1" || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local fixtures required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); } finally { await db.end(); }
  await signIn(page, "admin");
});

async function signIn(page: Page, key: string) {
  expect((await page.request.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users[key] })).status()).toBe(200);
}
async function setModules(page: Page, granted: string[]) {
  const response = await page.request.patch("/api/studio/users", { headers: { origin: config.baseURL }, data: { id: config.users.member2.id, action: "modules", modules: granted } });
  expect(response.status(), await response.text()).toBe(200);
}
async function memberModules(page: Page): Promise<string[]> {
  const users = await (await page.request.get("/api/studio/users")).json();
  return users.find((user: { id: string }) => user.id === config.users.member2.id).modules;
}

test("blogs-only staff see their section and ready image picker while news and media management stay private", async ({ page, browser, guardNativeDialogs }) => {
  const original = await memberModules(page);
  const staff = await browser.newContext({ baseURL: config.baseURL });
  const member = await staff.newPage(); guardNativeDialogs(member);
  try {
    await setModules(page, ["blogs"]);
    const news = await page.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: randomUUID(), kind: "news", version: 0, data: { title: `Private news ${Date.now()}` } } });
    expect(news.status()).toBe(200); const privateEntry = await news.json();
    await signIn(member, "member2"); await member.goto("/admin");
    const nav = member.getByRole("navigation", { name: "Studio navigation" });
    await expect(nav.getByRole("link", { name: "Blogs", exact: true })).toBeVisible();
    for (const label of ["News", "Case studies", "Client logos", "Testimonials", "Locations", "Media library", "Proposal generator", "Enquiries", "Team & access"]) {
      await expect(nav.getByRole("link", { name: label, exact: true })).toHaveCount(0);
    }
    await expect(nav.locator('a[href="/admin/promotions"]')).toHaveCount(0);
    await expect(member.getByRole("heading", { name: "Blogs", exact: true })).toBeVisible();
    await expect(member.getByRole("heading", { name: "News", exact: true })).toHaveCount(0);
    const status = await (await member.request.get("/api/studio/status")).json();
    expect(status.actor.modules).toEqual(["blogs"]);
    expect(status.counts.every((count: { kind: string }) => count.kind === "blog")).toBe(true);
    for (const path of ["/admin/news", "/admin/media", "/admin/users"]) {
      await member.goto(path); await expect(member).toHaveURL(/\/admin\/blogs$/);
    }
    for (const path of ["/api/studio/entries?kind=news", `/api/studio/entries/${privateEntry.id}`, `/api/studio/entries/${privateEntry.id}?revisions=1`, "/api/studio/media?trash=true", "/api/studio/users"]) {
      expect((await member.request.get(path)).status(), path).toBe(403);
    }
    const forbiddenSave = await member.request.post("/api/studio/entries", { headers: { origin: config.baseURL }, data: { id: privateEntry.id, kind: "blog", version: privateEntry.version, data: { title: "Forged allowed kind" } } });
    expect(forbiddenSave.status()).toBe(403);
    const forgedPage = await member.goto(`/admin/blogs?edit=${privateEntry.id}`);
    expect(forgedPage?.status()).toBe(404); await expect(member.getByText(privateEntry.draft.title, { exact: true })).toHaveCount(0);
    expect((await member.request.post("/api/studio/media", { headers: { origin: config.baseURL }, data: {} })).status()).toBe(403);
    const media = await (await member.request.get("/api/studio/media")).json();
    expect(media.items.length).toBeGreaterThan(0);
    expect(media.items.every((image: { status: string }) => image.status === "ready")).toBe(true);
    const image = media.items[0];
    expect((await member.request.get(`/media/${image.id}/original`)).status()).toBe(404);
    expect((await member.request.patch(`/api/studio/media/${image.id}`, { headers: { origin: config.baseURL }, data: { action: "trash", version: image.version } })).status()).toBe(403);
    await member.goto("/admin/blogs?new=1");
    await expect(member.getByLabel("Title", { exact: true })).toBeVisible();
    for (const trigger of ["Choose cover", "Add gallery image"]) {
      await member.getByRole("button", { name: trigger, exact: true }).click();
      const picker = member.getByRole("dialog", { name: "Choose from your media library", exact: true });
      await expect(picker.getByRole("button", { name: "Choose", exact: true }).first()).toBeVisible();
      await expect(picker.getByRole("button", { name: "Upload image", exact: true })).toHaveCount(0);
      await expect(picker.getByRole("button", { name: "Adjust crop", exact: true })).toHaveCount(0);
      await member.keyboard.press("Escape"); await expect(picker).toHaveCount(0);
    }
  } finally { await setModules(page, original); await staff.close(); }
});

test("mobile Team editor saves individual section grants once, cancels safely and revokes stale sessions", async ({ page, browser, guardNativeDialogs }, info) => {
  const original = await memberModules(page);
  const staff = await browser.newContext({ baseURL: config.baseURL });
  const member = await staff.newPage(); guardNativeDialogs(member);
  let release = () => {};
  try {
    await setModules(page, ["blogs"]); await signIn(member, "member2"); await member.goto("/admin");
    await page.setViewportSize({ width: 390, height: 844 }); await page.goto("/admin/users");
    const row = page.getByRole("row").filter({ hasText: config.users.member2.email });
    const edit = row.getByRole("button", { name: "Edit access", exact: true });
    let mutations = 0;
    page.on("request", request => { if (request.method() === "PATCH" && request.url().endsWith("/api/studio/users") && request.postDataJSON()?.id === config.users.member2.id) mutations++; });
    await edit.click();
    const dialog = page.getByRole("dialog", { name: /Edit access for/ });
    await expect(dialog.getByRole("checkbox")).toHaveCount(modules.length);
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeFocused();
    for (const permission of modules) {
      const choice = dialog.getByRole("checkbox", { name: new RegExp(`^${moduleLabels[permission]} for `) });
      if (permission === "blogs") await expect(choice).toBeChecked(); else await expect(choice).not.toBeChecked();
    }
    const news = dialog.getByRole("checkbox", { name: /^News for / });
    await news.check(); await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
    await expect(dialog).toHaveCount(0); await expect(edit).toBeFocused();
    expect(mutations).toBe(0); expect(await memberModules(page)).toEqual(["blogs"]);
    expect((await member.request.get("/api/studio/entries?kind=blog")).status()).toBe(200);
    await edit.click(); await news.check(); await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0); await expect(edit).toBeFocused(); expect(mutations).toBe(0);
    await edit.click(); await news.check();
    await page.screenshot({ animations: "disabled", path: info.outputPath("section-access-mobile.png") });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
    const pending = new Promise<void>(resolve => { release = resolve; });
    await page.route("**/api/studio/users", async route => {
      if (route.request().method() === "PATCH") await pending;
      await route.continue();
    });
    await dialog.getByRole("button", { name: "Save access", exact: true }).click();
    await expect.poll(() => mutations).toBe(1);
    await expect(dialog.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await dialog.locator("form").dispatchEvent("submit"); await page.keyboard.press("Escape");
    await expect(dialog).toBeVisible(); expect(mutations).toBe(1);
    release(); await expect(dialog).toHaveCount(0); await page.unroute("**/api/studio/users");
    expect((await memberModules(page)).sort()).toEqual(["blogs", "news"]);
    expect((await member.request.get("/api/studio/entries?kind=blog")).status()).toBe(401);
    await member.evaluate(() => window.dispatchEvent(new Event("focus"))); await expect(member).toHaveURL(/\/admin\/login$/);
    await signIn(member, "member2"); await member.goto("/admin/news");
    await expect(member.getByRole("heading", { name: "News", exact: true })).toBeVisible();
    await edit.click(); await news.uncheck(); await confirmDialog(page, /Edit access for/, "Save access");
    expect(mutations).toBe(2); expect(await memberModules(page)).toEqual(["blogs"]);
    await signIn(member, "member2"); expect((await member.request.get("/api/studio/entries?kind=news")).status()).toBe(403);
  } finally { release(); await page.unroute("**/api/studio/users"); await setModules(page, original); await staff.close(); }
});

test("poster-only staff can choose ready library artwork without upload or cropping permissions", async ({ page, browser, guardNativeDialogs }) => {
  const original = await memberModules(page);
  const staff = await browser.newContext({ baseURL: config.baseURL });
  const member = await staff.newPage(); guardNativeDialogs(member);
  try {
    await setModules(page, ["promotions"]); await signIn(member, "member2");
    await member.goto("/admin/promotions?new=1");
    await expect(member.getByRole("heading", { name: "New poster", exact: true })).toBeVisible();
    await expect(member.getByLabel("Poster image file", { exact: true })).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Upload poster", exact: true })).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Publish poster", exact: true })).toBeDisabled();
    await member.getByRole("button", { name: "Choose from media library", exact: true }).click();
    const picker = member.getByRole("dialog", { name: "Choose from your media library", exact: true });
    await expect(picker.getByRole("button", { name: "Upload image", exact: true })).toHaveCount(0);
    await expect(picker.getByRole("button", { name: "Adjust crop", exact: true })).toHaveCount(0);
    await picker.getByRole("button", { name: "Choose", exact: true }).first().click();
    await expect(picker).toHaveCount(0);
    await expect(member.locator(".promotion-poster-preview img")).toHaveAttribute("src", /\/media\/[^/]+\/display$/);
    await expect(member.getByRole("button", { name: "Publish poster", exact: true })).toBeEnabled();
    await expect(member.getByRole("button", { name: "Replace image", exact: true })).toHaveCount(0);
    await expect(member.getByRole("button", { name: "Edit poster image", exact: true })).toHaveCount(0);
    expect((await member.request.post("/api/studio/media", { headers: { origin: config.baseURL }, data: {} })).status()).toBe(403);
    expect((await member.request.get("/api/studio/entries?kind=blog")).status()).toBe(403);
  } finally { await setModules(page, original); await staff.close(); }
});
