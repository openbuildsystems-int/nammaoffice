'use client';
import Link from 'next/link';
import {usePathname,useRouter} from 'next/navigation';
import {useState} from 'react';
import {api} from './shared';
import {NammaOfficeMark} from '@/components/brand/NammaOfficeMark';
import {isPortalDemoEmail} from '@/lib/portal/demo';
export function PortalHeader({user,canPost=false}:{user:{name:string;email:string;hasPostings?:boolean}|null;canPost?:boolean}){
 const router=useRouter(),path=usePathname(),[error,setError]=useState('');
 return <header className="p-header"><div className="p-header-inner"><Link className="p-brand" href="/opportunities" aria-label="NammaOffice Opportunities"><NammaOfficeMark light priority/><small>Opportunities</small></Link><nav className="p-nav" aria-label="Opportunities account"><Link href="/opportunities">Browse jobs</Link>{canPost&&<Link href="/admin/opportunities">Posting workspace</Link>}{user?<>{[['/portal/profile','My profile'],['/portal/applications','My applications'],...(user.hasPostings?[['/portal/hiring','My past postings']]:[]),['/portal/security','Account'],...(isPortalDemoEmail(user.email)?[['/portal/demo-inbox','Demo inbox']]:[])].map(([href,label])=><Link key={href} href={href} aria-current={path===href?'page':undefined}>{label}</Link>)}<button className="p-button" onClick={async()=>{try{await api('/api/portal-auth/sign-out','POST',{});router.push('/opportunities');router.refresh();}catch(e){setError((e as Error).message);}}}>Sign out</button></>:<><Link href="/portal/login">Applicant sign in</Link><Link className="p-button primary" href="/portal/signup">Create account</Link></>}</nav>{error&&<p role="alert">{error}</p>}</div>{user&&isPortalDemoEmail(user.email)&&<div className="p-demo-session">Demo account <span>{user.email}</span></div>}</header>;
}
