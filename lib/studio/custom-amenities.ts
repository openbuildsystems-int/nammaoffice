import { z } from "zod";
import { amenities } from "../data/amenities";
export const normalizeAmenityName = (name: string) => name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
export const customAmenitySchema = z.object({
  name: z.string().trim().min(2, "Use at least two characters for the amenity name.").max(80),
  description: z.string().trim().max(250).default(""),
}).strict();
export type CustomAmenity = z.infer<typeof customAmenitySchema>;
export const customAmenitiesSchema = z.array(customAmenitySchema).superRefine((items, context) => {
  const seen = new Set(amenities.map(a => normalizeAmenityName(a.name)));
  for (const [index, item] of items.entries()) {
    const key = normalizeAmenityName(item.name);
    if (seen.has(key)) context.addIssue({ code: "custom", path: [index, "name"], message: "This amenity already exists. Select it from the list instead." });
    seen.add(key);
  }
});
