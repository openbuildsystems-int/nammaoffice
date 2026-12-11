/** Read-only, anonymous post-deploy check. Never reads credentials or changes content. */
import { chromium } from "@playwright/test";
import { promises as fs, existsSync } from "node:fs";
import path from "node:path";
import { brokenImages, inspectDecodedImages, observeImageFailures } from "./browser-image-checks";

const option = (name: string) => { const index = process.argv.indexOf(name); return index < 0 ? undefined : process.argv[index + 1]; };
const baseURL = option("--base-url");
if (!baseURL) throw new Error("Usage: node --import tsx scripts/studio/check-homepage-images.ts --base-url https://staging.example.com [--expect-poster-media UUID] [--output .local/homepage-images]");
const origin = new URL(baseURL);
if (!["http:", "https:"].includes(origin.protocol) || origin.username || origin.password) throw new Error("Use an HTTP(S) origin without credentials.");
const expectedMedia = option("--expect-poster-media");
if (expectedMedia && !/^[\da-f-]{36}$/i.test(expectedMedia)) throw new Error("Expected poster media must be a UUID.");
const output = path.resolve(option("--output") || ".local/homepage-images");
await fs.mkdir(output, { recursive: true });
const chrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const browser = await chromium.launch({ ...(existsSync(chrome) ? { executablePath: chrome } : {}) });
const runs = [];
try {
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ baseURL: origin.origin, viewport: { width, height: 900 } });
    const page = await context.newPage();
    const failures = observeImageFailures(page);
    try {
      for (const navigation of ["fresh", "reload"] as const) {
        const response = navigation === "fresh" ? await page.goto("/", { waitUntil: "domcontentloaded" }) : await page.reload({ waitUntil: "domcontentloaded" });
        await page.locator("#hero").waitFor({ state: "attached" });
        const images = await inspectDecodedImages(page.locator("img"));
        const poster = page.locator('[aria-label="Featured event"] img');
        const posterSource = await poster.count() ? await poster.first().getAttribute("src") : null;
        const currentFailures = failures.splice(0);
        const broken = brokenImages(images);
        const posterMatches = expectedMedia ? posterSource === `/media/${expectedMedia}/display` : true;
        const passed = response?.status() === 200 && images.length > 0 && broken.length === 0 && currentFailures.length === 0 && posterMatches;
        const result = { width, navigation, passed, documentStatus: response?.status(), images: images.length, broken, requestFailures: currentFailures, posterSource, posterMatches };
        runs.push(result);
        await page.screenshot({ path: path.join(output, `homepage-${width}-${navigation}.png`), fullPage: true, animations: "disabled" });
        console.log(JSON.stringify(result));
      }
    } finally { await context.close(); }
  }
} finally { await browser.close(); }
const result = { passed: runs.every(run => run.passed), baseURL: origin.origin, expectedMedia: expectedMedia || null, at: new Date().toISOString(), runs };
await fs.writeFile(path.join(output, "result.json"), JSON.stringify(result, null, 2) + "\n");
if (!result.passed) process.exitCode = 1;
