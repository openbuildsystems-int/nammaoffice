import test from "node:test";
import assert from "node:assert/strict";
import { entryDataSchema, validatePublication } from "../lib/studio/validation";
import { buildDirectory, locationFromData } from "../lib/studio/location-directory";
import { articleSchema, metadataForArticle, contentIndexMetadata, parseContentPage, publicationDate } from "../lib/content-seo";
import { localBusinessSchema } from "../lib/schemas";
const location = () => entryDataSchema.parse({ title: "Test centre", slug: "test-centre", excerpt: "A comfortable workspace.", location: { cityName: "Coimbatore", citySlug: "coimbatore", address: "123 Test Road", phone: "+91 9092109213", email: "info@nammaoffice.com", operatingHours: "Mon–Sat: 8 AM – 9 PM", existingImages: ["/images/wix/example~mv2.jpg"] } });
test("location publication requires usable details and a photograph", () => {
  validatePublication("location", location());
  for (const field of ["cityName", "citySlug", "address", "phone", "email", "operatingHours"] as const) assert.throws(() => validatePublication("location", { ...location(), location: { ...location().location, [field]: "" } }));
  assert.throws(() => validatePublication("location", { ...location(), location: { ...location().location, existingImages: [] } }));
  assert.throws(() => entryDataSchema.parse({ location: { existingImages: ["/images/../media/private/display"] } }));
  assert.throws(() => entryDataSchema.parse({ location: { existingImages: ["https://attacker.invalid/a.jpg"] } }));
  assert.throws(() => entryDataSchema.parse({ location: { latitude: 91 } }));
  assert.throws(() => validatePublication("location", { ...location(), location: { ...location().location, latitude: 11 } }));
});
test("location directory derives new cities and counts without hardcoded city lists", () => {
  const d = location();
  const directory = buildDirectory([{ data: d }, { data: { ...d, title: "Second", slug: "second" } }]);
  assert.equal(directory.cities.length, 1);assert.equal(directory.cities[0].centreCount, 2);
  assert.equal(directory.locations[0].address, d.location.address);
  assert.match(directory.cities[0].seoDescription, /Coimbatore/);
  assert.deepEqual(buildDirectory([]), { cities: [], locations: [] });
});
test("local business markup contains public address and real image URLs without invented coordinates or ratings", () => {
  const schema = localBusinessSchema(locationFromData(location()));
  assert.equal(schema["@type"], "LocalBusiness");assert.equal(schema.address.streetAddress, "123 Test Road");
  assert.equal(schema.geo, undefined);assert.equal(schema.openingHours, undefined);
  assert.equal(schema.image?.[0], "https://nammaoffice.com/images/wix/example~mv2.jpg");
  assert(!("aggregateRating" in schema));
});
test("article SEO uses published revision times and optional bylines and images", () => {
  const entry = { id: "a", kind: "blog" as const, data: entryDataSchema.parse({ title: "Visible headline", slug: "story", excerpt: "Visible summary", authorName: "Jane", date: "2026-09-12" }), updated_at: "2026-09-15T10:00:00Z", published_at: "2026-09-13T10:00:00Z", first_published_at: "2026-09-12T09:00:00Z" };
  const schema = articleSchema(entry);assert.equal(schema.headline, "Visible headline");assert.equal(schema.author.name, "Jane");assert.equal(schema.dateModified, "2026-09-13T10:00:00.000Z");assert.equal(schema.datePublished, "2026-09-12T00:00:00+05:30");assert.equal(schema.image, undefined);
  const metadata = metadataForArticle(entry);assert.equal(metadata.alternates?.canonical, "/blogs/story");assert(metadata.openGraph?.images);
  assert.equal(publicationDate({ ...entry, data: { ...entry.data, date: "" } }), "2026-09-12T09:00:00.000Z");
});
test("paginated resource sections have distinct canonical URLs", () => {
  assert.equal(contentIndexMetadata("blog", 1).alternates?.canonical, "/blogs");assert.equal(contentIndexMetadata("blog", 2).alternates?.canonical, "/blogs?page=2");
  for (const v of [undefined, "-1", "NaN", "Infinity", "2.5", ["2", "3"]]) assert.equal(parseContentPage(v), 1);
  assert.equal(parseContentPage("3"), 3);assert.equal(parseContentPage("99999"), 10000);
});

test("published custom amenities and overrides appear consistently on the public page and in SEO", () => {
  const data = entryDataSchema.parse({ ...location(), location: { ...location().location, amenities:["high-speed-wifi"], customAmenities:[{name:"EV charging",description:"Two points"}], amenityOverrides:[{id:"high-speed-wifi",name:"Dedicated internet",description:"Custom wording"}] } });
  validatePublication("location", data);
  const publicLocation = locationFromData(data);
  assert.deepEqual(publicLocation.customAmenities, data.location.customAmenities);
  assert.deepEqual(publicLocation.amenityOverrides, data.location.amenityOverrides);
  const features = localBusinessSchema(publicLocation).amenityFeature;
  assert.deepEqual(features.map(a => a.name), ["Dedicated internet", "EV charging"]);
});
test("custom amenities reject blank names, duplicates, built-in duplicates and excessive content", () => {
  const data = location();
  for (const customAmenities of [[{name:" "}], [{name:"EV charging"},{name:"ev   charging"}], [{name:"High-Speed Wi-Fi"}], [{name:"a".repeat(81)}], [{name:"Valid",description:"x".repeat(251)}]]) {
    assert.throws(() => entryDataSchema.parse({ ...data, location: { ...data.location, customAmenities } }));
  }
});

test("amenity overrides reject unknown IDs, duplicate IDs and effective name collisions", () => {
  const base = { ...location().location, amenities: ["high-speed-wifi", "parking"] };
  for (const amenityOverrides of [[{id:"unknown",name:"Internet"}], [{id:"parking",name:"Parking"},{id:"parking",name:"Parking two"}], [{id:"parking",name:"High-Speed Wi-Fi"}]]) {
    assert.throws(() => entryDataSchema.parse({ ...location(), location: { ...base, amenityOverrides } }));
  }
  assert.throws(() => entryDataSchema.parse({ ...location(), location: { ...base, amenityOverrides: [{id:"parking",name:"EV charging"}], customAmenities:[{name:"EV charging"}] } }));
});

test("resource navigation handles every combination without changing other menu items", async () => {
  const { navigation, navigationForResources } = await import("../lib/data/navigation");
  for (let mask = 0; mask < 8; mask++) {
    const available = { blog: !!(mask & 1), "case-study": !!(mask & 2), news: !!(mask & 4) };
    const items = navigationForResources(available);
    assert.deepEqual(items.filter(item => item.label !== "Resources"), navigation.filter(item => item.label !== "Resources"));
    const resource = items.find(item => item.label === "Resources");
    const hrefs = [available.blog && "/blogs", available["case-study"] && "/case-studies", available.news && "/news"].filter(Boolean);
    assert.deepEqual(resource?.children?.map(item => item.href) || [], hrefs);
    assert.equal(resource?.href, hrefs[0]);
  }
  assert.equal(navigation.find(item => item.label === "Resources")?.children?.length, 3);
});
