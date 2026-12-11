import { test, expect } from "./dialog-fixture";
import type { APIRequestContext, Page } from "@playwright/test";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Addon } from "../../lib/proposal-addons";
import type { Bootstrap, LocationOut, ProposalDetail } from "../../components/studio/proposals/types";

const fixture = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const api = "/api/studio/proposals", headers = { origin: fixture.baseURL };
const editableAddon = (a: Addon) => ({ name: a.name, category: a.category, description: a.description, unit_label: a.unit_label, billing_period: a.billing_period, default_price: a.default_price, is_active: a.is_active, revision: a.revision });
async function boot(request: APIRequestContext): Promise<Bootstrap> { return (await request.get(`${api}/bootstrap`)).json(); }
async function login(request: APIRequestContext, key = "admin") {
  expect((await request.post("/api/auth/sign-in/email", { headers, data: fixture.users[key] })).status()).toBe(200);
}
async function createAddon(request: APIRequestContext, name: string, period = "monthly", price: number | null = 1000): Promise<Addon> {
  const response = await request.post(`${api}/addons`, { headers, data: { name, category: "Local testing", description: "Fictional rate for testing only.", unit_label: period === "usage" ? "hour" : "unit", billing_period: period, default_price: price } });
  expect(response.status(), await response.text()).toBe(201); return response.json();
}
async function createLocation(request: APIRequestContext, name: string, addons: { addon_id: string; price_override: number | null }[] = []): Promise<LocationOut> {
  const b = await boot(request);
  const response = await request.post(`${api}/locations`, { headers, data: { name, config: { ...b.locations[0].config, amenities: ["Shared Wi-Fi"], amenity_notes: { "Shared Wi-Fi": "Standard connection included." }, addons, default_seat_rate: 10000, terms: b.settings.terms } } });
  expect(response.status(), await response.text()).toBe(201); return response.json();
}
async function chooseLocation(page: Page, name: string) {
  await page.getByLabel("Location", { exact: true }).click();
  await page.getByRole("combobox", { name: "Search locations" }).fill(name);
  await page.getByRole("combobox", { name: "Search locations" }).press("Enter");
}
async function originalState(id: string) {
  const db = new Pool({ connectionString: fixture.databaseURL });
  try {
    return {
      proposal: (await db.query("SELECT * FROM studio_proposals WHERE id=$1", [id])).rows,
      versions: (await db.query("SELECT * FROM studio_proposal_versions WHERE proposal_id=$1 ORDER BY version", [id])).rows,
      files: (await db.query("SELECT f.kind,encode(sha256(f.content),'hex') AS hash FROM studio_proposal_files f JOIN studio_proposal_versions v ON v.id=f.version_id WHERE v.proposal_id=$1 ORDER BY f.kind", [id])).rows,
    };
  } finally { await db.end(); }
}
test.beforeEach(async ({ request, page }) => {
  const url = new URL(fixture.databaseURL);
  if (url.hostname !== "127.0.0.1" || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification database required.");
  const db = new Pool({ connectionString: fixture.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  await login(request); await login(page.request);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
});

test("catalogue → location → proposal prices, totals, mobile layout and immutable cloning", async ({ page, request }, info) => {
  test.setTimeout(180000);
  const tag = randomUUID().slice(0, 6), service = `DEMO Internet ${tag}`, locationName = `DEMO Addon workspace ${tag}`;
  const location = await createLocation(request, locationName);
  await page.goto("/admin/proposals?view=settings");
  await page.getByRole("tab", { name: /Premium addons/ }).click();
  await page.getByRole("button", { name: "Add premium addon", exact: true }).click();
  await page.getByLabel("Addon name", { exact: true }).fill(service);
  await page.getByLabel("Category", { exact: true }).fill("Internet");
  await page.getByLabel("Default addon unit price", { exact: true }).fill("1000");
  const creating = page.waitForResponse(r => r.url().endsWith("/proposals/addons") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Save addon", exact: true }).click();
  const created = await creating; expect(created.status(), await created.text()).toBe(201);
  const monthly: Addon = await created.json();
  const setup = await createAddon(request, `DEMO Setup ${tag}`, "one_time", 500);
  const usage = await createAddon(request, `DEMO Boardroom ${tag}`, "usage", 99.99);
  await page.reload();
  await page.getByRole("tab", { name: "Locations", exact: true }).click();
  await page.getByRole("button", { name: new RegExp(locationName) }).click();
  const locationSection = page.getByRole("region", { name: "Location premium addons" });
  await locationSection.getByText("Select addons", { exact: true }).click();
  for (const name of [service, setup.name, usage.name]) {
    await locationSection.getByLabel("Search available addons").fill(name);
    await locationSection.getByRole("button", { name: new RegExp(name) }).click();
  }
  const locationTags = locationSection.getByRole("list", { name: "Selected premium addons" });
  await expect(locationTags.getByRole("listitem")).toHaveCount(3);
  await expect(locationSection.getByLabel("Search available addons")).toHaveValue("");
  await locationSection.getByText("Select addons", { exact: true }).click();
  await expect(locationTags).toBeVisible();
  await locationTags.getByRole("button", { name: `Remove selected addon ${usage.name}`, exact: true }).click();
  await expect(locationSection.getByLabel(`Location price for ${usage.name}`)).toHaveCount(0);
  await expect(locationTags.getByRole("listitem")).toHaveCount(2);
  await locationSection.getByText("Select addons", { exact: true }).click();
  await locationSection.getByLabel("Search available addons").fill(usage.name);
  await locationSection.locator(".addon-search-result").filter({ hasText: usage.name }).click();
  await expect(locationTags.getByRole("listitem")).toHaveCount(3);
  await locationSection.getByLabel(`Location price for ${service}`).fill("800");
  const saving = page.waitForResponse(r => r.url().endsWith(`/locations/${location.id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const saved = await saving; expect(saved.status(), await saved.text()).toBe(200);
  let currentLocation: LocationOut = await saved.json();
  expect(currentLocation.config.addons?.find(a => a.addon_id === monthly.id)?.price_override).toBe(800);

  await page.goto("/admin/proposals?view=new");
  await chooseLocation(page, locationName);
  await page.getByLabel("Client name", { exact: true }).fill(`DEMO Addon pricing ${tag}`);
  await page.getByLabel("Seat count", { exact: true }).fill("10");
  await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("9000");
  const section = page.getByRole("region", { name: "Proposal premium addons" });
  await section.getByText("Select addons", { exact: true }).click();
  for (const name of [service, setup.name, usage.name]) {
    await section.getByLabel("Search available addons").fill(name);
    await section.getByRole("button", { name: new RegExp(name) }).click();
  }
  await section.getByLabel(`Quantity for ${service}`, { exact: true }).fill("2");
  await expect(page.locator(".proposal-price-summary")).toContainText("₹1,08,088");
  await section.getByLabel(`Proposal price for ${service}`).fill("650");
  await section.getByLabel(`Quantity for ${usage.name}`, { exact: true }).fill("3");
  await expect(page.locator(".proposal-price-summary")).toContainText("₹1,07,734");
  await expect(page.locator(".proposal-price-summary")).toContainText("One-time charges: ₹590");
  await expect(page.locator(".proposal-price-summary")).toContainText("Estimated usage: ₹353.96");
  const proposalTags = section.getByRole("list", { name: "Selected premium addons" });
  await expect(proposalTags.getByRole("listitem")).toHaveCount(3);
  await proposalTags.getByRole("button", { name: `Remove selected addon ${usage.name}`, exact: true }).press("Enter");
  await expect(section.getByLabel(`Quantity for ${usage.name}`)).toHaveCount(0);
  await expect(page.locator(".proposal-price-summary")).not.toContainText("Estimated usage: ₹353.96");
  await expect(page.locator(".proposal-price-summary")).toContainText("₹1,07,734");
  await expect(section.getByLabel(`Proposal price for ${service}`)).toHaveValue("650");
  await section.getByLabel("Search available addons").fill(usage.name);
  await section.locator(".addon-search-result").filter({ hasText: usage.name }).click();
  await section.getByLabel(`Quantity for ${usage.name}`, { exact: true }).fill("3");
  await expect(page.locator(".proposal-price-summary")).toContainText("Estimated usage: ₹353.96");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await section.scrollIntoViewIfNeeded();
    await page.screenshot({ path: info.outputPath(`addons-${width}.png`), fullPage: true });
  }
  const generating = page.waitForResponse(r => new URL(r.url()).pathname === api && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  const generated = await generating; expect(generated.status(), await generated.text()).toBe(201);
  const original: ProposalDetail = await generated.json();
  expect(original.versions[0].inputs.addons?.[0].quote?.unit_price).toBe(650);
  await expect(page.locator(".proposal-version-total")).toContainText("₹1,07,734");
  expect((await request.post(`${api}/${original.id}/approve`, { headers, data: { version: 1 } })).status()).toBe(200);
  const pdf = await request.get(`${api}/${original.id}/versions/1/view.pdf`);
  expect(pdf.status()).toBe(200);
  fs.writeFileSync(info.outputPath("browser-proposal.pdf"), await pdf.body());
  const before = await originalState(original.id);
  expect((await request.patch(`${api}/addons/${monthly.id}`, { headers, data: { ...editableAddon(monthly), default_price: 1200 } })).status()).toBe(200);
  const updateLocation = await request.patch(`${api}/locations/${location.id}`, { headers, data: { name: currentLocation.name, revision: currentLocation.revision, config: { ...currentLocation.config, addons: currentLocation.config.addons?.map(a => a.addon_id === monthly.id ? { ...a, price_override: 900 } : a) } } });
  expect(updateLocation.status()).toBe(200); currentLocation = await updateLocation.json();
  await page.reload();
  await page.getByRole("button", { name: "Clone proposal", exact: true }).click();
  await expect(page.getByLabel(`Proposal price for ${service}`)).toHaveValue("650");
  await page.getByLabel("Client name", { exact: true }).fill(`DEMO Cloned offer ${tag}`);
  await page.getByLabel(`Proposal price for ${service}`).fill("600");
  const cloning = page.waitForResponse(r => r.url().endsWith(`/${original.id}/clone`) && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  const cloned = await cloning; expect(cloned.status(), await cloned.text()).toBe(201);
  const copy: ProposalDetail = await cloned.json();
  expect(copy.id).not.toBe(original.id);
  expect(copy.versions[0].inputs.addons?.[0].quote?.unit_price).toBe(600);
  expect(await originalState(original.id)).toEqual(before);
  await page.goto("/admin/proposals");
  await expect(page.getByRole("row").filter({ has: page.getByRole("button", { name: `DEMO Cloned offer ${tag}`, exact: true }) })).toContainText("₹1,07,616");
  fs.writeFileSync(info.outputPath("browser-demo.json"), JSON.stringify({ originalId: original.id, clonedId: copy.id, locationId: location.id, monthlyId: monthly.id }));
});

test("server rejects unavailable, missing, duplicate and stale prices, and ignores forged quotes", async ({ request, browser }) => {
  const tag = randomUUID().slice(0, 6);
  const addon = await createAddon(request, `Unpriced extra ${tag}`, "monthly", null);
  const site = await createLocation(request, `Boundary workspace ${tag}`, [{ addon_id: addon.id, price_override: null }]);
  const b = await boot(request);
  const inputs = { client_name: `Boundary offer ${tag}`, seat_count: 1, price_per_seat: 100, terms: b.settings.terms, requirements: [{ requirement: "Desk", seat_equivalent: 1 }], proposal_date: "2026-10-20", addons: [{ addon_id: addon.id, quantity: 1, price_override: null }] };
  const generate = (addons: unknown) => request.post(api, { headers, data: { location_id: site.id, inputs: { ...inputs, addons } } });
  expect((await generate(inputs.addons)).status()).toBe(422);
  expect((await generate([{ ...inputs.addons[0], price_override: -1 }])).status()).toBe(422);
  expect((await generate([{ ...inputs.addons[0], quantity: 1.2345, price_override: 100 }])).status()).toBe(422);
  expect((await generate([{ ...inputs.addons[0], addon_id: randomUUID(), price_override: 100 }])).status()).toBe(409);
  expect((await generate([inputs.addons[0], inputs.addons[0]])).status()).toBe(422);
  const free = await generate([{ ...inputs.addons[0], price_override: 0 }]);
  expect(free.status(), await free.text()).toBe(201);
  expect((await free.json()).versions[0].inputs.addons[0].quote.unit_price).toBe(0);
  const forged = await generate([{ ...inputs.addons[0], quantity: 1.5, price_override: 123.45, quote: { name: "Forged", unit_price: 0, billing_period: "usage" } }]);
  expect(forged.status(), await forged.text()).toBe(201);
  const resolved = (await forged.json()).versions[0].inputs.addons[0].quote;
  expect(resolved.name).toBe(addon.name); expect(resolved.unit_price).toBe(123.45); expect(resolved.billing_period).toBe("monthly");
  expect((await request.patch(`${api}/addons/${addon.id}`, { headers, data: { ...editableAddon(addon), default_price: 750 } })).status()).toBe(200);
  expect((await request.patch(`${api}/addons/${addon.id}`, { headers, data: { ...editableAddon(addon), default_price: 800 } })).status()).toBe(409);
  expect((await generate([{ ...inputs.addons[0], expected_revision: "1:inherit" }])).status()).toBe(409);
  const employee = await browser.newContext({ baseURL: fixture.baseURL });
  try {
    await login(employee.request, "sales");
    const shared = await createAddon(employee.request, `Staff extra ${tag}`, "usage", 20);
    expect((await employee.request.patch(`${api}/addons/${shared.id}`, { headers, data: { name: shared.name, unit_label: "unit", billing_period: "usage", default_price: 30, revision: 1 } })).status()).toBe(403);
    expect((await employee.request.patch(`${api}/locations/${site.id}`, { headers, data: { name: site.name, config: site.config, revision: site.revision } })).status()).toBe(403);
  } finally { await employee.close(); }
});

test("changing location clears selections and zero location rates can reset to common defaults", async ({ page, request }) => {
  const tag = randomUUID().slice(0, 6), addon = await createAddon(request, `Reset extra ${tag}`);
  const site = await createLocation(request, `Reset site ${tag}`, [{ addon_id: addon.id, price_override: 0 }]);
  const other = await createLocation(request, `Other site ${tag}`);
  await page.goto("/admin/proposals?view=new");
  await chooseLocation(page, site.name);
  const section = page.getByRole("region", { name: "Proposal premium addons" });
  await section.getByText("Select addons", { exact: true }).click();
  await section.getByLabel("Search available addons").fill(addon.name);
  await section.getByRole("button", { name: new RegExp(addon.name) }).click();
  await expect(section).toContainText("Location price · ₹0 before GST");
  await section.getByLabel(`Proposal price for ${addon.name}`).fill("30.25");
  await expect(section).toContainText("₹35.7");
  await section.getByRole("button", { name: "Use location price", exact: true }).click();
  await expect(section).toContainText("Location price · ₹0 before GST");
  await chooseLocation(page, other.name);
  await expect(section.locator(".addon-card")).toHaveCount(0);
  await expect(section.getByRole("list", { name: "Selected premium addons" })).toHaveCount(0);
  await expect(section).toContainText("No premium addons configured");
});

test("creating an addon inside a location shares it and saves independent location pricing", async ({ page, request }) => {
  const tag = randomUUID().slice(0, 6), name = `Site-created service ${tag}`;
  const site = await createLocation(request, `Inline addon site ${tag}`);
  await page.goto("/admin/proposals?view=settings#locations");
  await page.getByRole("button", { name: new RegExp(site.name) }).click();
  const section = page.getByRole("region", { name: "Location premium addons" });
  await section.getByRole("button", { name: "Create shared addon", exact: true }).click();
  await section.getByLabel("Addon name", { exact: true }).fill(name);
  await section.getByRole("combobox", { name: "Billing", exact: true }).selectOption("one_time");
  await section.getByLabel("Default addon unit price").fill("125.50");
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/studio/proposals/addons", async route => {
    if (route.request().method() === "POST") await gate;
    await route.continue();
  });
  const creating = page.waitForResponse(r => r.url().endsWith("/proposals/addons") && r.request().method() === "POST");
  // Enter saves this inline editor, without accidentally submitting the parent location.
  await section.getByLabel("Default addon unit price").press("Enter");
  await expect(page.getByRole("button", { name: "Save location", exact: true })).toBeDisabled();
  release();
  const created = await creating; expect(created.status(), await created.text()).toBe(201);
  const addon: Addon = await created.json();
  expect((await boot(request)).addons?.find(a => a.id === addon.id)?.default_price).toBe(125.5);
  await expect(section.getByRole("list", { name: "Selected premium addons" })).toContainText(name);
  await section.getByLabel(`Location price for ${name}`).fill("0");
  await section.getByRole("button", { name: "Use common price", exact: true }).click();
  await expect(section.getByLabel(`Location price for ${name}`)).toHaveValue("");
  await section.getByLabel(`Location price for ${name}`).fill("75.25");
  await page.getByText("Included service details & allowances", { exact: true }).click();
  await page.getByLabel("Included details for Shared Wi-Fi", { exact: true }).fill("Demo allowance, shared internet included.");
  const saving = page.waitForResponse(r => r.url().endsWith(`/locations/${site.id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const saved = await saving; expect(saved.status(), await saved.text()).toBe(200);
  const location: LocationOut = await saved.json();
  expect(location.config.addons).toEqual([{ addon_id: addon.id, price_override: 75.25 }]);
  expect(location.config.amenity_notes?.["Shared Wi-Fi"]).toBe("Demo allowance, shared internet included.");
  expect((await boot(request)).addons?.find(a => a.id === addon.id)?.default_price).toBe(125.5);
});
