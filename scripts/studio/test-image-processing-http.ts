import assert from "node:assert/strict";
import { randomBytes, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { Pool } from "pg";
import sharp from "sharp";
import type { Media } from "../../lib/studio/media";

const fixture = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const database = new URL(fixture.databaseURL), origin = new URL(fixture.baseURL);
if (![database.hostname, origin.hostname].every(host => ["localhost", "127.0.0.1"].includes(host)) || !database.pathname.startsWith("/nammaoffice_verify_") || !path.basename(fixture.dataDir).startsWith("namma-studio-verify-")) throw new Error("Use the isolated local verification database, server and media directory.");
const db = new Pool({ connectionString: fixture.databaseURL });
const mediaIds: string[] = [], jar = new Map<string, string>();
const filenamePrefix = `dependency-${randomUUID()}-`;
const before = new Set((await db.query<{ id: string }>("SELECT id FROM studio_media")).rows.map(row => row.id));
let checks = 0;
function eq(actual: unknown, expected: unknown, message: string) { assert.deepEqual(actual, expected, message); checks++; }
function check(value: unknown, message: string) { assert(value, message); checks++; }
async function call(route: string, method = "GET", body?: unknown, anonymous = false) {
  const response = await fetch(new URL(route, origin), {
    method, redirect: "manual", signal: AbortSignal.timeout(20000),
    headers: { origin: origin.origin, cookie: anonymous ? "" : [...jar].map(([key, value]) => `${key}=${value}`).join("; "), ...(body instanceof FormData ? {} : { "content-type": "application/json" }) },
    body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body),
  });
  if (!anonymous) for (const cookie of response.headers.getSetCookie()) {
    const first = cookie.split(";")[0], separator = first.indexOf("=");
    if (/max-age=0/i.test(cookie)) jar.delete(first.slice(0, separator));
    else jar.set(first.slice(0, separator), first.slice(separator + 1));
  }
  return response;
}
function form(bytes: Buffer, filename: string, type: string, options: unknown = { padding: 0, trim: false }, purpose = "image") {
  const data = new FormData();
  data.set("file", new File([new Uint8Array(bytes)], `${filenamePrefix}${filename}`, { type }));
  data.set("purpose", purpose); data.set("options", JSON.stringify(options));
  return data;
}
async function upload(bytes: Buffer, filename: string, mime: string, options?: unknown, purpose?: string) {
  const response = await call("/api/studio/media", "POST", form(bytes, filename, mime, options, purpose));
  eq(response.status, 202, `${filename}: upload accepted`);
  const uploaded: Media = await response.json();
  check(!before.has(uploaded.id), `${filename}: only new fixture media may be cleaned up`);
  mediaIds.push(uploaded.id);
  for (let attempt = 0; attempt < 60; attempt++) {
    const state = await call(`/api/studio/media/${uploaded.id}`);
    eq(state.status, 200, `${filename}: queued image remains accessible to uploader`);
    const media: Media = await state.json();
    if (media.status === "failed") throw new Error(`${filename}: ${media.error}`);
    if (media.status === "ready") return media;
    await new Promise(resolve => setTimeout(resolve, 300));
  }
  throw new Error(`${filename}: worker did not finish image processing`);
}
async function variant(media: Media, kind: "thumb" | "display") {
  const response = await call(`/media/${media.id}/${kind}`);
  eq(response.status, 200, `${media.filename}: ${kind} is readable`);
  eq(response.headers.get("content-type"), "image/webp", `${media.filename}: ${kind} uses the processed format`);
  const bytes = Buffer.from(await response.arrayBuffer()), metadata = await sharp(bytes).metadata();
  eq([metadata.width, metadata.height], [media.variants[kind].width, media.variants[kind].height], `${media.filename}: decoded ${kind} dimensions match metadata`);
  await sharp(bytes).raw().toBuffer(); checks++;
  return { bytes, metadata };
}

try {
  eq((await call("/api/auth/sign-in/email", "POST", fixture.users.admin)).status, 200, "Administrator fixture signs in");
  for (const format of ["png", "jpeg", "webp"] as const) {
    const [red, green, blue] = randomBytes(3);
    const bytes = await sharp({ create: { width: 840, height: 280, channels: 4, background: { r: red, g: green, b: blue, alpha: format === "png" ? 0.6 : 1 } } }).toFormat(format).toBuffer();
    const media = await upload(bytes, `dependency-${randomUUID()}.${format}`, `image/${format}`);
    eq(media.mime, `image/${format}`, `${format}: server detects the actual format`);
    const display = await variant(media, "display"), thumb = await variant(media, "thumb");
    eq([display.metadata.width, display.metadata.height], [840, 280], `${format}: aspect ratio survives processing without enlargement`);
    eq([thumb.metadata.width, thumb.metadata.height], [320, 107], `${format}: thumbnail scales to the independently expected dimensions`);
    if (format === "png") eq(display.metadata.hasAlpha, true, "PNG transparency survives WebP processing");
    eq((await call(`/media/${media.id}/display`, "GET", undefined, true)).status, 404, `${format}: unpublished artwork stays private`);
  }
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><title>${randomUUID()}</title><rect width="200" height="200" fill="#0000ff"/><rect x="200" width="200" height="200" fill="#ff0000"/></svg>`);
  const cropped = await upload(svg, "dependency-crop.svg", "image/svg+xml", { padding: 0, trim: false, crop: { x: 0.5, y: 0, width: 0.5, height: 1 } }, "logo");
  const display = await variant(cropped, "display");
  eq([display.metadata.width, display.metadata.height], [200, 200], "SVG crop retains the selected square dimensions");
  const stats = await sharp(display.bytes).stats();
  check(stats.channels[0].mean > 240 && stats.channels[2].mean < 15, "Crop transforms retain selected red pixels and discard the blue region");
  const original = await call(`/media/${cropped.id}/original`);
  eq(original.status, 200, "Uploader retains access to the original for future crop adjustments");
  eq(Buffer.from(await original.arrayBuffer()), svg, "Original SVG bytes are preserved exactly");

  const invalid = [
    form(Buffer.from("<html>not an image</html>"), "false.png", "image/png"),
    form(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]), "truncated.jpg", "image/jpeg"),
    form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><script>alert(1)</script></svg>'), "active.svg", "image/svg+xml"),
    form(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><image href="https://example.invalid/private"/></svg>'), "external.svg", "image/svg+xml"),
    form(svg, "outside-crop.svg", "image/svg+xml", { crop: { x: 0.9, y: 0, width: 0.5, height: 1 } }),
  ];
  const countBefore = (await db.query("SELECT count(*)::int AS count FROM studio_media")).rows[0].count;
  for (const data of invalid) {
    const response = await call("/api/studio/media", "POST", data);
    eq(response.status, 422, "Malformed bytes, active/external SVG and invalid crop remain rejected");
    const error = await response.json(); check(typeof error.error === "string" && !/TypeError|must match pattern|libvips/i.test(error.error), "Rejected image receives readable guidance");
  }
  eq((await db.query("SELECT count(*)::int AS count FROM studio_media")).rows[0].count, countBefore, "Rejected uploads create no media records");
  console.log(`PASS: ${checks} image API checks; PNG/JPEG/WebP/SVG, worker decoding, transparency, crop pixels, privacy and rejected inputs verified with sharp ${sharp.versions.sharp}.`);
} finally {
  try {
    // Discover only this run's uploads as well: an unexpectedly accepted invalid
    // upload or a lost HTTP response must not escape fixture cleanup.
    const found = (await db.query<{ id: string }>("SELECT id FROM studio_media WHERE owner_id=$1 AND filename LIKE $2", [fixture.users.admin.id, `${filenamePrefix}%`])).rows;
    const owned = [...new Set([...mediaIds, ...found.map(row => row.id)])].filter(id => !before.has(id));
    if (owned.length) {
      let states: { id: string; status: string }[] = [];
      for (let attempt = 0; attempt < 50; attempt++) {
        states = (await db.query<{ id: string; status: string }>("SELECT id,status FROM studio_media WHERE id=ANY($1::uuid[])", [owned])).rows;
        if (states.every(row => ["ready", "failed"].includes(row.status))) break;
        await new Promise(resolve => setTimeout(resolve, 200));
      }
      const safe = states.filter(row => ["ready", "failed"].includes(row.status)).map(row => row.id);
      if (safe.length) {
        await db.query("DELETE FROM studio_audit WHERE entity_id=ANY($1::text[])", [safe]);
        await db.query("DELETE FROM studio_media WHERE id=ANY($1::uuid[])", [safe]);
        for (const id of safe) await fs.rm(path.join(fixture.dataDir, "media", id), { recursive: true, force: true });
      }
      if (safe.length !== owned.length) throw new Error("Some isolated fixture images are still processing; retained for inspection.");
    }
  } finally {
    if (jar.size) await call("/api/auth/sign-out", "POST", {}).catch(() => {});
    await db.end();
  }
}
