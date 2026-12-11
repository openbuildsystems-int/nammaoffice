import "./env";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import type { Actor } from "../../lib/studio/access";
import type { CompanyProfile, LocationConfig, Terms } from "../../components/studio/proposals/types";
import type { EntryData } from "../../lib/studio/validation";

const fixture = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(fixture.databaseURL), origin = new URL(fixture.baseURL);
if (![database.hostname, origin.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Use an isolated local verification environment.");
Object.assign(process.env, { DATABASE_URL: fixture.databaseURL, CMS_DATA_DIR: fixture.dataDir, BETTER_AUTH_URL: fixture.baseURL, CMS_MAIL_MODE: "local" });
const { query, pool } = await import("../../lib/studio/db");
const { importProposalDirectory, planDirectoryLocations } = await import("../../lib/studio/proposal-location-directory");
const { proposalPython } = await import("../../lib/studio/proposal-renderer");
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
try {
  const [admin] = await query<Actor>('SELECT id,name,email,role,modules FROM "user" WHERE id=$1', [fixture.users.admin.id]);
  const [member] = await query<Actor>('SELECT id,name,email,role,modules FROM "user" WHERE id=$1', [fixture.users.sales.id]);
  const before = await query("SELECT * FROM studio_proposal_locations ORDER BY id");
  const preview = await importProposalDirectory(admin);
  check(preview.locations.length === 10, "All ten published centres are previewed");
  check(JSON.stringify(await query("SELECT * FROM studio_proposal_locations ORDER BY id")) === JSON.stringify(before), "Preview does not mutate existing locations");
  await assert.rejects(() => importProposalDirectory(member, { apply: true, expectedDigest: preview.digest }), /Administrator access/); checks++;
  await assert.rejects(() => importProposalDirectory(admin, { apply: true, expectedDigest: "stale" }), /changed since/); checks++;
  const result = await importProposalDirectory(admin, { apply: true, expectedDigest: preview.digest });
  check(result.created.length === 10, "Ten missing centres are added");
  const retained = await query("SELECT * FROM studio_proposal_locations WHERE id=ANY($1::uuid[]) ORDER BY id", [before.map(row => row.id)]);
  check(JSON.stringify(retained) === JSON.stringify(before), "Existing proposal location is byte-for-byte unchanged");
  const repeat = await importProposalDirectory(admin, { apply: true });
  check(repeat.created.length === 0 && repeat.existingCount === before.length + 10, "Repeated import creates no duplicates");
  const target = result.created[0];
  const [saved] = await query("SELECT * FROM studio_proposal_locations WHERE id=$1", [target.id]);
  await query("UPDATE studio_proposal_locations SET name=$2,config=jsonb_set(config,'{workstation_size}','\"Client-reviewed size\"'),is_active=false,revision=revision+1 WHERE id=$1", [target.id, "Administrator renamed this centre"]);
  try {
    const subsequent = await importProposalDirectory(admin, { apply: true });
    check(subsequent.created.length === 0, "Renaming a previously imported centre does not duplicate it");
    const [edited] = await query("SELECT * FROM studio_proposal_locations WHERE id=$1", [target.id]);
    check(edited.name === "Administrator renamed this centre" && edited.config.workstation_size === "Client-reviewed size" && edited.is_active === false, "Rerun preserves administrator edits and deactivation");
  } finally {
    await query("UPDATE studio_proposal_locations SET name=$2,config=$3,is_active=$4,revision=$5,updated_at=$6 WHERE id=$1", [saved.id, saved.name, JSON.stringify(saved.config), saved.is_active, saved.revision, saved.updated_at]);
  }
  const sources = await query<{ id: string; published_revision: string; data: EntryData }>("SELECT e.id,e.published_revision,r.data FROM studio_entries e JOIN studio_revisions r ON r.id=e.published_revision WHERE e.kind='location' AND e.deleted_at IS NULL ORDER BY e.id");
  const source = sources[0];
  const candidate = preview.locations.find(location => location.sourceId === source.id)!;
  const existing = { id: saved.id, key: "original-manual-key", name: candidate.name, config: candidate.config, is_active: false };
  check(planDirectoryLocations([source], [existing])[0].existingId === existing.id, "Matching manual location is retained by name and address");
  check(preview.locations.filter(location => location.name.startsWith("TIDEL NEO,")).length === 2, "Both cities' TIDEL NEO centres remain distinct");
  const [settings] = await query<{ company: CompanyProfile; terms: Terms; logo: Buffer; logo_mime: string }>("SELECT company,terms,logo,logo_mime FROM studio_proposal_settings WHERE id=true");
  const output = ".local/application-audit/location-pdfs"; await fs.mkdir(output, { recursive: true, mode: 0o700 });
  for (const location of preview.locations) {
    const config = await proposalPython<LocationConfig>({ action: "location", config: location.config });
    check(config.address_lines.length > 0 && config.operations.summary === sources.find(item => item.id === location.sourceId)!.data.location!.operatingHours, `${location.name}: published hours and valid address retained`);
    check(config.workstation_size === "To be confirmed" && config.parking.cars_included === 0 && config.parking.bikes_included === 0, `${location.name}: no invented workstation or parking allowance`);
    const rendered = await proposalPython<{ final: string; preview: string; pages: number }>({ action: "render", company: settings.company, location_name: location.name, location: config, ref_no: "NO-VERIFY-0001", logo: settings.logo.toString("base64"), logo_mime: settings.logo_mime, inputs: {
      client_name: "Local directory verification", client_descriptor: "Fictional verification only", seat_count: 10, price_per_seat: 9000, configuration_type: config.configuration_type, workstation_size: config.workstation_size,
      operations: null, amenities: null, terms: settings.terms, requirements: [{ requirement: "Workstations", proposed: "Ten workstations", seat_equivalent: 10 }], proposal_date: "2026-10-06", validity_days: 30,
    } });
    check(rendered.pages === 5 && Buffer.from(rendered.final, "base64").subarray(0, 5).toString() === "%PDF-", `${location.name}: renders a real five-page PDF`);
    await fs.writeFile(`${output}/${location.key}.pdf`, Buffer.from(rendered.final, "base64"));
  }
  console.log(`PASS: ${checks} proposal-directory checks; ten centre PDFs rendered; all existing locations retained.`);
} finally { await pool.end(); }
