import {redirect} from 'next/navigation';
import {requirePage} from '@/lib/studio/access';
import {Shell} from '@/components/studio/Shell';
import {bootstrap,idSchema} from '@/lib/portal/store';
import {PortalAdmin} from '@/components/portal/Admin';
import '@/components/portal/portal.css';
export const dynamic='force-dynamic';
export default async function Page({searchParams}:{searchParams:Promise<{edit?:string;new?:string;application?:string}>}){const p=await searchParams,actor=await requirePage({module:'opportunities',returnTo:'/admin/opportunities'+(p.application?'?application='+p.application:'')});if(p.edit||p.new){const q=new URLSearchParams();if(p.edit)q.set('edit',p.edit);if(p.new)q.set('new',p.new);redirect('/admin/opportunities/talent?'+q);}return <Shell actor={actor}><PortalAdmin initial={await bootstrap({type:'staff',user:actor})} initialApplication={idSchema.safeParse(p.application).success?p.application:undefined}/></Shell>;}
