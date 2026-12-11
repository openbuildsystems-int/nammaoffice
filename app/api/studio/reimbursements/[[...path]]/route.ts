import { failure, originCheck, requireActor } from '@/lib/studio/access';
import { reimbursementsRequest } from '@/lib/studio/reimbursements';
export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
async function handle(request: Request, context: { params: Promise<{ path?: string[] }> }) {
  try {
    if (request.method !== 'GET') originCheck(request);
    const actor = await requireActor(request, { module: "reimbursements" });
    return await reimbursementsRequest(request, actor, (await context.params).path ?? []);
  } catch (error) { return failure(error); }
}
export { handle as GET, handle as POST, handle as PUT };
