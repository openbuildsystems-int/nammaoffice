import { publishedResume, resumeResponse } from "@/lib/studio/opportunity-files";
import { uuid } from "@/lib/studio/validation";
import { failure, requireActor } from "@/lib/studio/access";
export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  try {
    const actor = await requireActor(request, {module: "opportunities"});
    const id = uuid.safeParse((await context.params).id);
    return resumeResponse(id.success ? await publishedResume(actor, id.data) : undefined);
  } catch (error) { return failure(error); }
}
