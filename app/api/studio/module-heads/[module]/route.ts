import { failure, jsonBody, originCheck, requireActor, response, throttle } from "@/lib/studio/access";
import { getModuleHeads, moduleSchema, saveModuleHeads } from "@/lib/studio/module-heads";
import { z } from "zod";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
type Context = { params: Promise<{ module: string }> };
export async function GET(request: Request, context: Context) {
  try {
    const actor = await requireActor(request, { admin: true });
    const { module } = z.object({ module: moduleSchema }).parse(await context.params);
    return response(await getModuleHeads(actor, module));
  } catch (error) { return failure(error); }
}
export async function PUT(request: Request, context: Context) {
  try {
    originCheck(request);
    const actor = await requireActor(request, { admin: true });
    await throttle(`module-heads:${actor.id}`, 30);
    const { module } = z.object({ module: moduleSchema }).parse(await context.params);
    return response(await saveModuleHeads(actor, module, await jsonBody(request)));
  } catch (error) { return failure(error); }
}
