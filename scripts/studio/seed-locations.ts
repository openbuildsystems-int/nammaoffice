import { createHash, randomUUID } from "node:crypto";
import { transaction } from "../../lib/studio/db";
import { locations, cities } from "../../lib/data/locations";
import { entryDataSchema } from "../../lib/studio/validation";

/** Import once, transactionally. Rerunning setup never resurrects or overwrites staff edits. */
export async function seedLocations(ownerId: string) {
  return transaction(async db => {
    await db.query("SELECT pg_advisory_xact_lock(934876)");
    const { rowCount } = await db.query("SELECT 1 FROM studio_meta WHERE key='repository-locations'");
    if (rowCount) return;
    for (const [order, l] of locations.entries()) {
      const h = createHash("sha256").update(`location:${l.city}/${l.slug}`).digest("hex");
      const id = `${h.slice(0,8)}-${h.slice(8,12)}-4${h.slice(13,16)}-a${h.slice(17,20)}-${h.slice(20,32)}`;
      const data = entryDataSchema.parse({ title: l.name, slug: l.slug, excerpt: l.description, seoTitle: l.seoTitle, seoDescription: l.seoDescription.slice(0,170), order, location: {
        cityName: cities.find(c => c.slug === l.city)!.name, citySlug: l.city, address: l.address, mapQuery: l.mapQuery,
        phone: l.phone, email: l.email, operatingHours: l.operatingHours, latitude: l.coordinates?.lat, longitude: l.coordinates?.lng,
        amenities: l.amenities, workspaceTypes: l.workspaceTypes, existingImages: l.images, nearbyLandmarks: l.nearbyLandmarks, nearbyFacilities: l.nearbyFacilities,
      }});
      const rev = randomUUID();
      await db.query("INSERT INTO studio_entries(id,kind,owner_id,draft,workflow) VALUES($1,'location',$2,$3,'published')", [id,ownerId,JSON.stringify(data)]);
      await db.query("INSERT INTO studio_revisions(id,entry_id,data,actor_id,reason) VALUES($1,$2,$3,$4,'Published')", [rev,id,JSON.stringify(data),ownerId]);
      await db.query("UPDATE studio_entries SET published_revision=$2,first_published_at=now(),last_published_at=now() WHERE id=$1", [id,rev]);
      await db.query("INSERT INTO studio_slugs(kind,slug,entry_id) VALUES('location',$1,$2)", [`${l.city}/${l.slug}`,id]);
    }
    await db.query("INSERT INTO studio_meta(key,value) VALUES('repository-locations',$1)", [JSON.stringify({ count: locations.length })]);
  });
}
