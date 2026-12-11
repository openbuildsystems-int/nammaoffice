import {requirePortalPage} from '@/lib/portal/access';
import {getProfile} from '@/lib/portal/store';
import {ProfileEditor} from '@/components/portal/Profile';
export default async function Page({searchParams}:{searchParams:Promise<{returnTo?:string}>}){const p=await searchParams,user=await requirePortalPage('/portal/profile'+(p.returnTo?'?returnTo='+encodeURIComponent(p.returnTo):''));return <ProfileEditor user={user} initial={await getProfile(user.id)} returnTo={p.returnTo}/>;}
