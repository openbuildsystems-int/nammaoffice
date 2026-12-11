/**
 * Explicit, staging-only sample data. No customer emails, settings changes,
 * passwords, real proposal counters, or rewrites of existing samples.
 * See docs/proposal-samples.md for invocation and the sample catalogue.
 */
import { createHash } from "node:crypto";
import { spawn } from "node:child_process";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import type { CompanyProfile, LocationConfig, Operations, ProposalInputs, ProposalStatus, RequirementRow, Terms } from "../../components/studio/proposals/types";

const BATCH = "staging-proposal-samples-v1";
const SAMPLE_LOCK = 934880;
type Decision = "approved" | "rejected";
type SampleVersion = {
  seats: number; price: number; requirements: RequirementRow[];
  decision?: Decision; note?: string;
};
type Sample = {
  number: number; client: string; description: string; configuration: string;
  status: ProposalStatus; dateOffset: number; validity: number;
  terms: Partial<Terms>; operations?: Operations; amenities?: string[];
  workstation?: string; versions: SampleVersion[];
};
type Settings = { company: CompanyProfile; terms: Terms; logo: Buffer | null; logo_mime: string | null };
type Location = { id: string; key: string; name: string; config: LocationConfig; map_image: Buffer | null; map_mime: string | null };
type Owner = { id: string; email: string; role: string; disabled: boolean };
type Rendered = { final: string; preview: string; sha256: string; pages: number };
type PreparedVersion = SampleVersion & { id: string; inputs: ProposalInputs; rendered: Rendered };
type PreparedSample = { sample: Sample; id: string; ref: string; versions: PreparedVersion[] };

const row = (requirement: string, proposed: string, seat_equivalent = 0): RequirementRow => ({ requirement, proposed, seat_equivalent });
const weekday: Operations = { label: "9 × 5", summary: "9 hours × 5 days", days: "Monday to Friday", hours: "9:00 AM to 6:00 PM" };
const extended: Operations = { label: "12 × 6", summary: "12 hours × 6 days", days: "Monday to Saturday", hours: "8:00 AM to 8:00 PM" };
const aroundClock: Operations = { label: "24 × 6", summary: "24 hours × 6 days", days: "Monday to Saturday", hours: "24 hrs" };
const essentials = ["High-speed Wi-Fi & LAN", "Ergonomic chairs and desks", "Air conditioning & electricity", "Daily housekeeping", "Drinking water, tea & coffee"];

const samples: Sample[] = [
  {
    number: 1, client: "Kaveri Labs", description: "Fictional startup · five-person launch team", configuration: "Dedicated desks · open workspace",
    status: "pending_approval", dateOffset: 0, validity: 14,
    terms: { lock_in: "3 Months", agreement_period: "6 Months", security_deposit: "2 Months", escalation: "No escalation during initial term" },
    operations: weekday, amenities: essentials,
    versions: [{ seats: 5, price: 6500, requirements: [row("Dedicated workstations", "5 adjoining desks", 5), row("Meeting room", "4 hours per month included")] }],
  },
  {
    number: 2, client: "Marudham Studio", description: "Fictional design studio · private team cabin", configuration: "Private cabin · sample floor 2",
    status: "approved", dateOffset: -1, validity: 30,
    terms: { lock_in: "6 Months", agreement_period: "12 Months", security_deposit: "3 Months", escalation: "5% after 12 months" },
    operations: extended, workstation: "5 ft × 2.5 ft",
    amenities: [...essentials, "Whiteboards & projectors", "Personal lockers", "Meeting rooms with AV"],
    versions: [{ seats: 8, price: 7200, requirements: [row("Design team", "6 workstations", 6), row("Studio leads", "2 seats within the cabin", 2), row("Pin-up wall", "One shared presentation wall")], decision: "approved", note: "Sample approval: cabin configuration and monthly fee accepted." }],
  },
  {
    number: 3, client: "Vaigai Research", description: "Fictional research team · daytime workstations", configuration: "Dedicated team zone · sample floor 1",
    status: "pending_approval", dateOffset: -2, validity: 21,
    terms: { lock_in: "No lock-in after first month", agreement_period: "3 Months", security_deposit: "1 Month", payment_due: "Before the 1st of every month", escalation: "Fixed for 3 months" },
    operations: weekday, amenities: [...essentials, "Breakout zone", "Phone booths"],
    versions: [{ seats: 12, price: 6200, requirements: [row("Research workstations", "12 dedicated desks", 12), row("Quiet calls", "Access to shared phone booths"), row("Storage", "12 personal lockers")] }],
  },
  {
    number: 4, client: "Blueleaf Support", description: "Fictional support team · revised commercial offer", configuration: "Managed office · sample floor 2",
    status: "approved", dateOffset: -3, validity: 30,
    terms: { lock_in: "12 Months", agreement_period: "24 Months", security_deposit: "3 Months", escalation: "5% per annum" },
    operations: aroundClock, amenities: [...essentials, "Uninterrupted power supply (UPS) & backup", "CCTV surveillance & security", "Biometric access control", "IT support desk"],
    versions: [
      { seats: 24, price: 7200, requirements: [row("Support agents", "22 seats in two team bays", 22), row("Team leads", "2 supervisor seats", 2)], decision: "rejected", note: "Sample negotiation: revise the seat rate while retaining the layout." },
      { seats: 24, price: 6800, requirements: [row("Support agents", "22 seats in two team bays", 22), row("Team leads", "2 supervisor seats", 2), row("Secure access", "Biometric access and visitor control")], decision: "approved", note: "Sample approval: revised rate of INR 6,800 per seat accepted." },
    ],
  },
  {
    number: 5, client: "Tamarind Analytics", description: "Fictional analytics firm · three-version expansion", configuration: "Managed office · sample floor 3",
    status: "approved", dateOffset: -4, validity: 45,
    terms: { lock_in: "24 Months", agreement_period: "36 Months", security_deposit: "4 Months", payment_terms: "Monthly prepaid", escalation: "4% per annum" },
    workstation: "5 ft × 2.5 ft", operations: extended,
    amenities: [...essentials, "Dedicated server rack space", "IT support desk", "Video conferencing", "Conference rooms", "Personal lockers"],
    versions: [
      { seats: 32, price: 6800, requirements: [row("Analyst workstations", "30 desks", 30), row("Team leads", "2 seats", 2)], decision: "rejected", note: "Sample revision: increase capacity for eight new hires." },
      { seats: 40, price: 6600, requirements: [row("Analyst workstations", "36 desks", 36), row("Leadership cabin", "4 seats", 4), row("Server rack", "One dedicated rack allocation")], decision: "rejected", note: "Sample negotiation: review the 36-month commitment rate." },
      { seats: 40, price: 6400, requirements: [row("Analyst workstations", "36 desks", 36), row("Leadership cabin", "4 seats", 4), row("Server rack", "One dedicated rack allocation"), row("Conference room", "12 hours per month included")], decision: "approved", note: "Sample approval: 40-seat expansion and revised commercial terms accepted." },
    ],
  },
  {
    number: 6, client: "Banyan Legal", description: "Fictional legal practice · terms need revision", configuration: "Private office · sample floor 1",
    status: "rejected", dateOffset: -5, validity: 14,
    terms: { lock_in: "12 Months", agreement_period: "24 Months", security_deposit: "6 Months", escalation: "7% per annum" },
    operations: weekday, workstation: "5 ft × 2.5 ft",
    amenities: [...essentials, "Visitor management", "Mail & courier handling", "Personal lockers"],
    versions: [{ seats: 10, price: 8500, requirements: [row("Associates", "6 dedicated desks", 6), row("Partner cabins", "2 cabins with 2 seats each", 4), row("Client meeting room", "8 hours per month included")], decision: "rejected", note: "Sample feedback: reduce the deposit to three months and review annual escalation before regenerating." }],
  },
  {
    number: 7, client: "Kurinji Learning", description: "Fictional education team · training configuration", configuration: "Training suite · sample floor 2",
    status: "pending_approval", dateOffset: -6, validity: 7,
    terms: { lock_in: "3 Months", agreement_period: "6 Months", security_deposit: "2 Months", payment_terms: "Quarterly prepaid", escalation: "Fixed during initial term" },
    operations: { label: "10 × 6", summary: "10 hours × 6 days", days: "Monday to Saturday", hours: "8:00 AM to 6:00 PM" },
    amenities: [...essentials, "Whiteboards & projectors", "Meeting rooms with AV", "Cafeteria & pantry"],
    versions: [{ seats: 30, price: 5900, requirements: [row("Learner seating", "26 training workstations", 26), row("Training team", "4 instructor and coordinator desks", 4), row("Teaching equipment", "Projector and two whiteboards"), row("Breakout area", "Shared cafeteria access")] }],
  },
  {
    number: 8, client: "Delta Logistics", description: "Fictional operations hub · expanded team offer", configuration: "Managed office · sample floor 3",
    status: "approved", dateOffset: -7, validity: 30,
    terms: { lock_in: "18 Months", agreement_period: "36 Months", security_deposit: "4 Months", payment_terms: "Monthly prepaid", escalation: "5% per annum" },
    operations: aroundClock, amenities: [...essentials, "Uninterrupted power supply (UPS) & backup", "Visitor management", "Two-wheeler parking", "Car parking"],
    versions: [
      { seats: 50, price: 6400, requirements: [row("Operations desks", "46 desks", 46), row("Supervisors", "4 seats", 4)], decision: "approved", note: "Sample initial approval: 50-seat configuration." },
      { seats: 60, price: 6100, requirements: [row("Operations desks", "54 desks", 54), row("Supervisors", "6 seats", 6), row("Team briefing room", "Shared room, 20 hours per month"), row("Parking requirement", "20 two-wheelers and 3 cars, subject to allocation")], decision: "approved", note: "Sample revised approval: 60-seat expansion replaces the previous version." },
    ],
  },
  {
    number: 9, client: "Meadow Health Services", description: "Fictional customer-care team · privacy requirements", configuration: "Private team zone · sample floor 1",
    status: "pending_approval", dateOffset: -8, validity: 21,
    terms: { lock_in: "6 Months", agreement_period: "12 Months", security_deposit: "3 Months", payment_due: "3rd of every month", escalation: "5% after 12 months" },
    operations: extended, amenities: [...essentials, "Phone booths", "Biometric access control", "Visitor management", "First-aid kit"],
    versions: [{ seats: 16, price: 7600, requirements: [row("Care coordinators", "14 workstations", 14), row("Team managers", "2 seats", 2), row("Private calls", "Access to two shared phone booths"), row("Access control", "Restricted team-zone access")] }],
  },
  {
    number: 10, client: "Orbit Digital", description: "Fictional enterprise · large-team example", configuration: "Dedicated floor · sample floor 3",
    status: "pending_approval", dateOffset: -10, validity: 60,
    terms: { lock_in: "36 Months", agreement_period: "60 Months", security_deposit: "6 Months", payment_terms: "Monthly prepaid", escalation: "5% per annum" },
    operations: aroundClock, workstation: "4 ft × 2 ft",
    amenities: [...essentials, "Uninterrupted power supply (UPS) & backup", "Conference rooms", "Video conferencing", "Dedicated server rack space", "IT support desk", "Biometric access control", "Visitor management", "Mail & courier handling", "Car parking", "Two-wheeler parking", "Breakout zone"],
    versions: [{ seats: 120, price: 5800, requirements: [row("Delivery teams", "108 workstations in six team bays", 108), row("Managers", "8 cabin seats", 8), row("Leadership", "4 executive seats", 4), row("Conference rooms", "Two shared rooms, 40 hours per month"), row("IT infrastructure", "Server rack and dedicated connectivity provision"), row("Reception", "One dedicated visitor reception desk")] }],
  },
];

function stableID(key: string) {
  const bytes = createHash("sha256").update(`${BATCH}:${key}`).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function isoDate(base: string, offset: number) {
  const value = new Date(`${base}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + offset);
  return value.toISOString().slice(0, 10);
}

// Call the application's private, validating renderer CLI directly. Keeping this
// maintenance entry point independent of auth/Next lets it be bundled for the
// standalone web container, which already has the required Python environment.
function render(body: Record<string, unknown>): Promise<Rendered> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.env.CMS_PROPOSAL_PYTHON || "python3", [path.resolve("services/proposal-renderer/cli.py")], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { NODE_ENV: process.env.NODE_ENV, PATH: process.env.PATH, LANG: "C.UTF-8", PYTHONUNBUFFERED: "1", PYTHONDONTWRITEBYTECODE: "1", XDG_CACHE_HOME: "/tmp/nammaoffice-proposals", DYLD_FALLBACK_LIBRARY_PATH: process.env.DYLD_FALLBACK_LIBRARY_PATH },
    });
    const chunks: Buffer[] = []; let size = 0; let stopped = false;
    const stop = () => { stopped = true; child.kill("SIGKILL"); };
    const timer = setTimeout(stop, 45000);
    child.stdout.on("data", (chunk: Buffer) => { size += chunk.length; if (size > 24 * 1024 * 1024) stop(); else chunks.push(chunk); });
    child.stderr.resume();
    child.stdin.on("error", () => { /* The close/error handler reports failure. */ });
    child.on("error", () => { clearTimeout(timer); reject(new Error("The sample renderer executable is unavailable.")); });
    child.on("close", code => {
      clearTimeout(timer);
      if (stopped || code !== 0) return reject(new Error("Sample rendering failed or exceeded its resource limit."));
      try {
        const result = JSON.parse(Buffer.concat(chunks).toString("utf8")) as { data?: Rendered; error?: string; message?: string };
        if (!result.data) throw new Error(result.message || result.error || "Missing renderer result.");
        const document = result.data;
        const final = Buffer.from(document.final, "base64"), preview = Buffer.from(document.preview, "base64");
        if (final.subarray(0, 5).toString() !== "%PDF-" || preview.subarray(0, 5).toString() !== "%PDF-" || document.pages < 1) throw new Error("Invalid sample PDF.");
        if (createHash("sha256").update(final).digest("hex") !== document.sha256) throw new Error("Sample PDF hash mismatch.");
        resolve(document);
      } catch (error) { reject(error); }
    });
    child.stdin.end(JSON.stringify(body));
  });
}

async function event(db: PoolClient, owner: Owner, proposalID: string, versionID: string, action: string, detail: Record<string, unknown>) {
  const value = JSON.stringify({ ...detail, sample: true, seed_batch: BATCH });
  await db.query("INSERT INTO studio_proposal_events(proposal_id,version_id,actor_id,actor_email,action,detail) VALUES($1,$2,$3,$4,$5,$6)", [proposalID, versionID, owner.id, owner.email, action, value]);
  await db.query("INSERT INTO studio_audit(actor_id,action,entity_id,detail) VALUES($1,$2,$3,$4)", [owner.id, `proposal.${action}`, proposalID, value]);
}

async function insert(db: PoolClient, owner: Owner, location: Location, settings: Settings, prepared: PreparedSample) {
  const { sample, id, ref, versions } = prepared;
  const current = versions.length;
  await db.query("INSERT INTO studio_proposals(id,ref_no,client_name,location_id,status,current_version,created_by,archived_at) VALUES($1,$2,$3,$4,$5,$6,$7,CASE WHEN $5='archived' THEN now() END)", [id, ref, versions[0].inputs.client_name, location.id, sample.status, current, owner.id]);
  const snapshot = {
    company: settings.company,
    location: { id: location.id, key: location.key, name: location.name, config: location.config },
    renderer: { template: "proposal.html", engine: "weasyprint" },
    seed: { batch: BATCH, number: sample.number, fictional: true },
  };
  for (const [index, version] of versions.entries()) {
    const n = index + 1;
    const status = n < current ? "superseded" : version.decision || "pending";
    await db.query("INSERT INTO studio_proposal_versions(id,proposal_id,version,status,inputs,snapshot,pdf_sha256,page_count,generated_by,decided_by,decided_at,decision_note) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,CASE WHEN $10::text IS NOT NULL THEN now() END,$11)", [version.id, id, n, status, JSON.stringify(version.inputs), JSON.stringify(snapshot), version.rendered.sha256, version.rendered.pages, owner.id, version.decision ? owner.id : null, version.note || null]);
    for (const kind of ["final", "preview"] as const) await db.query("INSERT INTO studio_proposal_files(version_id,kind,content) VALUES($1,$2,$3)", [version.id, kind, Buffer.from(version.rendered[kind], "base64")]);
    await event(db, owner, id, version.id, "generated", { version: n, pages: version.rendered.pages, sha256: version.rendered.sha256 });
    if (version.decision) await event(db, owner, id, version.id, version.decision, { version: n, note: version.note });
  }
  if (sample.status === "archived") await event(db, owner, id, versions[current - 1].id, "archived", { version: current, note: "Fictional sample archived to demonstrate retained approval and version history." });
}

async function main() {
  const args = new Map(process.argv.slice(2).map(arg => { const [key, ...value] = arg.split("="); return [key, value.join("=")]; }));
  for (const key of args.keys()) if (!["--owner", "--origin", "--date", "--apply"].includes(key)) throw new Error(`Unknown argument: ${key}`);
  const ownerEmail = args.get("--owner")?.trim().toLowerCase(), expectedOrigin = args.get("--origin");
  if (!ownerEmail || !expectedOrigin || !process.env.DATABASE_URL || !process.env.BETTER_AUTH_URL) throw new Error("Set DATABASE_URL and BETTER_AUTH_URL; pass --owner=email and --origin=https://staging.nammaoffice.com. Add --apply to insert.");
  const origin = new URL(expectedOrigin);
  const local = ["127.0.0.1", "localhost", "[::1]"].includes(origin.hostname);
  if (origin.origin !== new URL(process.env.BETTER_AUTH_URL).origin || (!local && (origin.hostname !== "staging.nammaoffice.com" || origin.protocol !== "https:"))) throw new Error("Sample seeding is restricted to the matching staging or local origin.");
  if (local) {
    const database = new URL(process.env.DATABASE_URL);
    if (!["127.0.0.1", "localhost", "[::1]"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Local sample verification requires an isolated nammaoffice_verify_ database.");
  }
  const baseDate = args.get("--date") || new Date().toISOString().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(baseDate) || isoDate(baseDate, 0) !== baseDate) throw new Error("Use --date=YYYY-MM-DD with a valid calendar date.");
  const reference = (sample: Sample) => `SAMPLE-${baseDate.slice(0, 4)}-${String(sample.number).padStart(3, "0")}`;
  const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 1, connectionTimeoutMillis: 5000, statement_timeout: 15000 });
  const db = await pool.connect(); let locked = false; let transaction = false;
  try {
    const { rows: [lock] } = await db.query<{ locked: boolean }>("SELECT pg_try_advisory_lock($1) AS locked", [SAMPLE_LOCK]);
    if (!lock.locked) throw new Error("Another sample seed is already running.");
    locked = true;
    const { rows: [owner] } = await db.query<Owner>('SELECT id,email,role,disabled FROM "user" WHERE lower(email)=$1', [ownerEmail]);
    if (!owner || owner.disabled || owner.role !== "super_admin") throw new Error("The sample owner must be an existing, active super admin.");
    const { rows: [settings] } = await db.query<Settings>("SELECT company,terms,logo,logo_mime FROM studio_proposal_settings WHERE id=true");
    const { rows: locations } = await db.query<Location>("SELECT id,key,name,config,map_image,map_mime FROM studio_proposal_locations WHERE is_active=true ORDER BY CASE WHEN key='trichy-pla' THEN 0 ELSE 1 END,name LIMIT 1");
    const location = locations[0];
    if (!settings?.company.legal_name || !location) throw new Error("Configure a company profile and one active proposal location before seeding.");
    const existing = new Set((await db.query<{ id: string }>("SELECT id FROM studio_proposals WHERE id=ANY($1::uuid[])", [samples.map(sample => stableID(String(sample.number)))])).rows.map(p => p.id));
    const missing = samples.filter(sample => !existing.has(stableID(String(sample.number))));
    console.log(JSON.stringify({ batch: BATCH, mode: args.has("--apply") ? "apply" : "dry-run", existing: existing.size, to_create: missing.length, location: location.name, samples: samples.map(sample => ({ ref: reference(sample), client: `SAMPLE · ${sample.client}`, status: sample.status, versions: sample.versions.length })) }));
    if (!args.has("--apply") || !missing.length) return;
    const prepared: PreparedSample[] = [];
    for (const sample of missing) {
      const ref = reference(sample), id = stableID(String(sample.number));
      const versions: PreparedVersion[] = [];
      for (const [index, version] of sample.versions.entries()) {
        const inputs: ProposalInputs = {
          client_name: `SAMPLE · ${sample.client}`, client_descriptor: sample.description,
          seat_count: version.seats, price_per_seat: version.price,
          configuration_type: sample.configuration, workstation_size: sample.workstation || location.config.workstation_size,
          operations: sample.operations || null, amenities: sample.amenities || null,
          terms: { ...settings.terms, ...sample.terms }, requirements: version.requirements,
          proposal_date: isoDate(baseDate, sample.dateOffset), validity_days: sample.validity,
        };
        const rendered = await render({ action: "render", company: settings.company, location_name: location.name, location: location.config, inputs, ref_no: ref, logo: settings.logo?.toString("base64"), logo_mime: settings.logo_mime, map_image: location.map_image?.toString("base64"), map_mime: location.map_mime });
        versions.push({ ...version, id: stableID(`${sample.number}:version:${index + 1}`), inputs, rendered });
        console.log(`Rendered ${ref} v${index + 1}: ${rendered.pages} pages.`);
      }
      prepared.push({ sample, id, ref, versions });
    }
    // All PDFs validate before any insert. The complete missing batch is atomic.
    await db.query("BEGIN"); transaction = true;
    const { rows: [currentOwner] } = await db.query<Owner>('SELECT id,email,role,disabled FROM "user" WHERE id=$1 FOR SHARE', [owner.id]);
    if (!currentOwner || currentOwner.disabled || currentOwner.role !== "super_admin") throw new Error("The sample owner's administrator access changed while rendering.");
    for (const value of prepared) await insert(db, currentOwner, location, settings, value);
    await db.query("COMMIT"); transaction = false;
    console.log(JSON.stringify({ batch: BATCH, created: prepared.length, skipped: existing.size, versions_created: prepared.reduce((sum, p) => sum + p.versions.length, 0), pdf_files_created: prepared.reduce((sum, p) => sum + p.versions.length * 2, 0) }));
  } finally {
    if (transaction) await db.query("ROLLBACK");
    if (locked) await db.query("SELECT pg_advisory_unlock($1)", [SAMPLE_LOCK]);
    db.release(); await pool.end();
  }
}

main().catch(error => { console.error(error instanceof Error ? error.message : "Sample seeding failed."); process.exitCode = 1; });
