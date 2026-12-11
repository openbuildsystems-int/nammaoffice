import { allowedStaffEmail, googleSignInEnabled } from "@/lib/studio/identity";
import { auth } from "@/lib/studio/auth";
import { toNextJsHandler } from "better-auth/next-js";
import { response } from "@/lib/studio/access";
import { authenticationJSON, authenticationPost } from "@/lib/studio/auth-response";
import { query } from "@/lib/studio/db";
import { clearLinks, passwordChanged } from "@/lib/studio/staff-mail";
const handlers=toNextJsHandler(auth);
const allowed=new Set(["sign-in/email","sign-out","get-session","request-password-reset","reset-password","change-password","list-sessions","revoke-session","revoke-other-sessions"]);
// A link must not set a password for an account that was disabled or is no longer approved.
async function linkRefused(bytes:Buffer){
  const token=authenticationJSON(bytes).token;
  if(typeof token!=="string")return false;
  const [owner]=await query<{id:string;email:string;disabled:boolean}>('SELECT u.id,u.email,u.disabled FROM verification v JOIN "user" u ON u.id=v.value WHERE v.identifier=$1',[`reset-password:${token}`]);
  if(!owner||!owner.disabled&&allowedStaffEmail(owner.email))return false;
  await clearLinks(owner.id);return true;
}
async function handle(request:Request){
  const route=new URL(request.url).pathname.replace(/^\/api\/auth\//,"");
  const resetCallback=request.method==="GET" && /^reset-password\/[A-Za-z0-9_-]{16,256}$/.test(route);
  const googleRoute=googleSignInEnabled() && (route==="sign-in/social" && request.method==="POST" || route==="callback/google" && request.method==="GET");
  if(!allowed.has(route) && !resetCallback && !googleRoute)return response({error:"This authentication endpoint is not available."},404);
  if(request.method==="POST"){
    return authenticationPost(request,async bytes=>{if(route==="sign-in/social"){const input=authenticationJSON(bytes);if(input.provider!=="google" || input.idToken || input.additionalParams)return response({error:"Use the Google sign-in button.",message:"Use the Google sign-in button."},400);}
      if(route==="reset-password"&&await linkRefused(bytes))return response({code:"INVALID_TOKEN",message:"This link is no longer valid."},400);
      const changer=route==="change-password"?(await auth.api.getSession({headers:request.headers}).catch(()=>null))?.user.id:undefined;
      const result=await handlers.POST(new Request(request.url,{method:"POST",headers:request.headers,body:bytes}));
      if(changer&&result.ok)await passwordChanged(changer);
      return result;});
  }
  return handlers.GET(request);
}
export const GET=handle;
export const POST=handle;
