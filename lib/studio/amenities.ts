import type { PoolClient } from "pg";
import { amenities as websiteAmenities } from "../data/amenities";
import { normalizeAmenityName } from "./custom-amenities";
import { StudioError, type Actor } from "./access";
import { hasModule } from "./permissions";

type DB = Pick<PoolClient, "query">;
export function requireAmenityAccess(actor: Actor) {
  if (!hasModule(actor, "locations") && !hasModule(actor, "proposals")) throw new StudioError("Location or proposal access is required.", 403);
}
function unique(labels: string[]) {
  const result = new Map<string, string>();
  for (const value of labels) {
    const label = value.normalize("NFKC").trim().replace(/\s+/g, " ");
    if (label) result.set(normalizeAmenityName(label), result.get(normalizeAmenityName(label)) ?? label);
  }
  return [...result.values()];
}
/** Include previously saved site additions without rewriting sites or documents. */
export async function readAmenities(db: DB): Promise<string[]> {
  const { rows } = await db.query<{ label: string }>(`
    SELECT jsonb_array_elements_text(amenities) AS label FROM studio_proposal_settings WHERE id=true
    UNION ALL SELECT jsonb_array_elements_text(config->'amenities') FROM studio_proposal_locations
    UNION ALL SELECT item->>'name' FROM studio_entries e,
      jsonb_array_elements(COALESCE(e.draft->'location'->'customAmenities','[]'::jsonb)) item
      WHERE e.kind='location' AND e.deleted_at IS NULL
    UNION ALL SELECT item->>'name' FROM studio_entries e,
      jsonb_array_elements(COALESCE(e.draft->'location'->'amenityOverrides','[]'::jsonb)) item
      WHERE e.kind='location' AND e.deleted_at IS NULL
  `);
  return unique([...websiteAmenities.map(a => a.name), ...rows.map(r => r.label)]);
}
/** Caller owns its transaction and has checked current module permissions. */
export async function addAmenities(db: DB, labels: string[], actor: Actor): Promise<string[]> {
  const { rows: [settings] } = await db.query<{ amenities: string[] }>("SELECT amenities FROM studio_proposal_settings WHERE id=true FOR UPDATE");
  if (!settings) throw new StudioError("Set up the shared amenities catalogue first.", 409);
  const additions = unique(labels);
  if (additions.some(label => label.length < 2 || label.length > 80)) throw new StudioError("Amenity names must be 2–80 characters.", 422);
  const catalogue = await readAmenities(db);
  const next = unique([...catalogue, ...additions]);
  const stored = unique([...settings.amenities, ...additions]);
  if (JSON.stringify(stored) !== JSON.stringify(settings.amenities)) {
    await db.query("UPDATE studio_proposal_settings SET amenities=$1,revision=revision+1,updated_at=now() WHERE id=true", [JSON.stringify(stored)]);
    await db.query("INSERT INTO studio_audit(actor_id,action,detail) VALUES($1,'amenities.add',$2)", [actor.id, JSON.stringify({ labels: additions })]);
  }
  return next;
}
