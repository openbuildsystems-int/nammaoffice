import { expectStudioReady, openStudioGroup } from "./studio-navigation";
import { test, expect, type Page } from "@playwright/test";
import fs from "node:fs";
import { Pool } from "pg";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
test.beforeEach(async () => {
  const url = new URL(config.databaseURL);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated fixtures required");
  const db = new Pool({ connectionString: config.databaseURL });
  await db.query('DELETE FROM "rateLimit"');
  await db.end();
});

async function signIn(page: Page) {
  await page.goto("/admin/login");
  await page.getByLabel("Email address").fill(config.users.admin.email);
  await page.getByLabel("Password", { exact: true }).fill(config.users.admin.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
}

test("login shows immediate progress and lands directly in proposals without fetching overview data", async ({ page }) => {
  let signIns = 0, statusRequests = 0;
  page.on("request", request => { if (new URL(request.url()).pathname === "/api/studio/status") statusRequests++; });
  await page.route("**/api/auth/sign-in/email", async route => {
    signIns++;
    await new Promise(resolve => setTimeout(resolve, 700));
    await route.continue();
  });
  await signIn(page);
  await expect(page.getByRole("button", { name: "Signing in…" })).toBeDisabled();
  await expect(page.getByRole("status")).toContainText("Checking your sign-in details");
  await expectStudioReady(page);
  await expect(page).toHaveURL(/\/admin\/proposals$/);
  await expect(page.getByRole("heading", { name: "Proposals", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "New proposal", exact: true }).first()).toBeEnabled();
  expect(signIns).toBe(1);
  expect(statusRequests).toBe(0);
});

test("content lists arrive with their first page instead of a hydration fetch", async ({ page }) => {
  await signIn(page);
  await expectStudioReady(page);
  const requests: string[] = [];
  page.on("request", request => { if (new URL(request.url()).pathname === "/api/studio/entries") requests.push(request.url()); });
  await openStudioGroup(page, "Website");
  await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "Client logos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Client logos", exact: true })).toBeVisible();
  await expect(page.locator(".studio-pagination")).toBeVisible();
  expect(requests).toHaveLength(0);
  await page.getByLabel("Search content").fill("no-match-performance-check");
  await expect.poll(() => requests.length).toBe(1);
  await expect(page.getByRole("heading", { name: "Your client logos will appear here" })).toBeVisible();
});
