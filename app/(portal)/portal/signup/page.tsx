import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import {portalUser} from '@/lib/portal/access';
import {portalEntryDestination} from '@/lib/portal/model';
import {ApplicationAuth} from '@/components/portal/ApplicationAuth';
export default async function Page({searchParams}:{searchParams:Promise<{returnTo?:string}>}){
 const p=await searchParams;
 if(await portalUser(await headers()))redirect(portalEntryDestination(p.returnTo));
 return <ApplicationAuth mode="signup" returnTo={p.returnTo}/>;
}
