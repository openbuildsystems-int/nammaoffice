import test from "node:test";
import assert from "node:assert/strict";
import { proposalConfigFromDirectory } from "../lib/studio/proposal-location-directory";
import { entryDataSchema } from "../lib/studio/validation";
import { amenities } from "../lib/data/amenities";

test("location import retains time-only hours and deduplicates legacy amenities", () => {
  const data = entryDataSchema.parse({ title: "Centre", location: { cityName: "Salem", address: "Published address, Salem", operatingHours: "9:00 AM – 6:00 PM", amenities: [amenities[0].id, amenities[0].id] } });
  const config = proposalConfigFromDirectory(data);
  assert.equal(config.operations.hours, "9:00 AM – 6:00 PM");
  assert.equal(config.operations.days, "See published centre hours");
  assert.deepEqual(config.amenities, [amenities[0].name]);
});

test("location import separates a published day prefix without changing hours", () => {
  const data = entryDataSchema.parse({ title: "Centre", location: { cityName: "Salem", address: "Published address, Salem", operatingHours: "Mon–Sat: 8:00 AM – 9:00 PM" } });
  const config = proposalConfigFromDirectory(data);
  assert.equal(config.operations.days, "Mon–Sat");
  assert.equal(config.operations.hours, "8:00 AM – 9:00 PM");
  assert.equal(config.operations.summary, data.location.operatingHours);
});

test("location imports retain every shared amenity beyond the former selection limits", () => {
  const customAmenities = Array.from({ length: 501 }, (_, i) => ({ name: `Site service ${i}` }));
  const data = entryDataSchema.parse({ title: "Centre", location: {
    cityName: "Salem", address: "Published address, Salem", operatingHours: "9 AM to 6 PM", amenities: [], customAmenities,
  } });
  const config = proposalConfigFromDirectory(data);
  assert.deepEqual(config.amenities, customAmenities.map(a => a.name));
});
