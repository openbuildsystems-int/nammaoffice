/**
 * Load the supplied coworking matrix into an isolated LOCAL verification DB.
 * Default is a dry run. Existing catalogue entries / locations are not replaced.
 * node --import tsx scripts/studio/seed-proposal-addons-demo.ts --apply
 */
import "./env";
import { promises as fs } from "node:fs";
import { Pool } from "pg";
import matrix from "../../data/proposal-requirements-matrix.json";
import { addonInput, addonNameKey } from "../../lib/studio/proposal-addons";
import { proposalPython } from "../../lib/studio/proposal-renderer";
import type { LocationConfig } from "../../components/studio/proposals/types";

const fixture = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const url = new URL(fixture.databaseURL);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("An isolated local verification database is required.");
if (!process.argv.includes("--apply")) {
  console.log(`Dry run: ${matrix.amenities.length} included categories, ${matrix.addons.length} individual addons, ${matrix.locations.length} matrix demo locations. All imported prices are unconfigured. Pass --apply to load.`);
  process.exit(0);
}
const pool = new Pool({ connectionString: fixture.databaseURL });
const db = await pool.connect();
try {
  await db.query("BEGIN");
  await db.query("SELECT pg_advisory_xact_lock(934881)");
  const { rows: [base] } = await db.query<{ config: LocationConfig }>("SELECT config FROM studio_proposal_locations ORDER BY name LIMIT 1");
  if (!base) throw new Error("Seed the standard proposal fixtures first.");
  const ids = new Map<string, string>();
  for (const entry of matrix.addons) {
    const value = addonInput.parse({ name: entry.name, category: entry.category, description: entry.description, unit_label: entry.unit_label, billing_period: entry.billing_period, default_price: null });
    await db.query("INSERT INTO studio_proposal_addons(name,normalized_name,category,description,unit_label,billing_period,default_price,created_by) VALUES($1,$2,$3,$4,$5,$6,NULL,$7) ON CONFLICT(normalized_name) DO NOTHING",
      [value.name, addonNameKey(value.name), value.category, value.description, value.unit_label, value.billing_period, fixture.users.admin.id]);
    const { rows: [row] } = await db.query<{ id: string }>("SELECT id FROM studio_proposal_addons WHERE normalized_name=$1", [addonNameKey(value.name)]);
    ids.set(entry.name, row.id);
  }
  for (const site of matrix.locations) {
    const config = await proposalPython<LocationConfig>({ action: "location", config: {
      ...base.config, short_name: site.name, address_lines: [`Local demo of ${site.name} - confirm site address before use`],
      maps_url: "", map_caption: "", facilities: [], default_seat_rate: null,
      operations: site.operations, workstation_size: "3 ft × 2 ft",
      parking: { bikes_included: 0, cars_included: 0, bike_extra_rate: 0, car_extra_rate: 0, bike_extra_max: 0, car_extra_max: 0 },
      operational_fit_extra: ["Local requirement-matrix demo"],
      discussion_hall_allowance: site.amenities.includes("Meeting Rooms") ? "See the included meeting-room details" : "No meeting room included",
      amenities: site.amenities, amenity_notes: site.amenity_notes,
      addons: site.addons.map(name => ({ addon_id: ids.get(name), price_override: null })),
    } });
    const key = `matrix-${site.name.toLowerCase().replace(/[^a-z0-9]+/g, "-")}`;
    await db.query("INSERT INTO studio_proposal_locations(key,name,config,is_active) VALUES($1,$2,$3,true) ON CONFLICT(key) DO NOTHING", [key, `${site.name} (matrix demo)`, JSON.stringify(config)]);
  }
  const { rows: [settings] } = await db.query<{ amenities: string[] }>("SELECT amenities FROM studio_proposal_settings WHERE id=true FOR UPDATE");
  const amenities = [...settings.amenities];
  for (const entry of matrix.amenities) if (!amenities.some(a => addonNameKey(a) === addonNameKey(entry.name))) amenities.push(entry.name);
  await db.query("UPDATE studio_proposal_settings SET amenities=$1,revision=revision+1,updated_at=now() WHERE id=true", [JSON.stringify(amenities)]);
  await db.query("COMMIT");
  console.log(`Loaded ${matrix.addons.length} shared addons and ${matrix.locations.length} local matrix demo locations. No rates inferred; existing records preserved.`);
} catch (e) {
  await db.query("ROLLBACK"); throw e;
} finally {
  db.release(); await pool.end();
}
