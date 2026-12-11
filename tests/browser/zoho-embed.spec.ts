import { test, expect, type Locator, type Page } from "@playwright/test";

const hostedOrigin = "https://forms.zohopublic.in";
const fixture = `<!doctype html><html><head><meta name="viewport" content="width=device-width, initial-scale=1"><style>html{font:16px sans-serif}body{margin:16px}h1{font-size:24px}input{box-sizing:border-box;width:100%;height:44px}label{display:block;margin-top:20px}</style></head><body><h1>Hosted form fixture</h1><form><label>Your name<input name="name" required></label><label>Email address<input type="email" name="email" required></label></form></body></html>`;

test.beforeEach(async ({ page, baseURL }) => {
  if (!baseURL || !["localhost", "127.0.0.1"].includes(new URL(baseURL).hostname)) throw new Error("Local browser verification only");
  await page.route(/googletagmanager|google-analytics|connect\.facebook/, route => route.abort());
  await page.route(`${hostedOrigin}/**`, route => route.fulfill({ status: 200, contentType: "text/html", body: fixture }));
  await page.route("**/__foreign-form-fixture", route => route.fulfill({ status: 200, contentType: "text/html", body: fixture }));
});

async function openEmbed(page: Page) {
  await page.goto("/ipod-usage-booking");
  const iframe = page.getByTitle("iPOD Booking", { exact: true });
  await iframe.scrollIntoViewIfNeeded();
  await expect(iframe.contentFrame().getByRole("heading", { name: "Hosted form fixture" })).toBeVisible();
  const url = new URL((await iframe.getAttribute("src"))!);
  const id = url.pathname.split("/formperma/")[1];
  return { iframe, id, url: url.href };
}

async function send(iframe: Locator, message: unknown, parentOrigin: string) {
  await iframe.contentFrame().locator("body").evaluate(async (_, input) => {
    window.parent.postMessage(input.message, input.parentOrigin);
    await new Promise(resolve => setTimeout(resolve, 50));
  }, { message, parentOrigin });
}

test("hosted form resizes only for its own window, origin and exact form id", async ({ page, baseURL }) => {
  const { iframe, id, url } = await openEmbed(page);
  const parentOrigin = new URL(baseURL!).origin;
  // The legitimate message is also our hydration/effect-readiness probe.
  await expect(async () => {
    await send(iframe, `${id}|900`, parentOrigin);
    await expect(iframe).toHaveCSS("height", "915px");
  }).toPass({ timeout: 10000 });

  await page.evaluate(message => window.postMessage(message, window.location.origin), `${id}|1800`);
  await send(iframe, `${id.slice(0, 10)}|1800`, parentOrigin);
  await expect(iframe).toHaveCSS("height", "915px");

  // A second iframe on the correct origin still has no authority to resize it.
  await page.evaluate(origin => {
    const other = document.createElement("iframe"); other.id = "other-form";
    other.src = `${origin}/_resize-fixture`; other.style.display = "none";
    document.body.appendChild(other);
  }, hostedOrigin);
  const other = page.locator("#other-form");
  await expect(other.contentFrame().locator("body")).toBeAttached();
  await send(other, `${id}|1800`, parentOrigin);
  await expect(iframe).toHaveCSS("height", "915px");
  await other.evaluate(element => element.remove());

  // Conversely, the same iframe window on a different origin is rejected.
  await iframe.evaluate((element, src) => { (element as HTMLIFrameElement).src = src; }, `${parentOrigin}/__foreign-form-fixture`);
  await expect.poll(() => iframe.contentFrame().locator("body").evaluate(() => location.origin)).toBe(parentOrigin);
  await send(iframe, `${id}|1800`, parentOrigin);
  await expect(iframe).toHaveCSS("height", "915px");
  await iframe.evaluate((element, src) => { (element as HTMLIFrameElement).src = src; }, url);
  await expect.poll(() => iframe.contentFrame().locator("body").evaluate(() => location.origin)).toBe(hostedOrigin);

  for (const message of [`|6000|`, `wrong-form|1200`, `${id}|1200pixels`, `${id}|-10`, `${id}|0`, `${id}|NaN`, `${id}|Infinity`, `${id}|20001`, `${id}|1e6`, { height: 1200 }]) {
    await send(iframe, message, parentOrigin);
    await expect(iframe).toHaveCSS("height", "915px");
  }
  // Real Zoho messages use fractional CSS pixels; accepting them is essential.
  await send(iframe, `${id}|2460.640625`, parentOrigin);
  await expect(iframe).toHaveCSS("height", "2476px");
  await send(iframe, `${id}|90`, parentOrigin);
  await expect(iframe).toHaveCSS("height", "215px");
});

test("embedded forms use the card width on mobile without changing native form spacing", async ({ page, baseURL }, info) => {
  const writes: string[] = [];
  page.on("request", request => { if (!["GET", "HEAD"].includes(request.method())) writes.push(request.url()); });
  for (const width of [320, 390, 768]) {
    await page.setViewportSize({ width, height: 844 });
    const { iframe, id } = await openEmbed(page);
    await expect(async () => {
      await send(iframe, `${id}|440`, new URL(baseURL!).origin);
      await expect(iframe).toHaveCSS("height", "455px");
    }).toPass({ timeout: 10000 });
    const bounds = await iframe.evaluate(element => {
      const rect = element.getBoundingClientRect(), card = element.parentElement!;
      return { width: rect.width, padding: getComputedStyle(card).paddingLeft, scrollWidth: document.documentElement.scrollWidth, viewport: innerWidth };
    });
    expect(bounds.padding).toBe("0px");
    expect(bounds.width).toBeGreaterThanOrEqual(width - (width >= 768 ? 66 : 42) - 1);
    expect(bounds.scrollWidth).toBeLessThanOrEqual(bounds.viewport + 1);
    await page.screenshot({ path: info.outputPath(`hosted-form-${width}.png`), animations: "disabled" });
  }
  await page.goto("/bookings");
  const nativeForm = page.locator("main form");
  if (await nativeForm.count()) {
    await page.setViewportSize({ width: 390, height: 844 });
    await expect(nativeForm.locator("..")).toHaveCSS("padding-left", "24px");
  }
  expect(writes).toEqual([]);
});
