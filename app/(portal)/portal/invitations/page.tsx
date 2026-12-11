import {requirePortalPage} from '@/lib/portal/access';
import {Invitation} from '@/components/portal/Invitation';
export default async function Page({searchParams}:{searchParams:Promise<{token?:string}>}){const p=await searchParams;await requirePortalPage('/portal/invitations?token='+encodeURIComponent(p.token||''));return <Invitation token={p.token||''}/>;}
