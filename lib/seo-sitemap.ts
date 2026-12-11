import type { MetadataRoute } from "next";
import type { PublicEntry } from "./studio/public";
import type { City, Location } from "./types";
import { SITE_ORIGIN, OPERATIONAL_PATHS } from "./seo";
import { contentPaths, type ArticleKind } from "./content-seo";

/** Inputs are committed public revisions, never private drafts or archived entries. */
export function publicSitemap(cities: City[], locations: Location[], articles: PublicEntry[], locationEntries: PublicEntry[], jobs: {slug:string;published_at:string}[] = []): MetadataRoute.Sitemap {
  const paths = ["/", "/opportunities", "/sherise", "/ishoot", "/locations", "/forms", "/franchise", "/registration/company", "/bookings", "/privacy-policy", "/terms-conditions", "/refund-policy"];
  for (const kind of ["blog", "news", "case-study"] as const) if (articles.some(entry => entry.kind === kind)) paths.push(`/${contentPaths[kind]}`);
  const datedLocations = new Map(locationEntries.map(entry => [`${entry.data.location.citySlug}/${entry.data.slug}`, entry.published_at]));
  const url = (value: string) => new URL(value, SITE_ORIGIN).href;
  return [
    ...paths.filter(path => !OPERATIONAL_PATHS.has(path)).map(path => ({ url: url(path) })),
    ...cities.map(city => ({ url: url(`/locations/${city.slug}`) })),
    ...locations.map(location => {
      const published = datedLocations.get(`${location.city}/${location.slug}`);
      return { url: url(`/locations/${location.city}/${location.slug}`), ...(published ? { lastModified: new Date(published) } : {}), ...(location.images.length ? { images: location.images.map(url) } : {}) };
    }),
    ...jobs.map(job=>({url:url(`/opportunities/jobs/${job.slug}`),lastModified:new Date(job.published_at)})),
    ...articles.map(entry => ({ url: url(`/${contentPaths[entry.kind as ArticleKind]}/${entry.data.slug}`), lastModified: new Date(entry.published_at), ...(entry.data.coverMediaId ? { images: [url(`/media/${entry.data.coverMediaId}/display`)] } : {}) })),
  ];
}
