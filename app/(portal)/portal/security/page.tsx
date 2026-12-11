import {requirePortalPage} from '@/lib/portal/access';
import {PortalSecurity} from '@/components/portal/AuthForms';
export default async function Page(){await requirePortalPage('/portal/security');return <PortalSecurity/>;}
