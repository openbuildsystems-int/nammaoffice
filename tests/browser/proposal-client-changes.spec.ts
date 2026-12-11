import { test, expect } from "./dialog-fixture";
import type { APIRequestContext } from "@playwright/test";
import fs from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Bootstrap, LocationOut, ProposalDetail } from "../../components/studio/proposals/types";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const api = "/api/studio/proposals";
const headers = { origin: config.baseURL };
async function login(request: APIRequestContext, key = "admin") {
  expect((await request.post("/api/auth/sign-in/email", { headers, data: config.users[key] })).status()).toBe(200);
}
async function bootstrap(request: APIRequestContext): Promise<Bootstrap> { return (await request.get(`${api}/bootstrap`)).json(); }
async function createLocation(request: APIRequestContext, name: string, rate = 10000) {
  const boot = await bootstrap(request);
  const response = await request.post(`${api}/locations`, { headers, data: { name, config: { ...boot.locations[0].config,
    default_seat_rate: rate, terms: { ...boot.settings.terms, lock_in: "12 Months", agreement_period: "24 Months", security_deposit: "03 Months" },
  } } });
  expect(response.status(), await response.text()).toBe(201);
  return response.json() as Promise<LocationOut>;
}
async function proposalState(id: string) {
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    const result: Record<string, unknown> = {};
    for (const table of ["studio_proposals", "studio_proposal_versions", "studio_proposal_events", "studio_proposal_comments"]) {
      result[table] = (await db.query(`SELECT to_jsonb(t) AS value FROM ${table} t WHERE ${table === "studio_proposals" ? "id" : "proposal_id"}=$1 ORDER BY id`, [id])).rows;
    }
    result.files = (await db.query("SELECT f.version_id,f.kind,encode(sha256(f.content),'hex') AS hash FROM studio_proposal_files f JOIN studio_proposal_versions v ON v.id=f.version_id WHERE v.proposal_id=$1 ORDER BY f.version_id,f.kind", [id])).rows;
    return result;
  } finally { await db.end(); }
}
test.beforeEach(async ({ request, page }) => {
  const dbURL = new URL(config.databaseURL);
  if (dbURL.hostname !== "127.0.0.1" || !dbURL.pathname.startsWith("/nammaoffice_verify_") || new URL(config.baseURL).hostname !== "127.0.0.1") throw new Error("Isolated local fixtures only.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  await login(request); await login(page.request);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
});

test("search, location defaults, GST discount and cloning preserve the approved original", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const name = `Client changes ${randomUUID().slice(0, 8)}`;
  const location = await createLocation(request, name);
  await page.goto("/admin/proposals?view=new");
  await page.getByLabel("Location", { exact: true }).click();
  await page.getByRole("combobox", { name: "Search locations" }).fill(name);
  await expect(page.getByRole("option", { name: new RegExp(name) })).toHaveCount(1);
  await page.getByRole("combobox", { name: "Search locations" }).press("Enter");
  await expect(page.getByLabel("Monthly cost per seat (₹)", { exact: true })).toHaveValue("10000");
  await page.getByText("Terms & conditions", { exact: true }).click();
  await expect(page.getByLabel("Agreement period", { exact: true })).toHaveValue("24 Months");
  await expect(page.getByLabel("Lock-in period", { exact: true })).toHaveValue("12 Months");
  await expect(page.getByLabel("Security deposit", { exact: true })).toHaveValue("03 Months");
  await page.getByLabel("Client name", { exact: true }).fill(name);
  await page.getByLabel("Seat count", { exact: true }).fill("12");
  await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("8500");
  await expect(page.locator(".proposal-price-summary")).toContainText("₹1,20,360");
  await expect(page.locator(".proposal-price-summary")).toContainText("Inclusive of 18% GST");
  await expect(page.getByRole("status").filter({ hasText: "Discount:" })).toContainText("15%");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`proposal-pricing-${width}.png`), fullPage: true });
  }
  const generation = page.waitForResponse(r => new URL(r.url()).pathname === api && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  const generated = await generation; expect(generated.status(), await generated.text()).toBe(201);
  const original: ProposalDetail = await generated.json();
  expect(original.location_id).toBe(location.id);
  expect(original.versions[0].inputs.standard_price_per_seat).toBe(10000);
  expect((await request.post(`${api}/${original.id}/approve`, { headers, data: { version: 1 } })).status()).toBe(200);
  await page.reload();
  await expect(page.getByRole("button", { name: "Download PDF", exact: true })).toBeVisible();
  const before = await proposalState(original.id);
  await page.getByRole("button", { name: "Clone proposal", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Clone proposal", exact: true })).toBeVisible();
  await expect(page.getByLabel("Client name", { exact: true })).toHaveValue(name);
  await page.getByLabel("Client name", { exact: true }).fill(`${name} clone`);
  await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("8000");
  const cloning = page.waitForResponse(r => r.url().endsWith(`/${original.id}/clone`) && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  const cloned = await cloning; expect(cloned.status(), await cloned.text()).toBe(201);
  const copy: ProposalDetail = await cloned.json();
  expect(copy.id).not.toBe(original.id); expect(copy.ref_no).not.toBe(original.ref_no);
  expect(copy.status).toBe("pending_approval"); expect(copy.current_version).toBe(1);
  expect(copy.comments).toEqual([]); expect(copy.versions[0].decided_at).toBeNull();
  expect(await proposalState(original.id)).toEqual(before);
  expect(copy.events.some(e => e.action === "cloned" && e.detail.source_id === original.id)).toBe(true);
});

test("staff add shared amenities and locations publish their selected additions", async ({ page, request }) => {
  const label = `Quiet room ${randomUUID().slice(0, 8)}`;
  await login(request, "sales");
  const results = await Promise.all([label, label.toUpperCase()].map(value => request.post(`${api}/settings/amenities`, { headers, data: { label: value } })));
  for (const response of results) expect(response.status(), await response.text()).toBe(200);
  const common = await (await request.get("/api/studio/amenities")).json();
  expect(common.amenities.filter((a: string) => a.toLowerCase() === label.toLowerCase())).toHaveLength(1);
  expect((await request.put(`${api}/settings`, { headers, data: {} })).status()).toBe(403);
  await login(page.request, "member");
  const listed = await (await page.request.get("/api/studio/entries?kind=location")).json();
  const source = listed.items.find((entry: { published_revision: string | null }) => entry.published_revision);
  expect(source).toBeTruthy();
  await page.goto(`/admin/locations?edit=${source.id}`);
  await page.getByLabel("Search or add an amenity").fill(label);
  await page.getByRole("checkbox", { name: label, exact: false }).check();
  const second = `Added from location ${randomUUID().slice(0, 8)}`;
  await page.getByLabel("Search or add an amenity").fill(second);
  await page.getByRole("button", { name: `Add “${second}” to shared amenities` }).click();
  await expect(page.getByRole("checkbox", { name: second, exact: true })).toBeChecked();
  const save = page.waitForResponse(r => r.url().endsWith("/api/studio/entries") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const saved = await save; expect(saved.status(), await saved.text()).toBe(200);
  const entry = await saved.json();
  expect(entry.draft.location.customAmenities.map((a: { name: string }) => a.name)).toContain(second);
  const publish = await page.request.patch(`/api/studio/entries/${entry.id}`, { headers, data: { action: "publish", version: entry.version } });
  expect(publish.status(), await publish.text()).toBe(200);
  const html = await (await request.get(`/locations/${entry.draft.location.citySlug}/${entry.draft.slug}`)).text();
  expect(html).toContain(second);
  const boot = await bootstrap(request); expect(boot.settings.amenities).toContain(second);
});

test("server fixes the standard rate, rejects stale clones and respects proposal privacy", async ({ request, browser }) => {
  test.setTimeout(120000);
  const location = await createLocation(request, `Pricing authority ${randomUUID().slice(0, 8)}`);
  const boot = await bootstrap(request);
  const inputs = { client_name: "Authority fixture", seat_count: 1, price_per_seat: 9500, standard_price_per_seat: 999999,
    terms: boot.settings.terms, requirements: [{ requirement: "Desk", proposed: "1 desk", seat_equivalent: 1 }], proposal_date: "2026-10-08" };
  await login(request, "sales");
  const response = await request.post(api, { headers, data: { location_id: location.id, inputs } });
  expect(response.status(), await response.text()).toBe(201); const original = await response.json();
  expect(original.versions[0].inputs.standard_price_per_seat).toBe(10000);
  const before = await proposalState(original.id);
  const body = { location_id: location.id, inputs, expected_version: 5 };
  expect((await request.post(`${api}/${original.id}/clone`, { headers, data: body })).status()).toBe(409);
  const other = await browser.newContext({ baseURL: config.baseURL });
  try {
    const db = new Pool({ connectionString: config.databaseURL });
    try { await db.query('UPDATE "user" SET modules=ARRAY[\'proposals\'] WHERE id=$1', [config.users.spare.id]); } finally { await db.end(); }
    await login(other.request, "spare");
    expect((await other.request.post(`${api}/${original.id}/clone`, { headers, data: { ...body, expected_version: 1 } })).status()).toBe(404);
  } finally { await other.close(); }
  expect(await proposalState(original.id)).toEqual(before);
});

test("a large location list supports keyboard search, empty results and switching defaults", async ({ page, request }, info) => {
  const boot = await bootstrap(request);
  const real = boot.locations[0];
  const locations = Array.from({ length: 300 }, (_, i) => ({ ...real, id: randomUUID(), name: `Workspace ${String(i).padStart(3, "0")}`, config: {
    ...real.config, default_seat_rate: 5000 + i, short_name: `City ${i}`, terms: { ...boot.settings.terms, lock_in: `${i + 1} Months` },
  } }));
  await page.route(`**${api}/bootstrap`, route => route.fulfill({ json: { ...boot, locations } }));
  await page.goto("/admin/proposals?view=new");
  await page.getByLabel("Location", { exact: true }).click();
  const search = page.getByRole("combobox", { name: "Search locations" });
  await search.fill("City 299");
  await expect(page.getByRole("option")).toHaveCount(1);
  await page.screenshot({ path: info.outputPath("location-search.png") });
  await search.press("Enter");
  await expect(page.getByLabel("Monthly cost per seat (₹)", { exact: true })).toHaveValue("5299");
  await page.getByText("Terms & conditions", { exact: true }).click();
  await expect(page.getByLabel("Lock-in period", { exact: true })).toHaveValue("300 Months");
  await page.getByLabel("Location", { exact: true }).click();
  await search.fill("No matching place");
  await expect(page.getByRole("status").filter({ hasText: "No locations match" })).toBeVisible();
  await search.press("Escape");
  await expect(page.getByLabel("Location", { exact: true })).toContainText("Workspace 299");
});

test("location editor saves its rate and agreement terms independently", async ({ page, request }, info) => {
  const name = `Configured site ${randomUUID().slice(0, 8)}`;
  const location = await createLocation(request, name);
  await page.goto("/admin/proposals?view=settings#locations");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  const editor = page.getByRole("form", { name: "Location details", exact: true });
  await editor.getByLabel("Default monthly seat rate (₹)", { exact: true }).fill("7200");
  await editor.getByLabel("Agreement period", { exact: true }).fill("36 Months");
  await editor.getByLabel("Lock-in period", { exact: true }).fill("18 Months");
  await editor.getByLabel("Security deposit", { exact: true }).fill("04 Months");
  await page.setViewportSize({ width: 390, height: 844 });
  await editor.getByLabel("Default monthly seat rate (₹)", { exact: true }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: info.outputPath("location-terms-mobile.png") });
  const save = page.waitForResponse(r => r.url().endsWith(`/locations/${location.id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const saved = await save; expect(saved.status(), await saved.text()).toBe(200);
  const body: LocationOut = await saved.json();
  expect(body.config.default_seat_rate).toBe(7200);
  expect(body.config.terms).toMatchObject({ agreement_period: "36 Months", lock_in: "18 Months", security_deposit: "04 Months" });
  const boot = await bootstrap(request);
  expect(boot.locations.find(l => l.id === location.id)?.config).toEqual(body.config);
  expect(boot.settings.terms.agreement_period).not.toBe("36 Months");
});

test("amenities have no count cap in the catalogue, site settings or generated proposal", async ({ page, request }, info) => {
  test.setTimeout(150000);
  const boot = await bootstrap(request);
  const suffix = randomUUID().slice(0, 8);
  const labels = Array.from({ length: 501 }, (_, i) => `Shared amenity ${String(i).padStart(3, "0")} ${suffix}`);
  const settings = await request.put(`${api}/settings`, { headers, data: {
    company: boot.settings.company, terms: boot.settings.terms,
    amenities: [...boot.settings.amenities, ...labels], revision: boot.settings.revision,
  } });
  expect(settings.status(), await settings.text()).toBe(200);
  const name = `Unrestricted amenities ${suffix}`;
  const created = await request.post(`${api}/locations`, { headers, data: {
    name, config: { ...boot.locations[0].config, amenities: labels.slice(0, 80) },
  } });
  expect(created.status(), await created.text()).toBe(201);
  const location: LocationOut = await created.json();
  await page.goto("/admin/proposals?view=settings#locations");
  await page.getByRole("button", { name: new RegExp(name) }).click();
  const picker = page.locator(".proposal-amenity-trigger").filter({ hasText: /^\d+ selected$/ });
  await expect(picker).toHaveText("80 selected");
  await picker.click();
  await page.getByRole("textbox", { name: "Search amenities", exact: true }).fill(labels[80]);
  await page.getByRole("option", { name: labels[80], exact: true }).click();
  const addition = `New shared amenity ${suffix}`;
  await page.getByRole("textbox", { name: "Search amenities", exact: true }).fill(addition);
  await page.getByRole("button", { name: `Add “${addition}” to the catalogue`, exact: true }).click();
  await expect(picker).toHaveText("82 selected");
  await page.getByRole("button", { name: "Done", exact: true }).click();
  const saving = page.waitForResponse(r => r.url().endsWith(`/locations/${location.id}`) && r.request().method() === "PATCH");
  await page.getByRole("button", { name: "Save location", exact: true }).click();
  const saved = await saving; expect(saved.status(), await saved.text()).toBe(200);
  const selected = [...labels.slice(0, 81), addition];
  expect((await saved.json()).config.amenities).toEqual(selected);
  await page.reload();
  await page.getByRole("button", { name: new RegExp(name) }).click();
  await expect(picker).toHaveText("82 selected");
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await picker.scrollIntoViewIfNeeded();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath(`unlimited-amenities-${width}.png`) });
  }
  await page.goto("/admin/proposals?view=new");
  await page.getByLabel("Location", { exact: true }).click();
  await page.getByRole("combobox", { name: "Search locations" }).fill(name);
  await page.getByRole("combobox", { name: "Search locations" }).press("Enter");
  await page.getByRole("heading", { name: "Amenities", exact: true }).click();
  await expect(picker).toHaveText("82 selected");
  await picker.click();
  await page.getByRole("textbox", { name: "Search amenities", exact: true }).fill(labels[81]);
  await page.getByRole("option", { name: labels[81], exact: true }).click();
  await page.getByRole("button", { name: "Done", exact: true }).click();
  await expect(picker).toHaveText("83 selected");
  await page.getByLabel("Client name", { exact: true }).fill(name);
  await page.getByLabel("Seat count", { exact: true }).fill("12");
  await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("8500");
  const generation = page.waitForResponse(r => new URL(r.url()).pathname === api && r.request().method() === "POST");
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  const generated = await generation; expect(generated.status(), await generated.text()).toBe(201);
  const proposal: ProposalDetail = await generated.json();
  expect(proposal.versions[0].inputs.amenities).toEqual([...selected, labels[81]]);
  expect(proposal.versions[0].page_count).toBeGreaterThan(5);
  const preview = await request.get(`${api}/${proposal.id}/versions/1/preview.pdf`);
  expect(preview.status()).toBe(200);
  fs.writeFileSync(info.outputPath("unlimited-amenities-preview.pdf"), await preview.body());
  expect((await bootstrap(request)).locations.find(l => l.id === location.id)?.config.amenities).toEqual(selected);
});

test("website locations select and save more than thirty additional shared amenities", async ({ page, request }) => {
  const listed = await (await request.get("/api/studio/entries?kind=location")).json();
  const source = listed.items.find((entry: { published_revision: string | null }) => entry.published_revision);
  const suffix = randomUUID().slice(0, 8);
  const customAmenities = Array.from({ length: 30 }, (_, i) => ({ name: `Website service ${i} ${suffix}`, description: "" }));
  const id = randomUUID();
  const created = await request.post("/api/studio/entries", { headers, data: { id, kind: "location", version: 0,
    data: { ...source.draft, title: `Amenity selection ${suffix}`, slug: `amenity-selection-${suffix}`,
      location: { ...source.draft.location, customAmenities } },
  } });
  expect(created.status(), await created.text()).toBe(200);
  await login(page.request, "member");
  await page.goto(`/admin/locations?edit=${id}`);
  const addition = `Additional website service ${suffix}`;
  await page.getByLabel("Search or add an amenity").fill(addition);
  await page.getByRole("button", { name: `Add “${addition}” to shared amenities` }).click();
  await expect(page.getByRole("checkbox", { name: addition, exact: true })).toBeChecked();
  const saving = page.waitForResponse(r => r.url().endsWith("/api/studio/entries") && r.request().method() === "POST");
  await page.getByRole("button", { name: "Save draft", exact: true }).click();
  const saved = await saving; expect(saved.status(), await saved.text()).toBe(200);
  expect((await saved.json()).draft.location.customAmenities).toEqual([...customAmenities, { name: addition, description: "" }]);
  await page.reload();
  await page.getByLabel("Search or add an amenity").fill(addition);
  await expect(page.getByRole("checkbox", { name: addition, exact: true })).toBeChecked();
});
