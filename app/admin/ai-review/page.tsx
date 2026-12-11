import { requirePage } from '@/lib/studio/access';
import { safeAdminReturnTo } from '@/lib/studio/safe-return';
import { Shell } from '@/components/studio/Shell';
import { AIReview } from '@/components/studio/ai-review/AIReview';
export const dynamic = 'force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{review?:string|string[]}>}) {
  const params=await searchParams, initialId=typeof params.review==='string'?params.review:undefined;
  const actor=await requirePage({module:"ai_review",returnTo:safeAdminReturnTo(`/admin/ai-review?review=${initialId??''}`)});
  return <Shell actor={actor}><AIReview actor={actor} initialId={initialId}/></Shell>;
}
