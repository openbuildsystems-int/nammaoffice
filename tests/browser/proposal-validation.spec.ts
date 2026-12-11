import { test, expect, type Page } from "./dialog-fixture";
import fs from "node:fs";
import { Pool } from "pg";
import type { Bootstrap, ProposalDetail } from "../../components/studio/proposals/types";

const config = JSON.parse(fs.readFileSync(".local/verification.json", "utf8"));
const api = "/api/studio/proposals";
const created: string[] = [];

async function settings(page: Page) {
  await page.goto("/admin/proposals?view=settings");
  await expect(page.getByRole("heading", { name: "Proposal settings", exact: true })).toBeVisible();
}
async function proposal(page: Page) {
  await page.goto("/admin/proposals");
  await page.getByRole("button", { name: "New proposal", exact: true }).first().click();
  await page.getByLabel("Client name", { exact: true }).fill("Fictional validation client");
  await page.getByLabel("Seat count", { exact: true }).fill("10");
  await page.getByLabel("Monthly cost per seat (₹)", { exact: true }).fill("4250");
}
async function fieldError(page: Page, label: string, pattern: RegExp) {
  const field = page.getByLabel(label, { exact: true });
  await expect(field).toBeFocused(); await expect(field).toHaveAttribute("aria-invalid", "true");
  const id = await field.getAttribute("aria-describedby"); expect(id).toBeTruthy();
  const alert = page.locator(`[id=${JSON.stringify(id)}]`);
  await expect(alert).toHaveAttribute("role", "alert"); await expect(alert).toContainText(pattern);
  await expect(alert).toBeInViewport({ ratio: 1 });
}

test.beforeEach(async ({ page, request, baseURL }) => {
  const dbURL = new URL(config.databaseURL), base = new URL(baseURL!);
  if (![dbURL.hostname, base.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !dbURL.pathname.startsWith("/nammaoffice_verify_") || base.origin !== config.baseURL) throw new Error("Isolated local verification fixture required.");
  const db = new Pool({ connectionString: config.databaseURL });
  try { await db.query('DELETE FROM "rateLimit"'); await db.query("DELETE FROM studio_limits"); } finally { await db.end(); }
  for (const client of [page.request, request]) expect((await client.post("/api/auth/sign-in/email", { headers: { origin: config.baseURL }, data: config.users.admin })).status()).toBe(200);
  expect((await (await request.get("/api/studio/status")).json()).localMail).toBe(true);
});
test.afterEach(async () => {
  const db = new Pool({ connectionString: config.databaseURL });
  try {
    for (const id of created.splice(0)) {
      await db.query("DELETE FROM studio_proposal_notifications WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposal_comments WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposal_events WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposal_files WHERE version_id IN (SELECT id FROM studio_proposal_versions WHERE proposal_id=$1)", [id]);
      await db.query("DELETE FROM studio_proposal_versions WHERE proposal_id=$1", [id]);
      await db.query("DELETE FROM studio_proposals WHERE id=$1", [id]);
    }
  } finally { await db.end(); }
});

test("monthly pricing keeps typed values, rejects fractional or out-of-range amounts and generates a real zero-price PDF", async ({ page, request }, info) => {
  await page.setViewportSize({ width: 390, height: 844 }); await proposal(page);
  let writes = 0;
  page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname === api) writes++; });
  const price = page.getByLabel("Monthly cost per seat (₹)", { exact: true }), generate = page.getByRole("button", { name: "Generate draft", exact: true });
  for (const value of ["", "-", "12.75", "-1", "10000001"]) {
    await price.fill(value); await expect(price).toHaveValue(value);
    await generate.click(); await expect(price).toHaveValue(value);
    await fieldError(page, "Monthly cost per seat (₹)", /Monthly cost per seat: Enter/);
  }
  expect(writes).toBe(0);
  await page.screenshot({ path: info.outputPath("proposal-price-validation-390.png"), animations: "disabled" });
  await price.fill("0"); await expect(price).toHaveValue("0");
  const completed = page.waitForResponse(response => response.request().method() === "POST" && new URL(response.url()).pathname === api);
  await generate.click(); const response = await completed; expect(response.status(), await response.text()).toBe(201);
  const detail: ProposalDetail = await response.json(); created.push(detail.id);
  expect(response.request().postDataJSON().inputs.price_per_seat).toBe(0); expect(writes).toBe(1);
  await expect(page.getByRole("heading", { name: "Fictional validation client", exact: true })).toBeVisible();
  const preview = await request.get(`${api}/${detail.id}/versions/1/preview.pdf`);
  expect(preview.status()).toBe(200); expect((await preview.body()).subarray(0, 5).toString()).toBe("%PDF-");
});

test("seat counts, validity and requirement rows explain invalid input without changing it", async ({ page }) => {
  await proposal(page);
  const generate = page.getByRole("button", { name: "Generate draft", exact: true });
  for (const [label, values, valid] of [
    ["Seat count", ["", "1.5", "100001"], "10"],
    ["Valid for (days)", ["", "1.5", "366"], "30"],
    ["Seat equivalent 1", ["", "9.5", "100001"], "10"],
  ] as const) {
    const field = page.getByLabel(label, { exact: true });
    for (const value of values) { await field.fill(value); await generate.click(); await expect(field).toHaveValue(value); await fieldError(page, label, /Enter/); }
    await field.fill(valid);
  }
  await page.getByRole("button", { name: "Row", exact: true }).click();
  await generate.click(); await fieldError(page, "Requirement 2", /Enter a requirement for row 2/);
  await expect(page.getByLabel("Client name", { exact: true })).toHaveValue("Fictional validation client");
});

test("an invalid saved default opens its hidden terms section and focuses the actual field", async ({ page }) => {
  await page.route(`**${api}/bootstrap`, async route => {
    const response = await route.fetch(); const body: Bootstrap = await response.json();
    body.settings.terms.lock_in = "Legacy value ".repeat(10);
    for (const location of body.locations) location.config.terms = null;
    await route.fulfill({ response, json: body });
  });
  await proposal(page); const terms = page.locator("details").filter({ has: page.getByRole("heading", { name: "Terms & conditions", exact: true }) });
  await expect(terms).not.toHaveAttribute("open", "");
  await page.getByRole("button", { name: "Generate draft", exact: true }).click();
  await expect(terms).toHaveAttribute("open", ""); await fieldError(page, "Lock-in period", /60 characters or fewer/);
});

test("company settings keep errors beside the fields and preserve the draft through pending and failed saves", async ({ page }, info) => {
  await page.setViewportSize({ width: 390, height: 844 }); await settings(page);
  await page.getByRole("tab", { name: "Company & terms", exact: true }).click();
  const name = page.getByLabel("Company name", { exact: true }), save = page.getByRole("button", { name: "Save company settings", exact: true });
  await name.fill("   "); await save.click(); await fieldError(page, "Company name", /Enter the company name/);
  await name.fill("Fictional retained company");
  await page.getByLabel("Reference prefix", { exact: true }).fill("A$"); await save.click(); await fieldError(page, "Reference prefix", /capital letters or digits/);
  await page.getByLabel("Reference prefix", { exact: true }).fill("NO");
  const validity = page.getByLabel("Default validity (days)", { exact: true });
  for (const value of ["", "1.5", "366"]) { await validity.fill(value); await save.click(); await expect(validity).toHaveValue(value); await fieldError(page, "Default validity (days)", /Enter/); }
  await validity.fill("30"); let calls = 0; const bodies: unknown[] = [];
  let release!: () => void; const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route(`**${api}/settings`, async route => {
    if (route.request().method() !== "PUT") return route.continue();
    bodies.push(route.request().postDataJSON()); calls++;
    if (calls === 1) { await pending; await route.fulfill({ status: 503, json: { error: "Settings are temporarily unavailable. Try again." } }); }
    else await route.fulfill({ status: 200, json: { revision: 99 } });
  });
  await save.click(); await expect(name).toBeDisabled(); await page.getByRole("button", { name: "Saving…", exact: true }).dispatchEvent("click");
  expect(calls).toBe(1); release();
  await expect(page.getByRole("alert").filter({ hasText: "Settings are temporarily unavailable" })).toBeInViewport({ ratio: 1 });
  await expect(name).toHaveValue("Fictional retained company"); await expect(name).toBeEnabled();
  await page.screenshot({ path: info.outputPath("company-save-error-390.png"), animations: "disabled" });
  await save.click(); await expect.poll(() => calls).toBe(2); expect(bodies[1]).toEqual(bodies[0]);
});

test("location parking uses whole-number server limits and keeps blank or fractional entries available for correction", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 }); await settings(page);
  await page.getByRole("tab", { name: "Locations", exact: true }).click();
  await page.getByRole("button", { name: "Add location", exact: true }).click();
  await page.getByLabel("Display name", { exact: true }).fill("Fictional parking validation");
  await page.getByLabel("Short name", { exact: true }).fill("Validation site");
  await page.getByLabel("Address (one line per line)", { exact: true }).fill("123 Fictional Street");
  const save = page.getByRole("button", { name: "Save location", exact: true });
  let writes = 0; page.on("request", request => { if (request.method() === "POST" && new URL(request.url()).pathname === `${api}/locations`) writes++; });
  for (const [label, max] of [["Bike parks included", 100000], ["Extra bike rate (₹)", 1000000], ["Extra bikes available", 100000], ["Car parks included", 100000], ["Extra car rate (₹)", 1000000], ["Extra cars available", 100000]] as const) {
    const field = page.getByLabel(label, { exact: true });
    for (const value of ["", "1.5", String(max + 1)]) { await field.fill(value); await save.click(); await expect(field).toHaveValue(value); await fieldError(page, label, /Enter/); }
    await field.fill("0");
  }
  expect(writes).toBe(0);
  let submitted: { config: { parking: Record<string, number> } } | undefined;
  await page.route(`**${api}/locations`, async route => {
    if (route.request().method() !== "POST") return route.continue();
    submitted = route.request().postDataJSON(); await route.fulfill({ status: 503, json: { error: "Save unavailable. Please retry." } });
  });
  await save.click(); await expect.poll(() => submitted).toBeTruthy();
  expect(Object.values(submitted!.config.parking)).toEqual([0, 0, 0, 0, 0, 0]);
  await expect(page.getByRole("alert").filter({ hasText: "Save unavailable" })).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel("Display name", { exact: true })).toHaveValue("Fictional parking validation");
});

test("actual API validation returns friendly field context for company, nested parking and pricing failures", async ({ request }) => {
  const boot: Bootstrap = await (await request.get(`${api}/bootstrap`)).json();
  const headers = { origin: config.baseURL };
  const settings = await request.put(`${api}/settings`, { headers, data: { company: { ...boot.settings.company, ref_prefix: "$BAD" }, terms: boot.settings.terms, amenities: boot.settings.amenities, revision: boot.settings.revision } });
  expect(settings.status()).toBe(422); const settingError = await settings.json(); expect(settingError.error).toMatch(/Reference prefix.*capital letters or digits/); expect(settingError.fieldErrors["company.ref_prefix"]).toHaveLength(1);
  const location = await request.post(`${api}/locations`, { headers, data: { name: "Fictional invalid location", config: { ...boot.locations[0].config, parking: { ...boot.locations[0].config.parking, bike_extra_rate: 1000001 } } } });
  expect(location.status()).toBe(422); const locationError = await location.json(); expect(locationError.error).toMatch(/Extra bike rate.*1,000,000/); expect(locationError.fieldErrors["config.parking.bike_extra_rate"]).toHaveLength(1);
  for (const price of [-1, 0.5, 10000001]) {
    const response = await request.post(api, { headers, data: { location_id: boot.locations[0].id, inputs: { client_name: "Fictional invalid pricing", seat_count: 2, price_per_seat: price, terms: {}, requirements: [{ requirement: "Workstations", seat_equivalent: 2 }], proposal_date: "2026-10-06" } } });
    expect(response.status()).toBe(422); const body = await response.json(); expect(body.error).toMatch(/Monthly cost per seat: Enter/); expect(body.fieldErrors["inputs.price_per_seat"]).toHaveLength(1);
    expect(body.error).not.toMatch(/price_per_seat|pattern|int_from_float|pydantic/i);
  }
});

test("signing out other sessions prevents duplicate requests and recovers from a connection failure", async ({ page }) => {
  await page.goto("/admin/security");
  await page.getByLabel("Current password", { exact: true }).fill("Retained current value");
  await page.getByLabel(/^New password/).fill("Retained new value");
  let calls = 0; let release!: () => void;
  const pending = new Promise<void>(resolve => { release = resolve; });
  await page.route("**/api/auth/revoke-other-sessions", async route => {
    calls++;
    if (calls === 1) { await pending; await route.abort("failed"); }
    else await route.fulfill({ status: 200, json: { status: true } });
  });
  await page.getByRole("button", { name: "Sign out other sessions", exact: true }).click();
  const signingOut = page.getByRole("button", { name: "Signing out…", exact: true });
  await expect(signingOut).toBeDisabled(); await expect(page.getByRole("button", { name: "Update password", exact: true })).toBeDisabled();
  await signingOut.dispatchEvent("click"); expect(calls).toBe(1); release();
  await expect(page.getByRole("main").getByRole("alert")).toContainText(/reach the server|sign out|fetch|network/i);
  await expect(page.getByLabel("Current password", { exact: true })).toHaveValue("Retained current value");
  await expect(page.getByLabel(/^New password/)).toHaveValue("Retained new value");
  await page.getByRole("button", { name: "Sign out other sessions", exact: true }).click();
  await expect(page.getByRole("main").getByRole("status")).toContainText("All other sessions have been signed out.");
  expect(calls).toBe(2); await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
});
