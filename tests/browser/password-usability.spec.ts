import { test, expect, type APIRequestContext } from "@playwright/test";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const headers = { origin: config.baseURL };
async function signIn(request: APIRequestContext, email: string, password: string) {
  return request.post("/api/auth/sign-in/email", { headers, data: { email, password } });
}

test.beforeEach(async ({ request }) => {
  const database = new URL(config.databaseURL);
  if (database.hostname !== "127.0.0.1" || !database.pathname.startsWith("/nammaoffice_verify_") || new URL(config.baseURL).hostname !== "127.0.0.1") throw new Error("Isolated local fixtures required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  expect((await signIn(request, config.users.admin.email, config.users.admin.password)).status()).toBe(200);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
});

test("password visibility works by mouse and keyboard without submitting, and existing long passwords still sign in", async ({ page }, info) => {
  let submissions = 0;
  page.on("request", request => { if (request.method() === "POST" && request.url().includes("/api/auth/sign-in/email")) submissions++; });
  await page.goto("/admin/login");
  const field = page.getByLabel("Password", { exact: true });
  await field.fill("Example-only-123");
  await expect(field).toHaveAttribute("type", "password");
  await expect(field).toHaveAttribute("autocomplete", "current-password");
  await expect(field).not.toHaveAttribute("minlength");
  await page.getByRole("button", { name: "Show password", exact: true }).click();
  await expect(field).toHaveAttribute("type", "text");
  await expect(field).toHaveValue("Example-only-123");
  const hide = page.getByRole("button", { name: "Hide password", exact: true });
  await expect(hide).toHaveAttribute("aria-pressed", "true");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    const inputBox = await field.boundingBox(), buttonBox = await hide.boundingBox();
    expect(inputBox && buttonBox).toBeTruthy();
    expect(buttonBox!.x + buttonBox!.width).toBeLessThanOrEqual(inputBox!.x + inputBox!.width);
    await page.screenshot({ path: info.outputPath(`login-password-${width}.png`) });
  }
  await hide.focus(); await page.keyboard.press("Space");
  await expect(field).toHaveAttribute("type", "password");
  expect(submissions).toBe(0);
  await page.getByLabel("Email address", { exact: true }).fill(config.users.member.email);
  await field.fill(config.users.member.password);
  await field.press("Enter");
  await expect(page).toHaveURL(/\/admin\/locations$/);
  expect(submissions).toBe(1);
});

test("eight-character passwords work for invitation, change, reset and login while server length checks remain enforced", async ({ page, request, browser }, info) => {
  test.setTimeout(120000);
  const email = `password-ui-${randomUUID()}@studio-test.local`;
  const created = await request.post("/api/studio/users", { headers, data: { name: "Password usability fixture", email, role: "member", modules: ["locations"] } });
  expect(created.status()).toBe(201);
  const messages = await (await request.get("/api/studio/mail")).json();
  const invitation = messages.find((message: { to: string; kind: string }) => message.to === email && message.kind === "invite");
  expect(invitation?.url).toBeTruthy();
  await page.goto(invitation.url);
  const token = new URL(page.url()).searchParams.get("token");
  expect(token).toBeTruthy();
  await expect(page.getByRole("heading", { name: "Set your password", exact: true })).toBeVisible();
  await expect(page.getByText("At least 8 characters. Use a unique password.", { exact: true })).toBeVisible();
  const newPassword = page.getByLabel("New password", { exact: true });
  await expect(newPassword).toHaveAttribute("minlength", "8");
  await expect(newPassword).toHaveAttribute("maxlength", "128");
  for (const password of ["Short7!", "x".repeat(129)]) {
    const response = await page.request.post("/api/auth/reset-password", { headers, data: { token, newPassword: password } });
    expect(response.status()).toBe(400);
  }
  await newPassword.fill("Desk8!ab");
  await page.getByRole("button", { name: "Show new password", exact: true }).click();
  await expect(newPassword).toHaveAttribute("type", "text");
  await expect(newPassword).toHaveValue("Desk8!ab");
  await page.getByRole("button", { name: "Hide new password", exact: true }).click();
  await page.getByRole("button", { name: "Set password", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Your password was updated");
  await page.getByRole("link", { name: "Back to sign in", exact: true }).click();
  await page.getByLabel("Email address", { exact: true }).fill(email);
  await page.getByLabel("Password", { exact: true }).fill("Desk8!ab");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/locations$/);

  const second = await browser.newContext({ baseURL: config.baseURL });
  try {
    expect((await signIn(second.request, email, "Desk8!ab")).status()).toBe(200);
    await page.goto("/admin/security");
    const current = page.getByLabel("Current password", { exact: true });
    await current.fill("Desk8!ab");
    await newPassword.fill("Desk9!cd");
    await page.getByRole("button", { name: "Show current password", exact: true }).click();
    await expect(current).toHaveAttribute("type", "text");
    await expect(newPassword).toHaveAttribute("type", "password");
    await page.getByRole("button", { name: "Show new password", exact: true }).click();
    await expect(newPassword).toHaveAttribute("type", "text");
    await page.setViewportSize({ width: 390, height: 900 });
    await page.screenshot({ path: info.outputPath("change-password-mobile.png"), fullPage: true });
    for (const password of ["Short7!", "x".repeat(129)]) {
      const response = await page.request.post("/api/auth/change-password", { headers, data: { currentPassword: "Desk8!ab", newPassword: password } });
      expect(response.status()).toBe(400);
    }
    await page.getByRole("button", { name: "Update password", exact: true }).click();
    await expect(page.getByRole("status")).toContainText("Password updated");
    expect((await second.request.get("/api/studio/session")).status()).toBe(401);
    expect((await signIn(second.request, email, "Desk8!ab")).status()).toBe(401);
    expect((await signIn(second.request, email, "Desk9!cd")).status()).toBe(200);

    const reset = await request.post("/api/auth/request-password-reset", { headers, data: { email, redirectTo: "/admin/reset-password" } });
    expect(reset.status()).toBe(200);
    const mail = await (await request.get("/api/studio/mail")).json();
    const resetMail = mail.find((message: { to: string; kind: string }) => message.to === email && message.kind === "reset");
    const resetPage = await second.newPage();
    await resetPage.goto(resetMail.url);
    await resetPage.getByLabel("New password", { exact: true }).fill("Desk0!ef");
    await resetPage.getByRole("button", { name: "Set password", exact: true }).click();
    await expect(resetPage.getByRole("status")).toContainText("Your password was updated");
    expect((await page.request.get("/api/studio/session")).status()).toBe(401);
    expect((await signIn(second.request, email, "Desk0!ef")).status()).toBe(200);
  } finally { await second.close(); }
});
