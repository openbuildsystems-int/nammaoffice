import { requireActor, response, failure } from "@/lib/studio/access";
import { studioStatus } from "@/lib/studio/status";
export async function GET(request: Request) {
  try { return response(await studioStatus(await requireActor(request))); }
  catch (error) { return failure(error); }
}
