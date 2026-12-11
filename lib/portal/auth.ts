import {createHmac} from 'node:crypto';
import {betterAuth} from 'better-auth';
import {APIError} from 'better-auth/api';
import {queueAfterTransactionHook} from '@better-auth/core/context';
import {pool,query} from '../studio/db';
import {baseURL,trustedOrigins} from '../studio/config';
import {MIN_PASSWORD_LENGTH,MAX_PASSWORD_LENGTH} from '../studio/password-policy';
import {queuePortalMail} from './mail';

export const portalAuth=betterAuth({
 appName:'NammaOffice Opportunities',baseURL:baseURL(),basePath:'/api/portal-auth',database:pool,trustedOrigins:trustedOrigins(),
 secret:process.env.BETTER_AUTH_SECRET?createHmac('sha256',process.env.BETTER_AUTH_SECRET).update('nammaoffice-public-portal-v1').digest('hex'):undefined,
 user:{modelName:'portal_user',additionalFields:{disabled:{type:'boolean',defaultValue:false,input:false}}},
 account:{modelName:'portal_account',accountLinking:{enabled:false}},verification:{modelName:'portal_verification'},
 session:{modelName:'portal_session',expiresIn:60*60*24*7,updateAge:1800,cookieCache:{enabled:false}},
 emailAndPassword:{enabled:true,autoSignIn:false,requireEmailVerification:true,minPasswordLength:MIN_PASSWORD_LENGTH,maxPasswordLength:MAX_PASSWORD_LENGTH,revokeSessionsOnPasswordReset:true,
  sendResetPassword:async({user,url,token})=>{const [current]=await query<{disabled:boolean}>('SELECT disabled FROM portal_user WHERE id=$1',[user.id]);if(current&&!current.disabled)await queuePortalMail({key:'reset:'+token,email:user.email,userId:user.id,kind:'reset',subject:'Reset your Opportunities password',message:'Use this link to choose a new password. It expires in one hour.',path:url,hours:1});},
 },
 emailVerification:{sendOnSignUp:true,sendOnSignIn:false,autoSignInAfterVerification:false,expiresIn:3600,
  // Signup wraps account creation in an auth transaction. Queue only after it
  // commits so the durable outbox can safely reference the new account.
  sendVerificationEmail:async({user,url,token})=>{await queueAfterTransactionHook(()=>queuePortalMail({key:'verify:'+token,email:user.email,userId:user.id,kind:'verify',subject:'Verify your email for NammaOffice Opportunities',message:'Verify your email address to create your profile, apply for jobs and track your applications. This link expires in one hour.',path:url,hours:1}));},
 },
 databaseHooks:{user:{create:{before:async user=>{
  const name=user.name.trim();if(name.length<2||name.length>100)throw new APIError('BAD_REQUEST',{message:'Enter your full name using 2 to 100 characters.'});
  return {data:{...user,name,email:user.email.toLowerCase(),emailVerified:false,disabled:false}};
 },after:async user=>{await query("INSERT INTO portal_events(kind,user_id) VALUES('signup',$1)",[user.id]);}}},session:{create:{before:async session=>{
  const [user]=await query<{disabled:boolean;emailVerified:boolean}>('SELECT disabled,"emailVerified" FROM portal_user WHERE id=$1',[session.userId]);
  if(!user||user.disabled||!user.emailVerified)throw new APIError('FORBIDDEN',{message:'Verify your email before signing in. If your account is suspended, contact NammaOffice.'});
  return {data:session};
 },after:async session=>{await query('UPDATE portal_user SET last_login_at=now() WHERE id=$1',[session.userId]);await query("INSERT INTO portal_events(kind,user_id) VALUES('login',$1)",[session.userId]);}}}},
 rateLimit:{modelName:'portal_rate_limit',enabled:true,storage:'database',window:60,max:60,customRules:{'/sign-in/email':{window:900,max:10},'/sign-up/email':{window:900,max:5},'/send-verification-email':{window:900,max:3},'/request-password-reset':{window:900,max:3}}},
 advanced:{cookiePrefix:'nammaoffice-portal',useSecureCookies:baseURL().startsWith('https://')},
 onAPIError:{errorURL:'/portal/login'},
});
