import { requireActor, response, failure } from "@/lib/studio/access";
export async function GET(request: Request) {
  try { return response(await requireActor(request)); }
  catch (error) { return failure(error); }
}
