import { requireActor, originCheck, failure } from "@/lib/studio/access";
import { proposalsRequest } from "@/lib/studio/proposals";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
async function handle(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  try {
    if (request.method !== "GET") originCheck(request);
    const actor = await requireActor(request, { module: "proposals" });
    return await proposalsRequest(request, actor, (await context.params).path || []);
  } catch (error) { return failure(error); }
}
export { handle as GET, handle as POST, handle as PUT, handle as PATCH, handle as DELETE };
