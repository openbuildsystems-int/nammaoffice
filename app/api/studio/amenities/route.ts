import { z } from "zod";
import { requireActor, lockActor, originCheck, jsonBody, response, failure, throttle } from "@/lib/studio/access";
import { transaction } from "@/lib/studio/db";
import { addAmenities, readAmenities, requireAmenityAccess } from "@/lib/studio/amenities";

export async function GET(request: Request) {
  try {
    const actor = await requireActor(request);
    return response(await transaction(async db => {
      requireAmenityAccess(await lockActor(db, actor));
      return { amenities: await readAmenities(db) };
    }));
  } catch (error) { return failure(error); }
}
export async function POST(request: Request) {
  try {
    originCheck(request);
    const actor = await requireActor(request);
    requireAmenityAccess(actor);
    await throttle(`amenity-add:${actor.id}`, 40);
    const { label } = z.object({ label: z.string().trim().min(2).max(80) }).strict().parse(await jsonBody(request));
    return response(await transaction(async db => {
      const current = await lockActor(db, actor); requireAmenityAccess(current);
      return { amenities: await addAmenities(db, [label], current) };
    }));
  } catch (error) { return failure(error); }
}
