import Link from 'next/link';
import {requirePortalPage} from '@/lib/portal/access';
import {bootstrap} from '@/lib/portal/store';
import {HiringWorkspace} from '@/components/portal/Hiring';
export default async function Page({searchParams}:{searchParams:Promise<{company?:string;application?:string}>}){
 const p=await searchParams,params=new URLSearchParams();if(p.company)params.set('company',p.company);if(p.application)params.set('application',p.application);
 const user=await requirePortalPage('/portal/hiring'+(params.size?'?'+params:''));
 if(!user.hasPostings)return <div className="p-container p-narrow"><h1>Posting requires approval.</h1><p className="p-intro">NammaOffice admins and individuals granted Opportunities access can post. Use your approved posting account to continue.</p><div className="p-actions"><Link className="p-button primary" href="/admin/opportunities">Open posting workspace</Link><Link className="p-button" href="/opportunities">Browse jobs</Link></div></div>;
 return <div className="p-container"><HiringWorkspace initial={await bootstrap({type:'portal',user})} initialCompany={p.company} initialApplication={p.application}/></div>;
}
