import test from "node:test";
import assert from "node:assert/strict";
import { entryDataSchema, normalizePromotionData, validatePublication } from "../lib/studio/validation";

const posterId = "00000000-0000-4000-8000-000000000001";
const mobileId = "00000000-0000-4000-8000-000000000002";

test("a simple poster publishes with artwork alone and remains active without dates", () => {
  const data = normalizePromotionData(entryDataSchema.parse({ promotionMode: "poster", coverMediaId: posterId }));
  assert.doesNotThrow(() => validatePublication("promotion", data));
  assert.equal(data.title, "NammaOffice poster");
  assert.equal(data.coverAlt, "NammaOffice poster");
  assert.equal(data.imageOnly, true);
  assert.equal(data.startsAt, "");
  assert.equal(data.endsAt, "");
  assert.throws(() => validatePublication("promotion", { ...data, coverMediaId: "" }));
});

test("switching a legacy promotion to poster mode removes hidden presentation and timing overrides", () => {
  const legacy = entryDataSchema.parse({
    title: "Workshop", coverAlt: "Workshop invitation", coverMediaId: posterId, mobileMediaId: mobileId,
    startsAt: "2099-01-01T00:00:00Z", endsAt: "2099-01-02T00:00:00Z", priority: 999,
    posterFrame: "landscape", posterFit: "cover", posterPositionX: 0, posterPositionY: 100,
  });
  const data = normalizePromotionData({ ...legacy, promotionMode: "poster" });
  assert.equal(data.coverMediaId, posterId);
  assert.equal(data.title, "Workshop");
  assert.equal(data.coverAlt, "Workshop invitation");
  assert.equal(data.mobileMediaId, "");
  assert.equal(data.startsAt, "");
  assert.equal(data.endsAt, "");
  assert.equal(data.priority, 0);
  assert.equal(data.posterFrame, "auto");
  assert.equal(data.posterFit, "contain");
  assert.equal(data.posterPositionX, 50);
  assert.equal(data.posterPositionY, 50);
  assert.equal(data.imageOnly, true);
  assert.equal(legacy.mobileMediaId, mobileId, "Normalization does not mutate an existing revision");
  assert.deepEqual(normalizePromotionData(data), data, "Repeated normalization is stable");
});

test("legacy revisions keep their priority, dates, alternate artwork and presentation", () => {
  const legacy = entryDataSchema.parse({
    title: "Existing campaign", coverAlt: "Existing artwork", coverMediaId: posterId,
    mobileMediaId: mobileId, startsAt: "2026-01-01T00:00:00Z", endsAt: "2026-01-31T00:00:00Z",
    priority: 25, imageOnly: false, posterFrame: "portrait", posterFit: "cover", posterPositionX: 20,
  });
  assert.equal(legacy.promotionMode, "advanced");
  assert.deepEqual(normalizePromotionData(legacy), legacy);
  assert.equal(entryDataSchema.safeParse({ promotionMode: "unknown" }).success, false);
});

test("a poster link uses an accessible label without needing a separate button field", () => {
  const data = normalizePromotionData(entryDataSchema.parse({ promotionMode: "poster", title: "Launch event", coverMediaId: posterId, ctaUrl: "https://example.test/event" }));
  assert.equal(data.coverAlt, "Launch event");
  assert.equal(data.ctaLabel, "Launch event");
  assert.equal(data.ctaUrl, "https://example.test/event");
  assert.doesNotThrow(() => validatePublication("promotion", data));
  const described = normalizePromotionData({ ...data, coverAlt: "A".repeat(250), ctaLabel: "" });
  assert.equal(described.ctaLabel.length, 60);
  assert.doesNotThrow(() => entryDataSchema.parse(described));
  assert.equal(normalizePromotionData({ ...data, ctaUrl: "" }).ctaLabel, "");
  assert.equal(entryDataSchema.safeParse({ ...data, ctaUrl: "javascript:alert(1)" }).success, false);
});
