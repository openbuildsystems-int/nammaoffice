import { safeAdminReturnTo } from "@/lib/studio/safe-return";
import { PasswordReset } from "@/components/studio/Login";
export default async function Page({searchParams}:{searchParams:Promise<{token?:string;error?:string;returnTo?:string|string[]}>}){const p=await searchParams;return <PasswordReset token={p.token} error={p.error} returnTo={safeAdminReturnTo(p.returnTo)}/>;}
