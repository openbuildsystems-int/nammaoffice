import type { City, Location } from "../types";
import type { EntryData } from "./validation";
import { cities as writtenCities } from "../data/locations";
export type LocationDirectory = { cities: City[]; locations: Location[] };
export function locationFromData(d: EntryData): Location {
  const l = d.location;
  return {
    slug: d.slug, name: d.title, city: l.citySlug, cityName: l.cityName, address: l.address, phone: l.phone, email: l.email,
    mapQuery: l.mapQuery || (l.latitude !== null && l.longitude !== null ? `${l.latitude},${l.longitude}` : l.address), operatingHours: l.operatingHours,
    coordinates: l.latitude !== null && l.longitude !== null ? { lat: l.latitude, lng: l.longitude } : null,
    description: d.excerpt, amenities: l.amenities, customAmenities: l.customAmenities, amenityOverrides: l.amenityOverrides, workspaceTypes: l.workspaceTypes,
    images: [...d.gallery.map(id => `/media/${id}/display`), ...l.existingImages],
    nearbyLandmarks: l.nearbyLandmarks, nearbyFacilities: l.nearbyFacilities,
    seoTitle: d.seoTitle || `${d.title}, ${l.cityName} | NammaOffice`,
    seoDescription: d.seoDescription || d.excerpt.slice(0,170),
  };
}
export function buildDirectory(entries: { data: EntryData }[]): LocationDirectory {
  const locations = entries.map(e => locationFromData(e.data));
  const groups = new Map<string, City>();
  for (const { data: d } of entries) {
    const l = d.location;
    if (groups.has(l.citySlug)) continue;
    const count = locations.filter(location => location.city === l.citySlug).length;
    const image = locations.find(location => location.city === l.citySlug)?.images[0] || "";
    // The original cities keep their written page copy; cities added in the Studio get generated copy.
    const written = writtenCities.find(city => city.slug === l.citySlug);
    if (written) { groups.set(l.citySlug, { ...written, name: l.cityName, centreCount: count, image: written.image || image }); continue; }
    const description = `Explore ${count} NammaOffice ${count === 1 ? "centre" : "centres"} in ${l.cityName}. Find a workspace that suits your team, compare amenities and get directions to your nearest centre.`;
    groups.set(l.citySlug, { slug: l.citySlug, name: l.cityName, centreCount: count, tagline: "Your workspace. Your city. Your community.", description, seoContent: description,
      image, seoTitle: `Coworking Space in ${l.cityName} | NammaOffice`, seoDescription: description.slice(0,170) });
  }
  return { locations, cities: [...groups.values()] };
}
