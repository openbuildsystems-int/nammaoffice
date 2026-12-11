import {headers} from 'next/headers';
import {actorFromHeaders} from '@/lib/studio/access';
import {hasModule} from '@/lib/studio/permissions';
import {portalEntryDestination} from '@/lib/portal/model';
import {publicJob} from '@/lib/portal/store';
import {PortalAuthForm} from './AuthForms';

/** Keep the chosen job and the existing posting session visible during applicant sign-in. */
export async function ApplicationAuth({mode,returnTo,linkError}:{mode:'login'|'signup';returnTo?:string;linkError?:string}) {
 const destination=portalEntryDestination(returnTo);
 const match=/^\/portal\/apply\/([^/?#]+)(?:[?#]|$)/.exec(destination);
 let slug='';
 try{slug=match?decodeURIComponent(match[1]):'';}catch{/* Malformed return paths have no job context. */}
 const [job,staff]=await Promise.all([slug?publicJob(slug):null,actorFromHeaders(await headers())]);
 return <PortalAuthForm mode={mode} returnTo={destination} linkError={linkError}
  application={job?{title:job.published.title,companyName:job.company_name,slug:job.slug,isDemo:job.is_demo}:undefined}
  postingEmail={staff&&hasModule(staff,'opportunities')?staff.email:undefined}/>;
}
