import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {portalUser} from '@/lib/portal/access';
import {portalEntryDestination} from '@/lib/portal/model';
import {ApplicationAuth} from '@/components/portal/ApplicationAuth';
export default async function Page({searchParams}:{searchParams:Promise<{returnTo?:string;verified?:string;error?:string}>}){
 const p=await searchParams;
 if(await portalUser(await headers()))redirect(portalEntryDestination(p.returnTo));
 return <>{p.verified&&<p className="p-container p-narrow p-note" role="status" style={{minHeight:0,padding:20,marginTop:20}}>Email verified. Sign in to continue.</p>}<ApplicationAuth mode="login" returnTo={p.returnTo} linkError={p.error}/></>;
}
