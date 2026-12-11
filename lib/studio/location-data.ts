import { z } from "zod";
import { customAmenitiesSchema, customAmenitySchema, normalizeAmenityName } from "./custom-amenities";
import { resolveLocationAmenities } from "../location-amenities";
import { amenities } from "../data/amenities";
const text = (max: number) => z.string().trim().max(max).default("");
export const slugify = (value: string) => value.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 150).replace(/-+$/, "");
// Normalize ordinary typing differences, while still rejecting paths, URLs,
// punctuation and unsupported characters instead of silently deleting them.
export const urlSlugSchema = (max: number) => z.string().trim().toLowerCase()
  .transform(value => value.replace(/[\s_\u2010-\u2015\u2212]+/g, "-").replace(/-+/g, "-"))
  .pipe(z.string().max(max).regex(/^(?:[a-z0-9]+(?:-[a-z0-9]+)*)?$/, "Use letters, numbers and hyphens, such as trichy-centre.")).default("");
export const workspaceOptions = [
  { value: "private-cabin", label: "Private cabin" }, { value: "open-desk", label: "Open desk" },
  { value: "cubicle", label: "Cubicle" }, { value: "meeting-hall", label: "Meeting hall" },
  { value: "business-lounge", label: "Business lounge" }, { value: "managed-office", label: "Managed office" },
] as const;
export const locationDetailsSchema = z.object({
  cityName: text(100), citySlug: urlSlugSchema(150),
  address: text(1000), mapQuery: text(1000), phone: text(40),
  email: z.string().trim().email().max(254).or(z.literal("")).default(""),
  operatingHours: text(200),
  latitude: z.number().min(-90).max(90).nullable().default(null),
  longitude: z.number().min(-180).max(180).nullable().default(null),
  amenities: z.array(z.string().refine(id => amenities.some(a => a.id === id), "Choose an available amenity.")).default(amenities.map(a => a.id)),
  // Store selected custom labels with each revision so published pages retain their own selection.
  customAmenities: customAmenitiesSchema.default([]),
  amenityOverrides: z.array(customAmenitySchema.extend({ id: z.string().refine(id => amenities.some(a => a.id === id), "Choose an existing amenity to override.") })).default([]),
  workspaceTypes: z.array(z.enum(["private-cabin", "open-desk", "cubicle", "meeting-hall", "business-lounge", "managed-office"])).max(6).default([]),
  // Existing repository photography can be retained. New photos use the media library.
  existingImages: z.array(z.string().regex(/^\/images\/[a-zA-Z0-9_./~-]+$/, "Choose an existing centre image or upload a new image from the media library.").refine(value => !value.split("/").includes(".."), "Choose an existing centre image or upload a new image from the media library.")).max(50).default([]),
  nearbyLandmarks: z.array(z.string().trim().max(200)).max(30).default([]),
  nearbyFacilities: z.array(z.object({ icon: text(20), label: text(200) })).max(30).default([]),
}).strict().superRefine((data, context) => {
  const ids = new Set<string>();
  for (const [index, override] of data.amenityOverrides.entries()) {
    if (ids.has(override.id)) context.addIssue({ code: "custom", path: ["amenityOverrides", index], message: "Each amenity can have only one override." });
    ids.add(override.id);
  }
  const names = new Set<string>();
  for (const amenity of resolveLocationAmenities(data)) {
    const key = normalizeAmenityName(amenity.name);
    if (names.has(key)) context.addIssue({ code: "custom", path: ["amenityOverrides"], message: "Two selected amenities have the same name. Edit the existing amenity instead." });
    names.add(key);
  }
});
export type LocationDetails = z.infer<typeof locationDetailsSchema>;
