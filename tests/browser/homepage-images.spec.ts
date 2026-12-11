import { test, expect } from "./dialog-fixture";
import { brokenImages, inspectDecodedImages, observeImageFailures } from "../../scripts/studio/browser-image-checks";

for (const width of [1440, 390]) {
  test(`anonymous homepage images decode on first visit and reload at ${width}px`, async ({ page }, info) => {
    await page.setViewportSize({ width, height: 900 });
    const failures = observeImageFailures(page);
    for (const navigation of ["fresh", "reload"] as const) {
      const response = navigation === "fresh" ? await page.goto("/", { waitUntil: "domcontentloaded" }) : await page.reload({ waitUntil: "domcontentloaded" });
      expect(response?.status()).toBe(200);
      await expect(page.locator("#hero h1")).toBeVisible();
      const images = await inspectDecodedImages(page.locator("img"));
      expect(images.length).toBeGreaterThan(0);
      expect(brokenImages(images), `${navigation}: every rendered image must decode`).toEqual([]);
      expect(failures.splice(0), `${navigation}: image requests must succeed`).toEqual([]);
      await page.screenshot({ path: info.outputPath(`homepage-${width}-${navigation}.png`), animations: "disabled", fullPage: true });
    }
  });
}
