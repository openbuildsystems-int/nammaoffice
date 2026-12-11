import {toNextJsHandler} from 'better-auth/next-js';
import {createHash} from 'node:crypto';
import {portalAuth} from '@/lib/portal/auth';
import {authenticationPost,authenticationJSON} from '@/lib/studio/auth-response';
import {response,originCheck,throttle} from '@/lib/studio/access';
const handlers=toNextJsHandler(portalAuth);
const allowed=new Set(['sign-up/email','sign-in/email','sign-out','get-session','send-verification-email','verify-email','request-password-reset','reset-password','change-password','list-sessions','revoke-session','revoke-other-sessions']);
async function handle(request:Request){
 const route=new URL(request.url).pathname.replace(/^\/api\/portal-auth\//,'');
 if(!allowed.has(route)&&!(request.method==='GET'&&/^reset-password\/[A-Za-z0-9_-]{16,256}$/.test(route)))return response({error:'Endpoint not available.'},404);
 if(request.method==='POST')return authenticationPost(request,async bytes=>{
  originCheck(request);const data=authenticationJSON(bytes);
  if(typeof data.email==='string'&&['sign-up/email','send-verification-email','request-password-reset'].includes(route))await throttle('portal-auth:'+route+':'+createHash('sha256').update(data.email.trim().toLowerCase()).digest('hex'),5,900);
  return handlers.POST(new Request(request.url,{method:'POST',headers:request.headers,body:bytes}));
 });
 return handlers.GET(request);
}
export const GET=handle;export const POST=handle;
