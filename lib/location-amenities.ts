import { amenities } from "./data/amenities";
import type { Amenity } from "./types";
export type AmenityOverride = { id: string; name: string; description: string };
export type AmenitySelection = { amenities: string[]; amenityOverrides?: AmenityOverride[]; customAmenities?: { name: string; description: string }[] };
export function resolveLocationAmenities(location: AmenitySelection): Amenity[] {
  const overrides = new Map((location.amenityOverrides || []).map(a => [a.id, a]));
  return [
    ...amenities.filter(a => location.amenities.includes(a.id)).map(a => ({ ...a, ...overrides.get(a.id) })),
    ...(location.customAmenities || []).map((a, index) => ({ ...a, id: `custom-${index}`, icon: "" })),
  ];
}
