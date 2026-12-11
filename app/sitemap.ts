import type { MetadataRoute } from "next";
import { connection } from "next/server";
import { publicEntries } from "@/lib/studio/public";
import { getLocationDirectory } from "@/lib/studio/locations";
import { publicSitemap } from "@/lib/seo-sitemap";
import { query } from "@/lib/studio/db";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  await connection();
  const [directory, locations, ...content] = await Promise.all([
    getLocationDirectory(), publicEntries("location", 10000), publicEntries("blog", 10000), publicEntries("news", 10000), publicEntries("case-study", 10000),
  ]);
  const jobs=await query<{slug:string;published_at:string}>("SELECT j.slug,j.published_at FROM portal_jobs j JOIN portal_companies c ON c.id=j.company_id WHERE j.status='published' AND c.status='approved' AND NOT c.is_demo AND (j.closes_at IS NULL OR j.closes_at>now()) ORDER BY j.published_at DESC LIMIT 10000");
  return publicSitemap(directory.cities, directory.locations, content.flat(), locations, jobs);
}
