import { test, expect, type Page } from "./dialog-fixture";
import { cities, locations } from "../../lib/data/locations";

test.use({ viewport: { width: 390, height: 844 }, timezoneId: "Asia/Kolkata", reducedMotion: "reduce" });

test.beforeEach(async ({ page, baseURL }) => {
  if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Local mocked verification only");
  await page.clock.setFixedTime(new Date("2026-10-06T10:00:00+05:30"));
  await page.route(/googletagmanager|google-analytics|connect\.facebook/, route => route.abort());
  // Every write is intercepted; these tests must never submit to a provider.
  await page.route("**/api/**", route => ["GET", "HEAD"].includes(route.request().method()) ? route.continue() : route.fulfill({ status: 500, json: { error: "Unexpected test write" } }));
  await page.route("**/api/public/locations", route => route.fulfill({ json: { cities, locations } }));
});

async function openForm(page: Page, path: string) {
  await page.goto(path, { waitUntil: "domcontentloaded" });
  const form = page.locator("main form");
  await expect(form).toHaveCount(1); // Verification server runs custom forms, never hosted provider submissions.
  return form;
}

async function inViewport(page: Page, selector: string) {
  const bounds = await page.locator(selector).evaluate(el => {
    const r = el.getBoundingClientRect();
    return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, width: innerWidth, height: innerHeight };
  });
  expect(bounds.top).toBeGreaterThanOrEqual(110);
  expect(bounds.bottom).toBeLessThanOrEqual(bounds.height);
  expect(bounds.left).toBeGreaterThanOrEqual(0);
  expect(bounds.right).toBeLessThanOrEqual(bounds.width);
}

for (const [path, firstLabel, submit] of [
  ["/bookings", "Company Name", "Submit booking"],
  ["/registration/company", "Company Name", "Register"],
  ["/registration/user", "Name", "Register"],
  ["/registration/vendor", "Vendor Name", "Register"],
  ["/service-request", "Requesting Company Name", "Raise service request"],
]) {
  test(`${path}: blank submit focuses a linked readable error without a request`, async ({ page }) => {
    const writes: string[] = [];
    page.on("request", request => { if (request.method() === "POST") writes.push(request.url()); });
    const form = await openForm(page, path);
    await form.getByRole("button", { name: submit, exact: true }).click();
    const first = form.getByLabel(firstLabel, { exact: false }).first();
    await expect(first).toBeFocused();
    await expect(first).toHaveAttribute("aria-invalid", "true");
    const errorId = (await first.getAttribute("aria-describedby"))!;
    await expect(page.locator(`[id="${errorId}"]`)).toContainText(/Required|required/);
    expect(writes).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);
  });
}

async function fillService(page: Page) {
  await page.getByLabel("Requesting Company Name").fill("Fixture company");
  await page.getByLabel("Requesting Person Name").fill("Fixture person");
  await page.getByLabel("Phone", { exact: false }).fill("+91 98765 43210");
  await page.getByLabel("Requesting Person Email (Primary)").fill("fixture@example.invalid");
  await page.getByLabel("Ticket Title").fill("Fixture service issue");
  await page.getByLabel("Branch Name").selectOption("SALEM TIDEL NEO");
  await page.getByLabel(/^Area\*?$/).selectOption("Work Place");
  await page.getByLabel("Issue Description").fill("Preserve the complete description through a failed request.");
}

const pdf = { name: "fixture.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF-1.7 fixture") };

test("multipart failure is focused, blocks duplicate submits and preserves text/files for a confirmed retry", async ({ page }, info) => {
  let requests = 0;
  let release: (() => void) | undefined;
  const bodies: string[] = [];
  await page.route("**/api/service-request", async route => {
    requests++;
    bodies.push(route.request().postDataBuffer()!.toString());
    if (requests === 1) {
      await new Promise<void>(resolve => { release = resolve; });
      await route.fulfill({ status: 503, json: { error: { pattern: "/^[a-z]+$/" } } });
    } else if (requests === 2) await route.fulfill({ status: 200, json: {} });
    else await route.fulfill({ status: 200, json: { success: true } });
  });
  const form = await openForm(page, "/service-request");
  await fillService(page);
  await page.getByLabel("Attachments (Optional)", { exact: true }).setInputFiles(pdf);
  await form.getByRole("button", { name: "Raise service request", exact: true }).click();
  await expect.poll(() => requests).toBe(1);
  await expect(page.getByLabel("Requesting Company Name")).toBeDisabled();
  await expect(form.getByRole("button", { name: "Remove fixture.pdf" })).toBeDisabled();
  await form.evaluate(el => { (el as HTMLFormElement).requestSubmit(); (el as HTMLFormElement).requestSubmit(); });
  expect(requests).toBe(1);
  release!();
  const alert = form.getByRole("alert");
  await expect(alert).toBeFocused();
  await expect(alert).toContainText("Your details are still here");
  await expect(alert).not.toContainText(/pattern|regex/);
  await inViewport(page, "main form [role=alert]");
  await expect(page.getByLabel("Issue Description")).toHaveValue("Preserve the complete description through a failed request.");
  await expect(form.getByText("fixture.pdf", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("public-multipart-retry-390.png") });
  await form.getByRole("button", { name: "Raise service request", exact: true }).click();
  await expect.poll(() => requests).toBe(2);
  await expect(form.getByRole("alert")).toBeFocused();
  await expect(page.getByRole("heading", { name: "Ticket received" })).toHaveCount(0);
  await form.getByRole("button", { name: "Raise service request", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ticket received" })).toBeVisible();
  expect(requests).toBe(3);
  for (const body of bodies) { expect(body).toContain("fixture.pdf"); expect(body).toContain("Preserve the complete description"); }
});

test("an invalid attachment cannot silently submit and replacing it restores the retry path", async ({ page }) => {
  let requests = 0;
  await page.route("**/api/service-request", route => { requests++; return route.fulfill({ json: { success: true } }); });
  const form = await openForm(page, "/service-request");
  await fillService(page);
  const file = page.getByLabel("Attachments (Optional)", { exact: true });
  await file.setInputFiles({ name: "large.pdf", mimeType: "application/pdf", buffer: Buffer.alloc(5 * 1024 * 1024 + 1) });
  await expect(form.getByRole("alert")).toContainText("5 MB or smaller");
  await form.getByRole("button", { name: "Raise service request", exact: true }).click();
  await expect(form.getByRole("button", { name: "Upload Attachments (Optional)" })).toBeFocused();
  expect(requests).toBe(0);
  await file.setInputFiles(pdf);
  await file.setInputFiles({ name: "unsafe.html", mimeType: "text/html", buffer: Buffer.from("<script>bad</script>") });
  await expect(form.getByText("fixture.pdf", { exact: true })).toBeVisible();
  await form.getByRole("button", { name: "Raise service request", exact: true }).click();
  expect(requests).toBe(0);
  await expect(form.getByRole("button", { name: "Choose another file" })).toBeFocused();
  await file.setInputFiles(pdf);
  await form.getByRole("button", { name: "Raise service request", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Ticket received" })).toBeVisible();
  expect(requests).toBe(1);
});

async function fillBooking(page: Page) {
  await page.getByLabel("Company Name", { exact: false }).first().fill("Fixture booking");
  await page.getByLabel("Venue").selectOption("salem/ramakrishna-road");
  await page.getByRole("combobox", { name: /^Room\*?$/ }).selectOption("balaji-discussion-4");
  await page.getByLabel("Booking Person Name").fill("Fixture person");
  await page.getByLabel("Booking Person Contact").fill("+91 98765 43210");
  await page.getByLabel("Booking Person Email").fill("fixture@example.invalid");
  await page.getByLabel("Purpose of meeting").fill("Fixture meeting");
  await page.getByLabel("No of Participants").fill("2");
  await page.getByLabel("Booking Date-Time").click();
  const picker = page.getByRole("dialog", { name: "Booking Date-Time", exact: true });
  await picker.getByRole("button", { name: "Soonest", exact: true }).click();
  await picker.getByRole("button", { name: "Done", exact: true }).click();
  await page.getByLabel("I agree to the terms & conditions").check();
}

test("booking bounds are inline and switching to a gate pass resets an unavailable venue", async ({ page }) => {
  const bodies: Record<string, unknown>[] = [];
  await page.route("**/api/bookings", route => { bodies.push(route.request().postDataJSON()); return route.fulfill({ json: { success: true } }); });
  const form = await openForm(page, "/bookings");
  await fillBooking(page);
  await page.getByLabel("No of Participants").fill("10000");
  await form.getByRole("button", { name: "Submit booking", exact: true }).click();
  await expect(page.getByLabel("No of Participants")).toBeFocused();
  await expect(form.getByText("Enter a whole number from 1 to 9,999")).toBeVisible();
  await page.getByLabel("No of Participants").fill("2");
  await page.getByText("Gate pass request", { exact: true }).click();
  await expect(page.getByLabel("Venue")).toHaveValue("");
  await expect(page.getByLabel("Company Name", { exact: false }).first()).toHaveValue("Fixture booking");
  await page.getByLabel("Venue").selectOption("salem/tidel-neo");
  await page.getByLabel("Company to Visit").fill("Fixture host");
  await form.getByRole("button", { name: "Request gate pass", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Gate pass requested" })).toBeVisible();
  expect(bodies).toHaveLength(1);
  expect(bodies[0]).toMatchObject({ requestType: "gate-pass", venue: "salem/tidel-neo", companyToVisit: "Fixture host", numParticipants: "2" });
  expect(bodies[0].bookingDateTime).toBe("2026-10-06T10:30");
});

test("company reversed dates focus the linked end-date error before an upload request", async ({ page }) => {
  let requests = 0;
  page.on("request", request => { if (request.method() === "POST") requests++; });
  const form = await openForm(page, "/registration/company");
  for (const [label, value] of [
    ["Company Name", "Fixture company"], ["Nature of Business", "Software"], ["Company Address", "Fixture address"],
    ["Contact Person's Name", "Fixture contact"], ["Contact Person's Number", "9876543210"], ["Email", "fixture@example.invalid"],
    ["Website", "example.invalid"], ["Company Email", "fixture@example.invalid"], ["Company Phone", "9876543210"],
    ["Current Team Size", "2"], ["No. of Seats Required", "2"],
  ]) await form.getByLabel(label, { exact: false }).filter({ visible: true }).first().fill(value);
  await page.getByLabel("Areas you're interested in").selectOption("Managed Office");
  await page.getByLabel(/^Company Logo\*?$/).setInputFiles({ name: "logo.png", mimeType: "image/png", buffer: Buffer.from([137,80,78,71,13,10,26,10]) });
  await page.getByLabel(/^Business Card Photo \/ Employee ID Card\*?$/).setInputFiles(pdf);
  await page.getByLabel("Start Date").click();
  await page.getByRole("dialog", { name: "Start Date", exact: true }).locator('[data-day="2026-10-06"] button').click();
  await page.getByLabel("End Date").click();
  await page.getByRole("dialog", { name: "End Date", exact: true }).locator('[data-day="2026-10-05"] button').click();
  await page.getByLabel("I agree to the terms & conditions").check();
  await form.getByRole("button", { name: "Register", exact: true }).click();
  await expect(page.getByLabel("End Date")).toBeFocused();
  await expect(form.getByText("End date must be on or after the start date.")).toBeVisible();
  expect(requests).toBe(0);
});
