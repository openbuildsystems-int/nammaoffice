import test from "node:test";
import assert from "node:assert/strict";
import { isProductionSite, siteRobots, pageMetadata, OPERATIONAL_PATHS } from "../lib/seo";
import { openingHoursSpecification, localBusinessSchema, locationListSchema, organizationSchema } from "../lib/schemas";
import { publicSitemap } from "../lib/seo-sitemap";
import { entryDataSchema } from "../lib/studio/validation";
import { buildDirectory } from "../lib/studio/location-directory";
import { contentIndexMetadata } from "../lib/content-seo";

test("indexing is enabled only for the configured HTTPS production domain, never staging or an ambiguous build", () => {
  for (const origin of ["", "http://nammaoffice.com", "https://staging.nammaoffice.com", "http://127.0.0.1:3012", "https://nammaoffice.com.example.test", "https://nammaoffice.com@evil.example", "https://nammaoffice.com:8443"]) {
    assert.equal(isProductionSite(origin), false, origin);
    assert.deepEqual(siteRobots(origin), { index: false, follow: false });
  }
  for (const origin of ["https://nammaoffice.com", "https://www.nammaoffice.com/"]) {
    assert.equal(isProductionSite(origin), true);
    assert.equal((siteRobots(origin) as { index: boolean }).index, true);
  }
});

test("page social metadata keeps canonical, site identity, card image and accessible image text together", () => {
  const metadata = pageMetadata({ title: "Centre | NammaOffice", description: "A public workspace.", path: "/locations/test/centre", absoluteTitle: true });
  assert.deepEqual(metadata.title, { absolute: "Centre | NammaOffice" });
  assert.equal(metadata.alternates?.canonical, "/locations/test/centre");
  const graph = metadata.openGraph as { type: string; siteName: string; locale: string; url: string; images: { url: string; alt: string }[] };
  assert.equal(graph.type, "website"); assert.equal(graph.siteName, "NammaOffice"); assert.equal(graph.locale, "en_IN"); assert.equal(graph.url, metadata.alternates?.canonical);
  assert.equal(graph.images[0].url, "/og-default.jpg"); assert(graph.images[0].alt);
  assert.deepEqual(metadata.twitter?.images, graph.images);
});

test("every resource index and paginated index retains descriptive social artwork", () => {
  for (const kind of ["blog", "news", "case-study"] as const) for (const page of [1, 2]) {
    const metadata = contentIndexMetadata(kind, page);
    const graph = metadata.openGraph as { url: string; images: { url: string; alt: string }[] };
    assert.equal(graph.url, metadata.alternates?.canonical);
    assert.equal(graph.images[0].alt, "NammaOffice coworking spaces");
    assert.deepEqual(metadata.twitter?.images, graph.images);
  }
});

test("local business hours faithfully convert explicit published schedules and omit ambiguous hours", () => {
  assert.deepEqual(openingHoursSpecification("Mon–Sat: 8:00 AM – 9:00 PM"), [{ "@type": "OpeningHoursSpecification", dayOfWeek: ["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"], opens: "08:00", closes: "21:00" }]);
  assert.deepEqual(openingHoursSpecification("Sun: 12 AM - 12 PM")?.[0], { "@type": "OpeningHoursSpecification", dayOfWeek: ["Sunday"], opens: "00:00", closes: "12:00" });
  for (const hours of ["24 × 6", "By appointment", "Mon–Sat: 8 AM – 9 PM, except holidays", "Mon–Sat: 13 AM - 9 PM", "Mon–Sat: 8:99 AM - 9 PM"]) assert.equal(openingHoursSpecification(hours), undefined, hours);
});

const centre = {
  id: "centre", kind: "location" as const, data: entryDataSchema.parse({ title: "Public centre", slug: "public-centre", excerpt: "Published workspace facts.", location: { cityName: "Tiruchirappalli", citySlug: "trichy", address: "Public Street, Tiruchirappalli 620001", operatingHours: "Mon–Sat: 8:00 AM – 9:00 PM", existingImages: ["/images/public-centre.jpg"] } }),
  updated_at: "2026-10-04T12:00:00Z", published_at: "2026-10-03T12:00:00Z",
};

test("location schema uses the published city name, address pin code, images and map without invented ratings", () => {
  const { locations } = buildDirectory([centre]);
  const schema = localBusinessSchema(locations[0]);
  assert.equal(schema.address.addressLocality, "Tiruchirappalli"); assert.equal(schema.address.postalCode, "620001");
  assert.equal(schema.geo, undefined); assert(!("aggregateRating" in schema)); assert(!("priceRange" in schema));
  assert.equal(schema.image?.[0], "https://nammaoffice.com/images/public-centre.jpg");
  assert.equal(new URL(schema.hasMap).searchParams.get("query"), centre.data.location.address);
  assert.equal(schema.openingHoursSpecification?.[0].opens, "08:00");
  const directory = locationListSchema(locations, "/locations/trichy");
  assert.equal(directory.mainEntity.numberOfItems, 1); assert.equal(directory.mainEntity.itemListElement[0].url, schema.url);
  assert(!organizationSchema([]).description.includes("across ."));
});

test("sitemap uses current public URLs, published dates and images and excludes empty sections and operational forms", () => {
  const directory = buildDirectory([centre]);
  const article = { ...centre, id: "story", kind: "blog" as const, data: entryDataSchema.parse({ title: "Published story", slug: "current-story", coverMediaId: "cd12ea18-6894-42a2-8454-728982b707e1" }) };
  const entries = publicSitemap(directory.cities, directory.locations, [article], [centre]);
  assert.equal(new Set(entries.map(entry => entry.url)).size, entries.length);
  assert(entries.every(entry => new URL(entry.url).origin === "https://nammaoffice.com"));
  for (const entry of entries) assert(!OPERATIONAL_PATHS.has(new URL(entry.url).pathname));
  assert(entries.some(entry => entry.url.endsWith("/blogs"))); assert(!entries.some(entry => /\/(news|case-studies)$/.test(entry.url)));
  const location = entries.find(entry => entry.url.endsWith("/trichy/public-centre"))!;
  assert.equal((location.lastModified as Date).toISOString(), "2026-10-03T12:00:00.000Z");
  assert.deepEqual(location.images, ["https://nammaoffice.com/images/public-centre.jpg"]);
  assert.equal(entries.find(entry => entry.url.endsWith("/blogs/current-story"))?.images?.[0], "https://nammaoffice.com/media/cd12ea18-6894-42a2-8454-728982b707e1/display");
  assert(!publicSitemap([], [], [], []).some(entry => /\/(blogs|news|case-studies|locations\/)/.test(entry.url)));
});
