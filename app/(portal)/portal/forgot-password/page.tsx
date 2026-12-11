import {PortalAuthForm} from '@/components/portal/AuthForms';
export default async function Page({searchParams}:{searchParams:Promise<{returnTo?:string}>}){return <PortalAuthForm mode="forgot" returnTo={(await searchParams).returnTo}/>;}
