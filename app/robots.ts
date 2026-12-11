import { MetadataRoute } from "next";
import { connection } from "next/server";
import { isProductionSite, SITE_ORIGIN } from "@/lib/seo";

export default async function robots(): Promise<MetadataRoute.Robots> {
  await connection();
  return {
    // Crawlers must be able to fetch public staging pages to see noindex.
    rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/admin", "/portal"] },
    ...(isProductionSite() ? { sitemap: `${SITE_ORIGIN}/sitemap.xml` } : {}),
  };
}
