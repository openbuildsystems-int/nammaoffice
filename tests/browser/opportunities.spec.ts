import { test, expect, type Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import { PDFDocument } from "pdf-lib";
import { Pool } from "pg";

const config = JSON.parse(readFileSync(".local/verification.json", "utf8"));
test.use({baseURL:config.baseURL});
const evidence = ".local/opportunities-2026-12-03/screenshots";
const url = new URL(config.databaseURL);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("An isolated verification database is required.");
test.beforeAll(async () => { await mkdir(evidence, { recursive: true }); });
test.beforeEach(async () => { const db = new Pool({ connectionString: config.databaseURL }); await db.query('DELETE FROM "rateLimit"'); await db.end(); });
async function signIn(page: Page) {
  await page.goto("/admin/login"); await page.getByLabel("Email address").fill(config.users.member.email);
  await page.getByLabel("Password", { exact: true }).fill(config.users.member.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/(?!login)/);
}
async function noOverflow(page: Page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth + 1)).toBe(true); }

test("candidate directory searches, filters and paginates the local demonstration profiles", async ({ page }) => {
  expect((await page.goto("/opportunities/talent"))?.status()).toBe(404);
  await signIn(page);
  await page.goto("/opportunities/talent");
  await expect(page.getByRole("heading", { level: 1 })).toContainText("Your next great hire");
  await expect(page.getByText("Preview directory", { exact: false })).toBeVisible();
  await expect(page.getByRole("article")).toHaveCount(12);
  const firstPage = await page.getByRole("article").locator("h3").allTextContents();
  await page.getByRole("navigation", { name: "Candidate pages" }).getByRole("link", { name: "Next", exact: true }).click();
  await expect(page).toHaveURL(/page=2/); await expect(page.getByRole("article")).toHaveCount(12);
  const nextPage = await page.getByRole("article").locator("h3").allTextContents();
  expect(nextPage.every(name => !firstPage.includes(name))).toBe(true);
  await page.getByLabel("Search people or skills").fill("React");
  await page.getByRole("button", { name: "Find talent" }).click();
  await expect(page).not.toHaveURL(/page=2/);
  await expect(page.getByRole("article")).toHaveCount(2);
  await page.getByRole("combobox", { name: "City", exact: true }).selectOption("Salem");
  await page.getByRole("button", { name: "Find talent" }).click();
  await expect(page.getByRole("article")).toHaveCount(1);
  await expect(page.getByRole("article")).toContainText("Arjun Selvam");
  await page.getByRole("link", { name: "Clear filters", exact: true }).click();
  await expect(page.getByLabel("Search people or skills")).toHaveValue("");
  await expect(page.getByRole("combobox", { name: "City", exact: true })).toHaveValue("");
  await page.goto("/opportunities/talent?q=React&city=Salem");
  await page.getByRole("link", { name: "View Arjun Selvam’s profile" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Arjun Selvam");
  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Download resume PDF" }).click();
  expect((await download).suggestedFilename()).toMatch(/\.pdf$/);
  await expect(page.getByText("I'm Interested", { exact: true })).toHaveCount(0);
  await page.screenshot({ path: `${evidence}/candidate-desktop.png`, fullPage: true });
  await page.getByRole("link", { name: "Browse talent", exact: true }).click();
  await expect(page).toHaveURL(/\/opportunities\/talent#talent$/);
  await page.goto("/opportunities/talent?q=no-person-matches-this-query");
  await expect(page.getByRole("heading", { name: "No profiles match just yet." })).toBeVisible();
  await page.getByRole("link", { name: "Browse all profiles" }).click();
  await expect(page.getByRole("article")).toHaveCount(12);
});

test("staff creates a candidate, uploads PDF, previews, publishes, edits and unpublishes", async ({ page, browser }) => {
  const name = `Browser Candidate ${Date.now()}`;
  const pdf = await PDFDocument.create(); pdf.addPage().drawText("Fictional browser verification resume");
  await signIn(page); await page.goto("/admin/opportunities/talent?new=1");
  await page.getByLabel("Candidate name", { exact: true }).fill(name);
  await page.getByLabel("Professional title", { exact: true }).fill("Product designer");
  await page.getByLabel("Profile summary", { exact: false }).fill("Fictional browser test profile with experience in accessible product design.");
  await page.getByLabel("Field of work", { exact: true }).fill("Design"); await page.getByLabel("City", { exact: true }).fill("Salem");
  await page.getByLabel("Years of experience", { exact: false }).fill("3");
  await page.getByLabel("Skills", { exact: true }).fill("Figma, User research"); await page.getByLabel("Skills", { exact: true }).press("Enter");
  await page.locator('input[type="file"]').setInputFiles({ name: "browser-resume.pdf", mimeType: "application/pdf", buffer: Buffer.from(await pdf.save()) });
  await expect(page.getByRole("link", { name: "browser-resume.pdf" })).toBeVisible();
  await page.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(page.getByRole("dialog")).toContainText(name); await expect(page.getByRole("dialog")).toContainText("User research");
  await page.getByRole("button", { name: "Close dialog" }).click();
  await page.screenshot({ path: `${evidence}/cms-candidate-editor.png`, fullPage: true });
  await page.getByRole("button", { name: "Publish now", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Published.");
  const slug = name.toLowerCase().replaceAll(" ", "-"), reader = await browser.newPage();
  expect((await reader.goto(`${config.baseURL}/opportunities/${slug}`))?.status()).toBe(404);
  await signIn(reader);
  await reader.goto(`${config.baseURL}/opportunities/${slug}`); await expect(reader.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.getByLabel("Profile summary", { exact: false }).fill("Private edited summary pending publication.");
  await expect(page.getByRole("status")).toContainText("Draft saved automatically");
  await reader.reload(); await expect(reader.getByText("Private edited summary pending publication.", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Publish changes", exact: true }).click(); await expect(page.getByRole("status")).toContainText("Published.");
  await reader.reload(); await expect(reader.getByText("Private edited summary pending publication.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Unpublish & archive", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Unpublish & archive", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.getByRole("status")).toContainText("Content updated.");
  expect((await reader.goto(`${config.baseURL}/opportunities/${slug}`))?.status()).toBe(404);
  await reader.close();
});

test("Explore works on mobile and desktop; all new pages render images without overflow", async ({ page }) => {
  test.setTimeout(180000);
  const errors: string[] = []; page.on("pageerror", error => errors.push(error.message));
  await signIn(page);
  for (const width of [320, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ["/opportunities/talent", "/opportunities/sample-kavya-raman", "/sherise", "/ishoot"]) {
      await page.goto(path); await expect(page.locator("main h1")).toBeVisible(); await noOverflow(page);
      const images = page.locator("main img");
      for (let i = 0; i < await images.count(); i++) { await images.nth(i).scrollIntoViewIfNeeded(); await expect.poll(() => images.nth(i).evaluate(img => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalWidth > 0)).toBe(true); }
      if ([390, 1440].includes(width)) { await page.evaluate(() => window.scrollTo(0, 0)); await page.screenshot({ path: `${evidence}/${path.split("/").at(-1)}-${width}.png`, fullPage: true }); }
    }
    await page.goto("/opportunities/talent");
    if (width < 1280) { await page.getByRole("button", { name: "Open menu", exact: true }).click(); await page.getByRole("dialog").getByRole("button", { name: /Explore/ }).click(); await expect(page.getByRole("dialog").getByRole("link", { name: /SheRise - Workspaces for Women/ })).toBeVisible(); await page.getByRole("dialog").getByRole("link", { name: /SheRise - Workspaces for Women/ }).click(); }
    else { await page.getByRole("navigation", { name: "Main navigation" }).getByRole("button", { name: "Explore", exact: true }).click(); await page.getByRole("menuitem", { name: /SheRise - Workspaces for Women/ }).click(); }
    await expect(page).toHaveURL(/\/sherise$/); await noOverflow(page);
  }
  expect(errors).toEqual([]);
});
