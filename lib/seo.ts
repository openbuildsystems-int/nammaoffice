import type { Metadata } from "next";

export const SITE_ORIGIN = "https://nammaoffice.com";
export const DEFAULT_SOCIAL_IMAGE = { url: "/og-default.jpg", width: 1200, height: 630, alt: "NammaOffice coworking spaces" };

/** The same image can run on staging and production; evaluate the runtime origin. */
export function isProductionSite(origin = process.env.BETTER_AUTH_URL): boolean {
  try {
    const url = new URL(origin || "");
    return url.protocol === "https:" && ["nammaoffice.com", "www.nammaoffice.com"].includes(url.hostname) && !url.port;
  } catch { return false; }
}

export function siteRobots(origin = process.env.BETTER_AUTH_URL): Metadata["robots"] {
  return isProductionSite(origin)
    ? { index: true, follow: true, googleBot: { index: true, follow: true, "max-image-preview": "large", "max-snippet": -1, "max-video-preview": -1 } }
    : { index: false, follow: false };
}

export function pageMetadata({ title, description, path, image, absoluteTitle = false, robots }: {
  title: string; description: string; path: string; image?: { url: string; alt: string }; absoluteTitle?: boolean; robots?: Metadata["robots"];
}): Metadata {
  const images = [image || DEFAULT_SOCIAL_IMAGE];
  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    ...(robots ? { robots } : {}),
    alternates: { canonical: path },
    openGraph: { type: "website", siteName: "NammaOffice", locale: "en_IN", title, description, url: path, images },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

/** Operational forms are usable by visitors but are not search landing pages. */
export const OPERATIONAL_PATHS = new Set(["/registration/user", "/registration/vendor", "/service-request", "/gate-pass", "/gate-pass/tidel-neo-salem", "/gate-pass/tidel-neo-tirupur", "/ipod-usage-booking"]);
