import {PortalAuthForm} from '@/components/portal/AuthForms';
export default async function Page({searchParams}:{searchParams:Promise<{token?:string;returnTo?:string;error?:string}>}){const p=await searchParams;return <PortalAuthForm mode="reset" token={p.token} returnTo={p.returnTo} linkError={p.error}/>;}
