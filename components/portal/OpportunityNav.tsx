import Link from 'next/link';
import {headers} from 'next/headers';
import {portalUser} from '@/lib/portal/access';
import {actorFromHeaders} from '@/lib/studio/access';
import {hasModule} from '@/lib/studio/permissions';
import {UserRound} from 'lucide-react';

/** Candidate details are available through private applications, never a public directory. */
export async function OpportunityNav({active}:{active?:'jobs'|'talent'}) {
  const h=await headers(),[applicant,staff]=await Promise.all([portalUser(h),actorFromHeaders(h)]);
  const postingOnly=!applicant&&!!staff&&hasModule(staff,'opportunities');
  return <div className="p-directory-bar">
    <nav className="p-tabs" aria-label="Opportunity directories">
      <Link href="/opportunities" aria-current={active==='jobs'?'page':undefined}>Browse jobs</Link>
      <Link href="/admin/opportunities">Post a job</Link>
    </nav>
    <Link className="p-button p-profile-entry" href={postingOnly?'/admin/opportunities':'/portal/profile'}>
      <UserRound size={17} aria-hidden="true"/> {postingOnly?'Posting workspace':'My profile'}
    </Link>
  </div>;
}
