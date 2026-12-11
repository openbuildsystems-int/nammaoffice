import { expectStudioReady, openStudioGroup } from "./studio-navigation";
import { test, expect } from "@playwright/test";
import fs from "node:fs";
import { Pool } from "pg";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));

test.beforeEach(async () => {
  const url = new URL(config.databaseURL);
  if (!["localhost", "127.0.0.1"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) {
    throw new Error("Isolated fixtures required");
  }
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); }
  finally { await db.end(); }
});

test("a delayed old content search is cancelled and cannot replace newer results", async ({ page }) => {
  await page.goto("/admin/login");
  await page.getByLabel("Email address").fill(config.users.admin.email);
  await page.getByLabel("Password", { exact: true }).fill(config.users.admin.password);
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expectStudioReady(page);
  await openStudioGroup(page, "Website");
  await page.getByRole("navigation", { name: "Studio navigation" }).getByRole("link", { name: "Client logos", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Client logos", exact: true })).toBeVisible();

  let releaseOld!: () => void;
  const oldGate = new Promise<void>(resolve => { releaseOld = resolve; });
  let oldHandlerFinished!: () => void;
  const oldDone = new Promise<void>(resolve => { oldHandlerFinished = resolve; });
  const result = (name: string) => ({
    items: [{ id: "7346bcba-79bf-490c-80f4-7d4a66f69b62", kind: "logo", draft: { name }, workflow: "draft", published_revision: null, updated_at: "2026-10-01T12:00:00Z" }],
    total: 1,
  });
  await page.route("**/api/studio/entries?**", async route => {
    const q = new URL(route.request().url()).searchParams.get("q");
    if (q === "older") {
      await oldGate;
      try { await route.fulfill({ json: result("Outdated search result") }); }
      finally { oldHandlerFinished(); }
    } else if (q === "latest") {
      await route.fulfill({ json: result("Latest search result") });
    } else {
      await route.continue();
    }
  });

  const search = page.getByLabel("Search content");
  try {
    const oldStarted = page.waitForRequest(request => new URL(request.url()).searchParams.get("q") === "older");
    await search.fill("older");
    const oldRequest = await oldStarted;
    const aborted = page.waitForEvent("requestfailed", { predicate: request => request === oldRequest });
    await search.fill("latest");
    await expect(page.getByRole("link", { name: "Latest search result", exact: true })).toBeVisible();
    expect((await aborted).failure()?.errorText).toContain("ERR_ABORTED");

    releaseOld();
    await oldDone;
    await expect(page.getByRole("link", { name: "Latest search result", exact: true })).toBeVisible();
    await expect(page.getByRole("link", { name: "Outdated search result", exact: true })).toHaveCount(0);
    await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  } finally {
    releaseOld();
  }
});
