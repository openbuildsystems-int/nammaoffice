import assert from "node:assert/strict";
import { test } from "node:test";
import { mkdtemp, readFile, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { readClientsStrict, saveLogo, removeLogo } from "../lib/admin/store";
import { GET } from "../app/media/clients/[filename]/route";

test("concurrent saves persist every client and serve immutable artwork", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "namma-client-store-"));
  process.env.CLIENT_DATA_DIR = dir;
  try {
    await writeFile(path.join(dir, "manifest.json"), "[]");
    const entries = await Promise.all(Array.from({ length: 8 }, (_, i) => saveLogo({ id: `client-${i}`, name: `Client ${i}`, logo: "", w: 100, h: 80 }, Buffer.from(`image-${i}`))));
    assert.equal((await readClientsStrict()).length, 8);
    for (let i = 0; i < entries.length; i++) {
      const filename = path.basename(entries[i].logo);
      const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ filename }) });
      assert.equal(response.status, 200);
      assert.match(response.headers.get("cache-control")!, /immutable/);
      assert.equal(await response.text(), `image-${i}`);
    }
    const replacement = await saveLogo({ ...entries[0], name: "Changed" }, Buffer.from("new artwork"));
    assert.notEqual(replacement.logo, entries[0].logo);
    assert.equal((await readClientsStrict()).length, 8);
    assert.equal(await removeLogo(entries[1].id), true);
    assert.equal((await readClientsStrict()).length, 7);
    assert.equal(await removeLogo(entries[1].id), false);
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("a corrupt manifest cannot be silently overwritten", async () => {
  const dir = await mkdtemp(path.join(tmpdir(), "namma-client-store-"));
  process.env.CLIENT_DATA_DIR = dir;
  try {
    await writeFile(path.join(dir, "manifest.json"), "broken data");
    await assert.rejects(saveLogo({ id: "client", name: "Client", logo: "", w: 100, h: 80 }, Buffer.from("image")));
    assert.equal(await readFile(path.join(dir, "manifest.json"), "utf8"), "broken data");
  } finally { await rm(dir, { recursive: true, force: true }); }
});

test("public media cannot access manifests, originals or parent paths", async () => {
  for (const filename of ["../manifest.json", "manifest.json", "originals/test.svg", "image.svg", "%2e%2e%2fsecret.webp"]) {
    const response = await GET(new Request("http://localhost"), { params: Promise.resolve({ filename }) });
    assert.equal(response.status, 404);
  }
});
