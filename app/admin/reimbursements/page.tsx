import { requirePage } from '@/lib/studio/access';
import { safeAdminReturnTo } from '@/lib/studio/safe-return';
import { Shell } from '@/components/studio/Shell';
import { Reimbursements } from '@/components/studio/reimbursements/Reimbursements';
export const dynamic = 'force-dynamic';
export default async function Page({ searchParams }: { searchParams: Promise<{ request?: string | string[] }> }) {
  const params = await searchParams;
  const returnTo = safeAdminReturnTo(`/admin/reimbursements?request=${typeof params.request === 'string' ? params.request : ''}`);
  const actor = await requirePage({ module: "reimbursements", returnTo });
  return <Shell actor={actor}><Reimbursements actor={actor} initialId={typeof params.request === 'string' ? params.request : undefined} /></Shell>;
}
