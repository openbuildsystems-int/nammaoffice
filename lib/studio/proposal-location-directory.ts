import { createHash, randomUUID } from "node:crypto";
import type { PoolClient } from "pg";
import { resolveLocationAmenities } from "../location-amenities";
import type { LocationConfig } from "../../components/studio/proposals/types";
import { entryDataSchema, type EntryData } from "./validation";
import { StudioError, lockActor, type Actor } from "./access";
import { hasModule, isAdmin } from "./permissions";
import { transaction } from "./db";
import { audit } from "./entries";

const mappingKey = "proposal-location-directory";
type Source = { id: string; published_revision: string; data: EntryData };
type Existing = { id: string; key: string; name: string; config: LocationConfig; is_active: boolean };
type Candidate = { sourceId: string; sourceRevision: string; key: string; name: string; city: string; config: LocationConfig; existingId: string | null };
const identity = (value: string) => value.normalize("NFKD").toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
const bounded = (value: string, max: number, field: string) => {
  if (!value.trim() || value.length > max) throw new StudioError(`Check ${field} in the published location before importing it.`, 422);
  return value.trim();
};

/** Only published facts are copied. Unpublished commercial terms are never inherited from another centre. */
export function proposalConfigFromDirectory(data: EntryData): LocationConfig {
  const location = data.location;
  const address = bounded(location.address, 800, `${data.title}'s address`);
  const addressLines: string[] = [];
  for (const paragraph of address.split(/\n+/).map(line => line.trim()).filter(Boolean)) {
    let line = "";
    for (const part of paragraph.split(/,\s*/)) {
      if (part.length > 200) throw new StudioError(`Split ${data.title}'s address into shorter lines before importing it.`, 422);
      if (line && `${line}, ${part}`.length > 150) { addressLines.push(line); line = part; }
      else line = line ? `${line}, ${part}` : part;
    }
    if (line) addressLines.push(line);
  }
  if (!addressLines.length || addressLines.length > 4) throw new StudioError(`Use at most four address lines for ${data.title} before importing it.`, 422);
  const hours = bounded(location.operatingHours, 60, `${data.title}'s opening hours`);
  const prefixedHours = hours.match(/^([^\d:]+):\s*(.+)$/);
  const days = prefixedHours ? prefixedHours[1].trim() : "See published centre hours";
  const clock = prefixedHours ? prefixedHours[2].trim() : hours;
  if (clock.length > 40) throw new StudioError(`Shorten ${data.title}'s opening hours before importing it.`, 422);
  const query = location.mapQuery || location.address;
  let mapsURL = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  if (mapsURL.length > 300 && location.latitude !== null && location.longitude !== null) mapsURL = `https://www.google.com/maps/search/?api=1&query=${location.latitude},${location.longitude}`;
  if (mapsURL.length > 300) throw new StudioError(`Shorten ${data.title}'s map search or add coordinates before importing it.`, 422);
  return {
    short_name: bounded(location.cityName, 40, `${data.title}'s city`), address_lines: addressLines,
    maps_url: mapsURL, map_caption: "Site location · Google Maps",
    operations: { label: "Centre hours", summary: hours, days, hours: clock },
    configuration_type: "Workspace", workstation_size: "To be confirmed",
    amenities: resolveLocationAmenities({ ...location, amenities: [...new Set(location.amenities)] }).map(a => a.name),
    facilities: [], parking: { bikes_included: 0, bike_extra_rate: 0, bike_extra_max: 0, cars_included: 0, car_extra_rate: 0, car_extra_max: 0 },
    discussion_hall_allowance: "as agreed for this proposal", operational_fit_extra: [],
  };
}

export function planDirectoryLocations(sources: Source[], existing: Existing[], mapping: Record<string, string> = {}): Candidate[] {
  return sources.map(source => {
    const data = entryDataSchema.parse(source.data), city = data.location.cityName;
    const name = bounded(data.title.endsWith(`, ${city}`) ? data.title : `${data.title}, ${city}`, 120, "the proposal location name");
    const key = `site-${source.id.replace(/-/g, "")}`;
    if (!/^site-[a-f0-9]{32}$/.test(key)) throw new StudioError("The published location has an invalid identifier.", 422);
    const recorded = mapping[source.id];
    const byRecord = recorded ? existing.find(location => location.id === recorded) : undefined;
    if (recorded && !byRecord) throw new StudioError(`The previously imported ${name} no longer exists. Review it before importing again.`, 409);
    const sameCode = existing.find(location => location.key === key);
    const address = identity(data.location.address);
    const equivalent = existing.filter(location => identity(location.config.address_lines.join(" ")) === address && [identity(name), identity(data.title)].includes(identity(location.name)));
    if (!byRecord && !sameCode && equivalent.length > 1) throw new StudioError(`More than one proposal location matches ${name}. Review these locations before importing.`, 409);
    const match = byRecord || sameCode || equivalent[0];
    return { sourceId: source.id, sourceRevision: source.published_revision, key, name, city, config: proposalConfigFromDirectory(data), existingId: match?.id || null };
  });
}

async function directoryPlan(db: PoolClient) {
  const sources = (await db.query<Source>("SELECT e.id,e.published_revision,r.data FROM studio_entries e JOIN studio_revisions r ON r.id=e.published_revision WHERE e.kind='location' AND e.deleted_at IS NULL ORDER BY e.id FOR SHARE OF e")).rows;
  const existing = (await db.query<Existing>("SELECT id,key,name,config,is_active FROM studio_proposal_locations ORDER BY id FOR SHARE")).rows;
  const meta = (await db.query<{ value: { locations?: Record<string, string> } }>("SELECT value FROM studio_meta WHERE key=$1", [mappingKey])).rows[0];
  const mapping = meta?.value.locations || {};
  const locations = planDirectoryLocations(sources, existing, mapping);
  const digest = createHash("sha256").update(JSON.stringify(locations)).digest("hex");
  return { locations, digest, mapping, existingCount: existing.length };
}

/** Explicit, repeatable import; never part of app startup or schema setup. */
export async function importProposalDirectory(actor: Actor, options: { apply?: boolean; expectedDigest?: string } = {}) {
  return transaction(async db => {
    await db.query("SELECT pg_advisory_xact_lock(934884)");
    actor = await lockActor(db, actor);
    if (!isAdmin(actor) || !hasModule(actor, "proposals")) throw new StudioError("Administrator access is required to import proposal locations.", 403);
    const plan = await directoryPlan(db);
    if (options.expectedDigest && options.expectedDigest !== plan.digest) throw new StudioError("Location data changed since the import preview. Review a fresh preview before importing.", 409);
    const result = { applied: Boolean(options.apply), digest: plan.digest, existingCount: plan.existingCount, created: [] as { id: string; name: string; sourceId: string }[], locations: plan.locations };
    if (!options.apply) return result;
    const mapping = { ...plan.mapping };
    for (const location of plan.locations) {
      if (location.existingId) { mapping[location.sourceId] = location.existingId; continue; }
      const id = randomUUID();
      await db.query("INSERT INTO studio_proposal_locations(id,key,name,config,is_active) VALUES($1,$2,$3,$4,true)", [id, location.key, location.name, JSON.stringify(location.config)]);
      mapping[location.sourceId] = id;
      await audit(db, actor, "proposal.location.import", id, { sourceEntryId: location.sourceId, sourceRevision: location.sourceRevision });
      result.created.push({ id, name: location.name, sourceId: location.sourceId });
    }
    if (JSON.stringify(mapping) !== JSON.stringify(plan.mapping)) await db.query("INSERT INTO studio_meta(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value", [mappingKey, JSON.stringify({ locations: mapping })]);
    return result;
  });
}
