import { test } from "node:test";
import assert from "node:assert/strict";
import matrix from "../data/proposal-requirements-matrix.json";
import { addonInput } from "../lib/studio/proposal-addons";

test("requirement matrix preserves unavailable services and keeps ambiguous rates unconfigured", () => {
  assert.equal(matrix.locations.length, 7);
  assert.equal(new Set(matrix.addons.map(a => a.name.toLowerCase())).size, matrix.addons.length);
  for (const a of matrix.addons) {
    assert.equal(a.default_price, null);
    assert.ok(addonInput.safeParse({ name: a.name, category: a.category, description: a.description, unit_label: a.unit_label, billing_period: a.billing_period, default_price: a.default_price }).success, a.name);
  }
  for (const location of matrix.locations) {
    for (const name of location.addons) assert.ok(matrix.addons.some(a => a.name === name), `${location.name}: ${name}`);
    for (const note of Object.values(location.amenity_notes)) {
      assert.ok(note && note.length <= 1000);
      assert.notEqual(note.trim().toUpperCase(), "NA");
    }
    assert.ok(!location.amenities.includes("IT / Network"));
    assert.ok(!location.addons.some(name => /branding/i.test(name)));
  }
  assert.ok(!matrix.locations.find(l => l.name === "Trichy Asha Grand")!.amenities.includes("Meeting Rooms"));
  const erode = matrix.locations.find(l => l.name === "Erode")!;
  assert.ok(erode.addons.includes("Boardroom hire (Erode)"));
  assert.ok(!erode.amenity_notes["Meeting Rooms"]?.includes("1500"));
  assert.ok(matrix.addons.find(a => a.name === "Boardroom hire (Erode)")?.pricing_note?.includes("GST"));
  assert.equal(matrix.addons.find(a => a.name === "Internal cameras")?.description, "");
  // Balaji's DG row actually lists UPS extras in D4. Keep the supplied
  // availability rather than inferring DG extras from the category heading.
  const balaji = matrix.locations.find(l => l.name === "Balaji Tower")!;
  assert.ok(balaji.amenities.includes("DG Backup"));
  assert.ok(balaji.addons.includes("Dedicated UPS"));
  assert.ok(!balaji.addons.some(name => /\bDG\b/.test(name)));
});
