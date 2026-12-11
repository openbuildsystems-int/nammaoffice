import type { Locator, Page } from "@playwright/test";

export type DecodedImage = {
  alt: string;
  source: string;
  complete: boolean;
  width: number;
  height: number;
  error: string;
};

/** Visibility and an HTTP 200 alone do not prove the browser received an image. */
export async function inspectDecodedImages(images: Locator, timeoutMs = 15000): Promise<DecodedImage[]> {
  return images.evaluateAll(async (elements, timeout) => {
    const images = elements as HTMLImageElement[];
    for (const image of images) image.loading = "eager";
    return Promise.all(images.map(async image => {
      let timer: ReturnType<typeof setTimeout> | undefined;
      let error = "";
      try {
        await Promise.race([
          image.decode(),
          new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error("Image decode timed out")), timeout); }),
        ]);
      } catch (cause) { error = cause instanceof Error ? cause.message : String(cause); }
      finally { if (timer) clearTimeout(timer); }
      return { alt: image.alt, source: image.currentSrc || image.src, complete: image.complete, width: image.naturalWidth, height: image.naturalHeight, error };
    }));
  }, timeoutMs);
}

export function brokenImages(images: DecodedImage[]) {
  return images.filter(image => image.error || !image.complete || image.width <= 0 || image.height <= 0);
}

export function observeImageFailures(page: Page) {
  const failures: { url: string; status?: number; error?: string }[] = [];
  page.on("response", response => {
    if (response.request().resourceType() === "image" && response.status() >= 400) failures.push({ url: response.url(), status: response.status() });
  });
  page.on("requestfailed", request => {
    if (request.resourceType() === "image") failures.push({ url: request.url(), error: request.failure()?.errorText || "Image request failed" });
  });
  return failures;
}
