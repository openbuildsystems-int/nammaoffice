import { Login } from "@/components/studio/Login";
import { googleSignInEnabled } from "@/lib/studio/identity";
import { safeAdminReturnTo } from "@/lib/studio/safe-return";
export const dynamic="force-dynamic";
export default async function Page({searchParams}:{searchParams:Promise<{error?:string;returnTo?:string|string[]}>}){const {error,returnTo}=await searchParams;return <Login googleEnabled={googleSignInEnabled()} oauthError={Boolean(error)} returnTo={safeAdminReturnTo(returnTo)}/>;}
