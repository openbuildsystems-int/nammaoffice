import type {Metadata} from 'next';
import Link from 'next/link';
import {NammaOfficeMark} from '@/components/brand/NammaOfficeMark';
import {headers} from 'next/headers';
import {portalUser} from '@/lib/portal/access';
import {actorFromHeaders} from '@/lib/studio/access';
import {hasModule} from '@/lib/studio/permissions';
import {PortalHeader} from '@/components/portal/Header';
import '@/components/portal/portal.css';
export const dynamic='force-dynamic';
export const metadata:Metadata={title:'Opportunities account | NammaOffice',robots:{index:false,follow:false}};
export default async function Layout({children}:{children:React.ReactNode}){const h=await headers(),[user,staff]=await Promise.all([portalUser(h),actorFromHeaders(h)]);return <div className="job-portal"><PortalHeader user={user} canPost={!!staff&&hasModule(staff,'opportunities')}/><main>{children}</main><footer className="p-footer"><Link href="/" aria-label="NammaOffice home"><NammaOfficeMark/></Link><p>Work. Connect. Grow.</p><nav aria-label="Account footer"><Link href="/privacy-policy">Privacy</Link><Link href="/terms-conditions">Terms</Link><Link href="/admin/login">Staff sign-in</Link></nav></footer></div>;}
