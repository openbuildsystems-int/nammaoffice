import "./env";
import { createHash, randomUUID } from "node:crypto";
import { cities, locations } from "../../lib/data/locations";
import { entryDataSchema, validatePublication } from "../../lib/studio/validation";
import { pool, transaction } from "../../lib/studio/db";

// Explicitly import one new centre into an existing CMS. Never rewrite an editor's content.
const [citySlug, locationSlug] = process.argv.slice(2);
const location = locations.find(l => l.city === citySlug && l.slug === locationSlug);
const city = cities.find(c => c.slug === citySlug);
if (!location || !city) throw new Error("Usage: import-repository-location.ts <city> <location> [--apply]");
const data = entryDataSchema.parse({
  title: location.name, slug: location.slug, excerpt: location.description,
  seoTitle: location.seoTitle, seoDescription: location.seoDescription, order: locations.indexOf(location),
  location: {
    cityName: city.name, citySlug: city.slug, address: location.address, mapQuery: location.mapQuery,
    phone: location.phone, email: location.email, operatingHours: location.operatingHours,
    latitude: location.coordinates?.lat, longitude: location.coordinates?.lng,
    amenities: location.amenities, workspaceTypes: location.workspaceTypes,
    existingImages: location.images, nearbyLandmarks: location.nearbyLandmarks, nearbyFacilities: location.nearbyFacilities,
  },
});
validatePublication("location", data);
if (!process.argv.includes("--apply")) {
  console.log(`Validated ${city.name} / ${location.name}, ${location.images.length} photos. Use --apply to publish this new location.`);
  await pool.end();
  process.exit(0);
}
try {
  await transaction(async db => {
    await db.query("SELECT pg_advisory_xact_lock(934876)");
    const hash = createHash("sha256").update(`location:${citySlug}/${locationSlug}`).digest("hex");
    const id = `${hash.slice(0,8)}-${hash.slice(8,12)}-4${hash.slice(13,16)}-a${hash.slice(17,20)}-${hash.slice(20,32)}`;
    const existing = await db.query("SELECT 1 FROM studio_entries WHERE id=$1 UNION ALL SELECT 1 FROM studio_slugs WHERE kind='location' AND slug=$2", [id,`${citySlug}/${locationSlug}`]);
    if (existing.rowCount) { console.log("Location already exists; preserved without changes."); return; }
    const { rows: [owner] } = await db.query("SELECT id FROM \"user\" WHERE role='super_admin' AND disabled=false ORDER BY \"createdAt\" LIMIT 1");
    if (!owner) throw new Error("An active super admin is required.");
    const revision = randomUUID();
    await db.query("INSERT INTO studio_entries(id,kind,owner_id,draft,workflow) VALUES($1,'location',$2,$3,'published')", [id,owner.id,JSON.stringify(data)]);
    await db.query("INSERT INTO studio_revisions(id,entry_id,data,actor_id,reason) VALUES($1,$2,$3,$4,'Published from repository')", [revision,id,JSON.stringify(data),owner.id]);
    await db.query("UPDATE studio_entries SET published_revision=$2,first_published_at=now(),last_published_at=now() WHERE id=$1", [id,revision]);
    await db.query("INSERT INTO studio_slugs(kind,slug,entry_id) VALUES('location',$1,$2)", [`${citySlug}/${locationSlug}`,id]);
    console.log(`Published /locations/${citySlug}/${locationSlug}. Existing content was preserved.`);
  });
} finally { await pool.end(); }
