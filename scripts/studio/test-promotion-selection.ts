import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import { Pool } from "pg";
import { promotionSelectionSQL } from "../../lib/studio/promotion-selection";

const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(config.databaseURL);
if (!["127.0.0.1", "localhost"].includes(database.hostname) || !database.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Isolated local verification database required.");
const pool = new Pool({ connectionString: config.databaseURL });
const db = await pool.connect();
const now = Date.now(), mediaId = randomUUID();
const at = (seconds: number) => new Date(now + seconds * 1000).toISOString();
let checks = 0;
async function selected(expected: string | null, label: string) {
  const { rows: [row] } = await db.query(promotionSelectionSQL);
  assert.equal(row?.id ?? null, expected, label); checks++; return row;
}
async function add(data: Record<string, unknown>, publishedAt: string, revisionAt = publishedAt, kind = "promotion") {
  const id = randomUUID(), revisionId = randomUUID();
  await db.query("INSERT INTO pg_temp.studio_revisions(id,data,created_at) VALUES($1,$2,$3)", [revisionId, JSON.stringify({ coverMediaId: mediaId, startsAt: "", endsAt: "", ...data }), revisionAt]);
  await db.query("INSERT INTO pg_temp.studio_entries(id,kind,published_revision,last_published_at) VALUES($1,$2,$3,$4)", [id, kind, revisionId, publishedAt]);
  return id;
}

try {
  await db.query("BEGIN");
  // Shadow only these three tables on this dedicated connection. The exact
  // production SELECT runs unchanged; existing fixtures cannot be changed.
  await db.query("CREATE TEMP TABLE studio_entries(id uuid,kind text,published_revision uuid,last_published_at timestamptz,deleted_at timestamptz,draft jsonb) ON COMMIT DROP");
  await db.query("CREATE TEMP TABLE studio_revisions(id uuid,data jsonb,created_at timestamptz) ON COMMIT DROP");
  await db.query("CREATE TEMP TABLE studio_media(id uuid,status text,variants jsonb) ON COMMIT DROP");
  await db.query("INSERT INTO pg_temp.studio_media VALUES($1,'ready',$2)", [mediaId,JSON.stringify({display:{width:739,height:1600,bytes:125000}})]);
  await selected(null, "Empty homepage has no promotion");

  await add({ title: "Recent low-priority legacy", priority: 1, endsAt: at(3600) }, at(-10));
  const high = await add({ title: "Older high-priority legacy", priority: 1000, endsAt: at(3600) }, at(-20));
  await selected(high, "Legacy priority continues to outrank publication recency");
  const legacy = await add({ title: "Legacy tie", priority: 1000, endsAt: at(3600) }, at(-100), at(-15));
  await selected(legacy, "Legacy ties keep their existing revision-created ordering");
  await add({ title: "Future legacy", priority: 1000, startsAt: at(3600), endsAt: at(7200) }, at(-1));
  await add({ title: "Expired legacy", priority: 1000, endsAt: at(-1) }, at(-1));
  await selected(legacy, "Legacy date windows still exclude future and expired campaigns");

  const first = await add({ promotionMode: "poster", title: "First uploaded poster", priority: 0 }, at(-10));
  await selected(first, "An uploaded poster with blank expiry outranks legacy priority 1000");
  const second = await add({ promotionMode: "poster", title: "Second uploaded poster", priority: 0 }, at(-5), at(-200));
  await selected(second, "Latest actual publication wins even when its revision was prepared earlier");
  await db.query("UPDATE pg_temp.studio_entries SET last_published_at=$2 WHERE id=$1", [first, at(-2)]);
  await selected(first, "Republishing an older poster makes it the current poster");
  await db.query("UPDATE pg_temp.studio_entries SET draft=$2 WHERE id=$1", [first, JSON.stringify({ title: "Unpublished replacement", coverMediaId: randomUUID() })]);
  const current = await selected(first, "Editing the draft leaves the published poster selected");
  assert.equal(current.data.title, "First uploaded poster", "Public selection returns committed revision data"); checks++;
  assert.equal(current.artwork.width,739,"The published artwork width is available during server rendering");checks++;
  assert.equal(current.artwork.height,1600,"The tall poster ratio is available before image loading");checks++;
  assert.equal(current.mobileArtwork,null,"Missing alternate artwork has no invented dimensions");checks++;
  const mobileId=randomUUID();
  await db.query("INSERT INTO pg_temp.studio_media VALUES($1,'ready',$2)",[mobileId,JSON.stringify({display:{width:720,height:720}})]);
  await db.query("UPDATE pg_temp.studio_revisions SET data=jsonb_set(data,'{mobileMediaId}',to_jsonb($2::text)) WHERE id=(SELECT published_revision FROM pg_temp.studio_entries WHERE id=$1)",[first,mobileId]);
  const alternate=await selected(first,"Legacy mobile metadata does not change poster selection");
  assert.deepEqual(alternate.mobileArtwork,{width:720,height:720},"Mobile artwork keeps its own aspect ratio");checks++;
  await add({ promotionMode: "poster", title: "Blog cannot become poster" }, at(1), at(1), "blog");
  await selected(first, "An unrelated content kind never participates in poster selection");
  await db.query("UPDATE pg_temp.studio_entries SET deleted_at=now() WHERE id=$1", [first]);
  await selected(second, "Trash falls back to the previous published poster");
  await db.query("UPDATE pg_temp.studio_entries SET deleted_at=NULL,published_revision=NULL WHERE id=$1", [first]);
  await selected(second, "Archiving also removes a poster from consideration");
  await db.query("UPDATE pg_temp.studio_entries SET published_revision=NULL WHERE id=$1", [second]);
  await selected(legacy, "Removing all simple posters restores the eligible legacy campaign");
  await db.query("UPDATE pg_temp.studio_media SET status='failed'");
  await selected(null, "Unavailable artwork cannot appear publicly");
  await db.query("ROLLBACK");
  await fs.writeFile(".local/promotion-selection-verification.json", JSON.stringify({ passed: true, checks, at: new Date().toISOString() }, null, 2));
  console.log(`PASS: ${checks} promotion selection checks using transaction-local temporary tables.`);
} finally {
  await db.query("ROLLBACK"); db.release(); await pool.end();
}
