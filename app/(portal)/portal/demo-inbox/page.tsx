import {notFound} from 'next/navigation';
import {requirePortalPage} from '@/lib/portal/access';
import {isPortalDemoEmail} from '@/lib/portal/demo';
import {DemoInbox} from '@/components/portal/DemoInbox';
export default async function Page(){const user=await requirePortalPage('/portal/demo-inbox');if(!isPortalDemoEmail(user.email))notFound();return <div className="p-container p-narrow"><DemoInbox/></div>;}
