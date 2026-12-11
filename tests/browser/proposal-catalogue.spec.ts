import { test, expect } from "./dialog-fixture";
import type { APIRequestContext } from "@playwright/test";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Bootstrap, LocationOut } from "../../components/studio/proposals/types";
import type { Addon } from "../../lib/proposal-addons";

const fixture = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const api = "/api/studio/proposals", headers = { origin: fixture.baseURL };
const boot = async (request: APIRequestContext): Promise<Bootstrap> => (await request.get(`${api}/bootstrap`)).json();
async function login(request: APIRequestContext, account = "admin") {
  expect((await request.post("/api/auth/sign-in/email", { headers, data: fixture.users[account] })).status()).toBe(200);
}
test.beforeEach(async ({ page, request }) => {
  const url = new URL(fixture.databaseURL), origin = new URL(fixture.baseURL);
  if (![url.hostname, origin.hostname].every(h => h === "127.0.0.1") || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local fixture required.");
  const db = new Pool({ connectionString: fixture.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  await login(page.request); await login(request);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
});

test("shared catalogue saves amenities immediately and manages generic addon prices on desktop and mobile", async ({ page, request }, info) => {
  const tag = randomUUID().slice(0, 8), amenity = `Shared amenity ${tag}`, addonName = `Shared extra ${tag}`;
  const before = await boot(request);
  await page.goto("/admin/proposals");
  await page.getByRole("button", { name: "Amenities & addons", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Shared amenities & premium addons" })).toBeVisible();
  await page.getByLabel("New amenity name", { exact: true }).fill(amenity);
  const adding = page.waitForResponse(r => r.url().endsWith("/settings/amenities") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Add amenity", exact: true }).click();
  expect((await adding).status()).toBe(200);
  await page.reload();
  await page.getByLabel("Search shared amenities").fill(amenity);
  await expect(page.locator(".catalogue-amenity-list")).toContainText(amenity);
  const after = await boot(request);
  expect(after.settings.amenities).toContain(amenity);
  expect(after.settings.company).toEqual(before.settings.company); expect(after.settings.terms).toEqual(before.settings.terms);
  await page.getByLabel("New amenity name").fill(amenity.toUpperCase());
  await page.getByRole("button", { name: "Add amenity", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "already in the shared list" })).toBeVisible();
  await page.getByLabel("New amenity name").fill("");
  await page.getByRole("tab", { name: /Premium addons/ }).click();
  await page.getByRole("button", { name: "Add premium addon", exact: true }).click();
  await page.getByLabel("Addon name", { exact: true }).fill(addonName);
  await page.getByLabel("Category", { exact: true }).fill("Catalogue verification");
  await page.getByLabel("Unit", { exact: true }).fill("connection");
  await page.getByLabel("Default addon unit price").fill("1000.50");
  const creating = page.waitForResponse(r => r.url().endsWith("/addons") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Save addon", exact: true }).click();
  const created = await creating; expect(created.status()).toBe(201); const addon: Addon = await created.json();
  await page.getByLabel("Search shared addons").fill(addonName);
  const row = page.getByRole("row").filter({ hasText: addonName });
  await expect(row).toContainText("₹1,000.5");
  await page.getByRole("button", { name: `Edit addon ${addonName}`, exact: true }).click();
  await expect(page.getByLabel("Addon name", { exact: true })).toBeFocused();
  await page.getByLabel("Default addon unit price").fill("1250");
  const update = page.waitForResponse(r => r.url().endsWith(`/addons/${addon.id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save addon", exact: true }).click(); expect((await update).status()).toBe(200);
  await expect(row).toContainText("₹1,250");
  await page.getByLabel("Filter addons by price").selectOption("missing"); await expect(row).toHaveCount(0);
  await page.getByLabel("Filter addons by price").selectOption("priced"); await expect(row).toBeVisible();
  for (const width of [1440, 390, 320]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await row.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath(`shared-catalogue-${width}.png`) });
  }
  await page.getByRole("tab", { name: /Included amenities/ }).click();
  await page.getByRole("button", { name: `Remove shared amenity ${amenity}`, exact: true }).click();
  const removing = page.waitForResponse(r => r.url().endsWith("/settings/amenities") && r.request().method() === "DELETE");
  await page.getByRole("button", { name: "Remove amenity", exact: true }).click(); expect((await removing).status()).toBe(200);
  await expect(page.locator(".catalogue-amenity-list")).not.toContainText(amenity);
  expect((await boot(request)).settings.amenities).not.toContain(amenity);
});

test("company drafts survive catalogue changes and independent saves preserve the shared list", async ({ page, request }) => {
  const initial = await boot(request), amenity = `Independent amenity ${randomUUID().slice(0, 8)}`;
  await page.goto("/admin/proposals?view=settings#company");
  const company = page.getByLabel("Company name", { exact: true });
  await company.fill("Local catalogue revision check");
  await page.getByRole("tab", { name: "Amenities & addons", exact: true }).click();
  await page.getByLabel("New amenity name").fill(amenity);
  const refresh = page.waitForResponse(r => r.url().endsWith("/bootstrap"));
  await page.getByRole("button", { name: "Add amenity", exact: true }).click(); await refresh;
  await page.getByRole("tab", { name: "Company & terms", exact: true }).click();
  await expect(company).toHaveValue("Local catalogue revision check");
  const saving = page.waitForResponse(r => r.url().endsWith("/settings") && r.request().method() === "PUT");
  await page.getByRole("button", { name: "Save company settings", exact: true }).click();
  const saved = await saving; expect(saved.status(), await saved.text()).toBe(200);
  expect(saved.request().postDataJSON()).not.toHaveProperty("amenities");
  const updated = await boot(request); expect(updated.settings.amenities).toContain(amenity);
  expect(updated.settings.company.legal_name).toBe("Local catalogue revision check");
  expect((await request.put(`${api}/settings`, { headers, data: { company: initial.settings.company, terms: initial.settings.terms, revision: initial.settings.revision } })).status()).toBe(409);
  expect((await request.put(`${api}/settings`, { headers, data: { company: initial.settings.company, terms: initial.settings.terms, revision: updated.settings.revision } })).status()).toBe(200);
  expect((await boot(request)).settings.amenities).toContain(amenity);
  const used = initial.locations.find(l => l.config.amenities.length)?.config.amenities[0]; expect(used).toBeTruthy();
  expect((await request.delete(`${api}/settings/amenities`, { headers, data: { label: used } })).status()).toBe(409);
  expect((await boot(request)).settings.amenities).toContain(used);
});

test("proposal staff can add shared services but cannot edit existing prices or remove amenities", async ({ browser, request }) => {
  const staff = await browser.newContext({ baseURL: fixture.baseURL });
  try {
    await login(staff.request, "sales");
    const page = await staff.newPage(), tag = randomUUID().slice(0, 8);
    await page.goto("/admin/proposals");
    await page.getByRole("button", { name: "Amenities & addons", exact: true }).click();
    await expect(page.getByRole("button", { name: "Manage locations", exact: true })).toHaveCount(0);
    const name = `Staff shared amenity ${tag}`;
    await page.getByLabel("New amenity name").fill(name);
    const added = page.waitForResponse(r => r.url().endsWith("/settings/amenities") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Add amenity", exact: true }).click(); expect((await added).status()).toBe(200);
    await page.getByRole("tab", { name: /Premium addons/ }).click();
    await expect(page.getByRole("button", { name: /^Edit addon / })).toHaveCount(0);
    await page.getByRole("button", { name: "Add premium addon", exact: true }).click();
    await page.getByLabel("Addon name", { exact: true }).fill(`Staff shared addon ${tag}`);
    await page.getByLabel("Default addon unit price").fill("25");
    const creating = page.waitForResponse(r => r.url().endsWith("/addons") && r.request().method() === "POST");
    await page.getByRole("button", { name: "Save addon", exact: true }).click();
    const response = await creating; expect(response.status()).toBe(201); const addon: Addon = await response.json();
    expect((await staff.request.patch(`${api}/addons/${addon.id}`, { headers, data: { name: addon.name, unit_label: "unit", billing_period: "monthly", default_price: 30, revision: addon.revision } })).status()).toBe(403);
    expect((await staff.request.delete(`${api}/settings/amenities`, { headers, data: { label: name } })).status()).toBe(403);
    expect((await boot(request)).settings.amenities).toContain(name);
  } finally { await staff.close(); }
});

test("filtering a location's addons preserves hidden selections and zero price overrides", async ({ page, request }, info) => {
  const source = await boot(request), chosen: Addon[] = [], tag = randomUUID().slice(0, 8);
  // This scenario must also run against a fresh catalogue, independently of
  // demo imports and other tests creating services first.
  for (let i = 0; i < 12; i++) {
    const response = await request.post(`${api}/addons`, { headers, data: {
      name: `Filter service ${tag} ${String(i + 1).padStart(2, "0")}`, category: "Filter verification",
      unit_label: "unit", billing_period: "monthly", default_price: 100 + i,
    } });
    expect(response.status(), await response.text()).toBe(201);
    chosen.push(await response.json());
  }
  const created = await request.post(`${api}/locations`, { headers, data: { name: `Searchable addon site ${randomUUID().slice(0, 8)}`, config: { ...source.locations[0].config, amenities: [], amenity_notes: {}, addons: chosen.map(a => ({ addon_id: a.id, price_override: null })) } } });
  expect(created.status()).toBe(201); const site: LocationOut = await created.json();
  try {
    await page.goto("/admin/proposals?view=settings#locations");
    await page.getByLabel("Search proposal locations").fill(site.name);
    await page.getByRole("button", { name: new RegExp(site.name) }).click();
    const region = page.getByRole("region", { name: "Location premium addons", exact: true });
    await region.getByLabel("Search this location's addons").fill(chosen[5].name);
    await region.getByLabel(`Location price for ${chosen[5].name}`, { exact: true }).fill("0");
    await region.getByLabel("Search this location's addons").fill("No such selected extra");
    await expect(region).toContainText("No selected addons match your search");
    await region.getByLabel("Search this location's addons").fill(chosen[5].name);
    await expect(region.getByLabel(`Location price for ${chosen[5].name}`, { exact: true })).toHaveValue("0");
    for (const width of [1440, 390, 320]) {
      await page.setViewportSize({ width, height: 1000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
      await region.scrollIntoViewIfNeeded(); await page.screenshot({ path: info.outputPath(`location-addon-list-${width}.png`) });
    }
    const saving = page.waitForResponse(r => r.url().endsWith(`/locations/${site.id}`) && r.request().method() === "PATCH");
    await page.getByRole("button", { name: "Save location", exact: true }).click();
    const saved = await saving; expect(saved.status(), await saved.text()).toBe(200);
    expect((await saved.json()).config.addons).toEqual(chosen.map((a, i) => ({ addon_id: a.id, price_override: i === 5 ? 0 : null })));
  } finally {
    const db = new Pool({ connectionString: fixture.databaseURL });
    try {
      await db.query("DELETE FROM studio_proposal_locations WHERE id=$1", [site.id]);
      await db.query("DELETE FROM studio_proposal_addons WHERE id=ANY($1::uuid[])", [chosen.map(addon => addon.id)]);
    } finally { await db.end(); }
  }
});
