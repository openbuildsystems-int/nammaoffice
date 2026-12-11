import { requireActor, originCheck, multipartBody, response, failure, throttle } from "@/lib/studio/access";
import { uploadResume, staffResume, resumeResponse, resumeLimit } from "@/lib/studio/opportunity-files";
import { uuid } from "@/lib/studio/validation";
type Context = { params: Promise<{ id: string }> };
export async function POST(request: Request, context: Context) {
  try {
    originCheck(request);
    const actor = await requireActor(request, { module: "opportunities" });
    const id = uuid.parse((await context.params).id);
    await throttle(`resume-upload:${actor.id}`, 20);
    const form = await multipartBody(request, resumeLimit + 64 * 1024);
    return response(await uploadResume(actor, id, form.get("file")), 201);
  } catch (error) { return failure(error); }
}
export async function GET(request: Request, context: Context) {
  try {
    const actor = await requireActor(request, { module: "opportunities" });
    const id = uuid.parse((await context.params).id), file = uuid.parse(new URL(request.url).searchParams.get("file"));
    return resumeResponse(await staffResume(actor, id, file));
  } catch (error) { return failure(error); }
}
