import "./env";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
const config = JSON.parse(await fs.readFile(".local/verification.json", "utf8"));
const url = new URL(config.databaseURL);
if (!["127.0.0.1", "localhost"].includes(url.hostname) || !url.pathname.startsWith("/nammaoffice_verify_")) throw new Error("Use the isolated verification database.");
const db = new Pool({ connectionString: config.databaseURL });
let checks = 0;
function check(value: unknown, message: string) { assert(value, message); checks++; }
class Client {
  cookie = "";
  async call(path: string, method = "GET", body?: unknown) {
    const r = await fetch(config.baseURL + path, { method, headers: { cookie: this.cookie, origin: config.baseURL, "content-type": "application/json", "user-agent": "Googlebot" }, body: body === undefined ? undefined : JSON.stringify(body), redirect: "manual" });
    const cookies = r.headers.getSetCookie(); if (cookies.length) this.cookie = cookies.map(c => c.split(";")[0]).join("; ");
    const text = await r.text(); let data; try { data = JSON.parse(text); } catch { data = text; }
    return { status: r.status, data, headers: r.headers };
  }
}
const member = new Client(), member2 = new Client(), reader = new Client();
async function save(data: unknown, id = randomUUID(), version = 0) {
  const r = await member.call("/api/studio/entries", "POST", { id, kind: "location", version, data });
  check(r.status === 200, `Save location: ${JSON.stringify(r.data)}`); return r.data;
}
async function action(entry: { id: string; version: number }, action: string) {
  const r = await member.call(`/api/studio/entries/${entry.id}`, "PATCH", { version: entry.version, action });
  check(r.status === 200, `${action}: ${JSON.stringify(r.data)}`); return r.data;
}
try {
  await db.query('DELETE FROM "rateLimit"');
  check((await member.call("/api/auth/sign-in/email", "POST", config.users.member)).status === 200, "Member login");
  check((await member2.call("/api/auth/sign-in/email", "POST", config.users.member2)).status === 200, "Second member login");
  check((await member2.call("/api/studio/entries?kind=location")).status === 200, "Every member can list locations");
  const list = await member.call("/api/studio/entries?kind=location");
  check(list.data.total === 10, "All ten existing centres imported");
  const original = list.data.items.find((e: { draft: { slug: string } }) => e.draft.slug === "fairlands");
  const data = { ...original.draft, title: "Verification centre", slug: "verification-centre", location: { ...original.draft.location, cityName: "Coimbatore", citySlug: "coimbatore", address: "123 Verification Road, Coimbatore", customAmenities: [{ name: "EV charging", description: "Two charging points" }], mapQuery: "", latitude: null, longitude: null } };
  let entry = await save(data);
  check((await reader.call("/locations/coimbatore/verification-centre")).status === 404, "Draft centre is private");
  entry = await action(entry, "publish");
  for (const path of ["/locations", "/locations/coimbatore", "/", "/sitemap.xml"]) check(String((await reader.call(path)).data).includes("coimbatore"), `New city appears at ${path}`);
  const publicPage = await reader.call("/locations/coimbatore/verification-centre");
  check(publicPage.status === 200 && publicPage.data.includes(data.location.address), "New centre address is public");
  check(publicPage.data.includes("EV charging") && publicPage.data.includes("High-Speed Wi-Fi"), "Centre renders its selected shared and custom amenities");
  const duplicateAmenity = await member.call("/api/studio/entries", "POST", { id: randomUUID(), kind: "location", version: 0, data: { ...data, slug: "duplicate-amenities", location: { ...data.location, customAmenities: [{ name: "EV charging" }, { name: "ev   charging" }] } } });
  check(duplicateAmenity.status === 422, "Duplicate custom amenities rejected by the API");
  check(publicPage.data.includes('"@type":"LocalBusiness"'), "Centre has LocalBusiness schema");
  const publishedTime = entry.last_published_at;
  entry = await save({ ...entry.draft, location: { ...entry.draft.location, address: "456 Private Address", customAmenities: [{ name: "Prayer room", description: "A quiet space" }] } }, entry.id, entry.version);
  check(!String((await reader.call("/locations/coimbatore/verification-centre")).data).includes("Prayer room"), "Draft custom amenities remain private");
  check(entry.last_published_at === publishedTime, "Draft saves do not change public modification time");
  check(!String((await reader.call("/locations/coimbatore/verification-centre")).data).includes("456 Private Address"), "Address draft is private in rendered page and JSON-LD");
  const stale = await member.call("/api/studio/entries", "POST", { id: entry.id, kind: "location", version: entry.version - 1, data: entry.draft });
  check(stale.status === 409, "Concurrent stale edits are rejected");
  entry = await action(entry, "publish");
  check(String((await reader.call("/locations/coimbatore/verification-centre")).data).includes("456 Private Address"), "Publishing updates address");
  check(String((await reader.call("/locations/coimbatore/verification-centre")).data).includes("Prayer room"), "Republishing makes the selected custom amenities public");
  entry = await save({ ...entry.draft, slug: "updated-centre", location: { ...entry.draft.location, cityName: "Madurai", citySlug: "madurai" } }, entry.id, entry.version);
  entry = await action(entry, "publish");
  const redirect = await reader.call("/locations/coimbatore/verification-centre");
  check(redirect.status === 308 && redirect.headers.get("location") === "/locations/madurai/updated-centre", "Old city/centre URL redirects to published replacement");
  const duplicate = await member.call("/api/studio/entries", "POST", { id: randomUUID(), kind: "location", version: 0, data });
  check(duplicate.status === 409, "Historical location URL cannot be stolen");
  let sameSlug = await save({ ...data, location: { ...data.location, cityName: "Chennai", citySlug: "chennai" } });
  sameSlug = await action(sameSlug, "publish");
  check((await reader.call("/locations/chennai/verification-centre")).status === 200, "Same centre slug allowed in a different city");
  await action(sameSlug, "trash");
  entry = await action(entry, "archive");
  check((await reader.call("/locations/madurai/updated-centre")).status === 404, "Archived centre disappears");
  check(!String((await reader.call("/sitemap.xml")).data).includes("/locations/madurai"), "Empty city and archived centre removed from sitemap");
  entry = await action(entry, "publish");
  check((await reader.call("/locations/madurai/updated-centre")).status === 200, "Republishing restores the centre");
  await action(entry, "trash");
  const invalid = await save({ ...data, slug: "missing-address", location: { ...data.location, address: "" } });
  check((await member.call(`/api/studio/entries/${invalid.id}`, "PATCH", { action: "publish", version: invalid.version })).status === 422, "Incomplete centre cannot publish");
  check((await reader.call("/resources")).status === 404, "Unused Resources overview removed");
  check(!String((await reader.call("/sitemap.xml")).data).includes("/resources"), "Removed overview absent from sitemap");
  check((await reader.call("/blogs?page=9999")).status === 404, "Out-of-range article pagination returns 404");
  console.log(`PASS: ${checks} location and SEO HTTP checks.`);
  await fs.writeFile(".local/location-verification.json", JSON.stringify({ checks, passed: true }));
} finally { await db.end(); }
