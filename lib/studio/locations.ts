import "server-only";
import { cache } from "react";
import { publicEntries, publicEntry } from "./public";
import { buildDirectory, locationFromData } from "./location-directory";
export const getLocationDirectory = cache(async () => buildDirectory(await publicEntries("location", 10000)));
export const getCity = async (slug: string) => (await getLocationDirectory()).cities.find(c => c.slug === slug);
export const getLocationsByCity = async (slug: string) => (await getLocationDirectory()).locations.filter(l => l.city === slug);
export const getLocation = cache(async (slug: string, city: string) => {
  const entry = await publicEntry("location", `${city}/${slug}`);
  return entry ? locationFromData(entry.data) : undefined;
});
