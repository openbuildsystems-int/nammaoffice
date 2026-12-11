import { test, expect, type Page } from "./dialog-fixture";
import type { APIRequestContext } from "@playwright/test";
import type { Bootstrap, LocationConfig, LocationOut } from "../../components/studio/proposals/types";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";

const verification = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const api = "/api/studio/proposals/locations";
const created: string[] = [];
let source: LocationConfig;

async function signIn(request: APIRequestContext, account = "admin") {
  expect((await request.post("/api/auth/sign-in/email", { headers: { origin: verification.baseURL }, data: verification.users[account] })).status()).toBe(200);
}
async function list(request: APIRequestContext): Promise<LocationOut[]> {
  const response = await request.get(api); expect(response.status()).toBe(200); return response.json();
}
async function create(request: APIRequestContext, name: string, extra: Record<string, unknown> = {}) {
  const response = await request.post(api, { headers: { origin: verification.baseURL }, data: { name, config: source, ...extra } });
  expect(response.status(), await response.text()).toBe(201);
  const location: LocationOut = await response.json(); created.push(location.id); return location;
}
async function edit(request: APIRequestContext, location: LocationOut, extra: Record<string, unknown> = {}) {
  return request.patch(`${api}/${location.id}`, { headers: { origin: verification.baseURL }, data: { name: location.name, config: location.config, revision: location.revision, is_active: location.is_active, ...extra } });
}
async function openSettings(page: Page) {
  await page.goto("/admin/proposals?view=settings#locations");
  await expect(page.getByRole("heading", { name: "Proposal settings", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add location", exact: true })).toBeVisible();
}
async function fillLocation(page: Page, name: string) {
  await page.getByLabel("Display name", { exact: true }).fill(name);
  await page.getByLabel("Short name", { exact: true }).fill("Local verification");
  await page.getByLabel("Address (one line per line)", { exact: true }).fill("123 Fictional Office Road\nLocal test city");
}

test.beforeEach(async ({ page, request, baseURL }) => {
  const database = new URL(verification.databaseURL), origin = new URL(baseURL!);
  if (![database.hostname, origin.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_") || origin.origin !== verification.baseURL) throw new Error("Only isolated local verification fixtures are permitted.");
  const db = new Pool({ connectionString: verification.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  await signIn(request); await signIn(page.request);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
  const bootstrap: Bootstrap = await (await request.get("/api/studio/proposals/bootstrap")).json();
  expect(bootstrap.locations.length).toBeGreaterThan(0);
  source = structuredClone(bootstrap.locations[0].config);
});

test.afterEach(async () => {
  const db = new Pool({ connectionString: verification.databaseURL });
  try {
    if (created.length) await db.query("DELETE FROM studio_proposal_locations WHERE id=ANY($1::uuid[])", [created.splice(0)]);
  } finally { await db.end(); }
});

test("new locations need only a display name and save normal punctuation without a technical code field", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page); await page.getByRole("button", { name: "Add location", exact: true }).click();
  await expect(page.getByLabel(/^(?:Key|Location code)$/)).toHaveCount(0);
  const name = `Madurai – Anna Nagar, Block #2 (${randomUUID().slice(0, 8)})`;
  await fillLocation(page, name);
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await page.locator(".studio-main").evaluate(element => element.scrollTo({ top: 0 }));
    await page.screenshot({ path: info.outputPath(`new-location-${width}.png`), animations: "disabled" });
  }
  const submitted: Record<string, unknown>[] = [];
  page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname === api) submitted.push(request.postDataJSON()); });
  const saved = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === api);
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const response = await saved; expect(response.status(), await response.text()).toBe(201);
  const location: LocationOut = await response.json(); created.push(location.id);
  expect(submitted).toHaveLength(1); expect(submitted[0]).not.toHaveProperty("key");
  expect(location.name).toBe(name); expect(location.key).toMatch(/^[a-z0-9][a-z0-9-]{1,39}$/);
  expect(location.config.address_lines).toEqual(["123 Fictional Office Road", "Local test city"]);
  await expect(page.getByRole("button", { name: "Add location", exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole("button").filter({ hasText: name }).click();
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue(name);
  expect((await list(request)).find(item => item.id === location.id)?.key).toBe(location.key);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
});

test("display-name validation is linked to the field, focuses it and preserves the entered address", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page); await page.getByRole("button", { name: "Add location", exact: true }).click();
  await fillLocation(page, "   ");
  let writes = 0;
  page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname === api) writes++; });
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const name = page.getByLabel("Display name", { exact: true });
  await expect(name).toBeFocused(); await expect(name).toHaveAttribute("aria-invalid", "true");
  const describedBy = await name.getAttribute("aria-describedby");
  expect(describedBy).toBeTruthy();
  const message = await page.evaluate(ids => ids!.split(/\s+/).map(id => document.getElementById(id)?.textContent ?? "").join(" "), describedBy);
  expect(message).toMatch(/display name/i); expect(message).not.toMatch(/regex|pattern|\^\[a-z/i);
  await expect(page.getByRole("alert").filter({ hasText: /display name/i })).toBeVisible();
  await expect(page.getByRole("alert").filter({ hasText: /display name/i })).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Address (one line per line)", { exact: true })).toHaveValue("123 Fictional Office Road\nLocal test city");
  expect(writes).toBe(0);
  await page.screenshot({ path: info.outputPath("location-inline-error-390.png"), animations: "disabled" });
  await name.fill("Corrected display name");
  await expect(name).not.toHaveAttribute("aria-invalid", "true");
  await expect(page.getByRole("alert").filter({ hasText: /display name/i })).toHaveCount(0);
});

test("a failed location save keeps the form and user data available for a successful retry", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSettings(page); await page.getByRole("button", { name: "Add location", exact: true }).click();
  const name = `Retry location ${randomUUID().slice(0, 8)}`; await fillLocation(page, name);
  let attempts = 0, release = () => {};
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${api}`, async route => {
    if (route.request().method() !== "POST") return route.continue();
    attempts++; await pending;
    await route.fulfill({ status: 503, json: { error: "The location service is temporarily unavailable. Please try again." } });
  });
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  try {
    const form = page.getByRole("form", { name: "Location details", exact: true });
    await expect(form).toHaveAttribute("aria-busy", "true");
    await expect(page.getByLabel("Display name", { exact: true })).toBeDisabled();
    await expect(form.getByRole("button", { name: "Cancel", exact: true })).toBeDisabled();
    await expect(form.getByRole("button", { name: "Locations", exact: true })).toBeDisabled();
    await form.dispatchEvent("submit"); await form.dispatchEvent("submit");
    await expect.poll(() => attempts).toBe(1);
  } finally { release(); }
  const error = page.locator(".proposal-settings-panel").getByRole("alert");
  await expect(error).toContainText("temporarily unavailable");
  await expect(error).toBeInViewport({ ratio: 1 });
  const bounds = (await error.boundingBox())!;
  expect(bounds.y).toBeGreaterThanOrEqual(0); expect(bounds.y + bounds.height).toBeLessThanOrEqual(844);
  expect(bounds.x).toBeGreaterThanOrEqual(0); expect(bounds.x + bounds.width).toBeLessThanOrEqual(390);
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue(name);
  await expect(page.getByLabel("Address (one line per line)", { exact: true })).toHaveValue("123 Fictional Office Road\nLocal test city");
  await expect(page.getByRole("button", { name: "Save location", exact: true })).toBeEnabled();
  await page.unroute(`**${api}`);
  const saved = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === api);
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const response = await saved; expect(response.status()).toBe(201); created.push((await response.json()).id);
  await expect(page.getByRole("button", { name: "Add location", exact: true })).toBeVisible();
});

test("automatic location codes support short and non-Latin names and never overwrite a colliding location", async ({ request }) => {
  for (const name of ["A", "சென்னை அலுவலகம்", "L".repeat(120)]) {
    const location = await create(request, name);
    expect(location.name).toBe(name); expect(location.key).toMatch(/^[a-z0-9][a-z0-9-]{1,39}$/);
  }
  for (const key of ["", "   "]) {
    const location = await create(request, `Automatic code ${randomUUID().slice(0, 8)}`, { key });
    expect(location.key).toMatch(/^[a-z0-9][a-z0-9-]{1,39}$/);
  }
  const name = `Coimbatore West ${randomUUID().slice(0, 8)}`;
  const [first, second] = await Promise.all([
    create(request, name, { config: { ...source, address_lines: ["First local test address"] } }),
    create(request, name, { config: { ...source, address_lines: ["Second local test address"] } }),
  ]);
  expect(second.id).not.toBe(first.id); expect(second.key).not.toBe(first.key);
  for (const location of [first, second]) expect(location.key).toMatch(/^[a-z0-9][a-z0-9-]{1,39}$/);
  const locations = await list(request);
  expect(locations.find(item => item.id === first.id)?.config.address_lines).toEqual(["First local test address"]);
  expect(locations.find(item => item.id === second.id)?.config.address_lines).toEqual(["Second local test address"]);
  expect(locations.find(item => item.id === first.id)?.revision).toBe(first.revision);
});

test("explicit API codes normalize common separators and report invalid or duplicate codes in plain language", async ({ request }) => {
  const suffix = randomUUID().slice(0, 8), name = `API location ${suffix}`;
  const location = await create(request, name, { key: `  Salem – Fairlands_Annex ${suffix}  ` });
  expect(location.key).toBe(`salem-fairlands-annex-${suffix}`);
  const before = (await list(request)).length;
  for (const key of ["x", "invalid/code", "invalid@code", "a".repeat(41)]) {
    const response = await request.post(api, { headers: { origin: verification.baseURL }, data: { key, name, config: source } });
    expect(response.status(), await response.text()).toBe(422);
    const result = await response.json(); expect(result.error).toMatch(/location code/i); expect(result.error).not.toMatch(/regex|match.*pattern|\^\[a-z/i);
  }
  const duplicate = await request.post(api, { headers: { origin: verification.baseURL }, data: { key: location.key, name: "Must not replace an existing location", config: source } });
  expect(duplicate.status(), await duplicate.text()).toBe(409);
  const result = await duplicate.json(); expect(result.error).toMatch(/location code/i); expect(result.error).toMatch(/already|used|exists/i);
  const current = await list(request); expect(current).toHaveLength(before); expect(current.find(item => item.id === location.id)?.name).toBe(name);
});

test("editing a legacy location preserves its code while stale revisions and employee changes remain blocked", async ({ page, request, browser }) => {
  const id = randomUUID(), key = `Legacy_Office/${id.slice(0, 8)}`, name = `Legacy location ${id.slice(0, 8)}`;
  const db = new Pool({ connectionString: verification.databaseURL });
  try {
    await db.query("INSERT INTO studio_proposal_locations(id,key,name,config,is_active) VALUES($1,$2,$3,$4,true)", [id, key, name, JSON.stringify(source)]); created.push(id);
  } finally { await db.end(); }
  const original = (await list(request)).find(item => item.id === id)!;
  await openSettings(page); await page.getByRole("button").filter({ hasText: name }).click();
  await expect(page.getByLabel(/^(?:Key|Location code)$/)).toHaveCount(0);
  const updatedName = `${name} revised`; await page.getByLabel("Display name", { exact: true }).fill(updatedName);
  const saved = page.waitForResponse(response => response.request().method() === "PATCH" && new URL(response.url()).pathname === `${api}/${id}`);
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const response = await saved; expect(response.status(), await response.text()).toBe(200);
  expect(response.request().postDataJSON()).not.toHaveProperty("key");
  const updated: LocationOut = await response.json(); expect(updated.key).toBe(key); expect(updated.name).toBe(updatedName);
  const compatible = await edit(request, updated, { key }); expect(compatible.status(), await compatible.text()).toBe(200);
  const latest: LocationOut = await compatible.json(); expect(latest.key).toBe(key);
  const stale = await edit(request, original, { name: "Stale update must not win" }); expect(stale.status()).toBe(409);
  const staff = await browser.newContext({ baseURL: verification.baseURL });
  try {
    await signIn(staff.request, "sales");
    expect((await edit(staff.request, latest, { name: "Employee overwrite" })).status()).toBe(403);
    expect((await staff.request.post(api, { headers: { origin: verification.baseURL }, data: { name: "Employee-created location", config: source } })).status()).toBe(403);
  } finally { await staff.close(); }
  const unchanged = (await list(request)).find(item => item.id === id)!;
  expect(unchanged.key).toBe(key); expect(unchanged.name).toBe(updatedName); expect(unchanged.revision).toBe(latest.revision);
});
