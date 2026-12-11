import {requirePortalPage} from '@/lib/portal/access';
import {Applications} from '@/components/portal/Applications';
import {idSchema} from '@/lib/portal/store';
export default async function Page({searchParams}:{searchParams:Promise<{application?:string}>}){const p=await searchParams;await requirePortalPage('/portal/applications'+(p.application?'?application='+encodeURIComponent(p.application):''));return <div className="p-container"><p className="p-eyebrow">Job seeker workspace</p><Applications own initialId={idSchema.safeParse(p.application).success?p.application:undefined}/></div>;}
