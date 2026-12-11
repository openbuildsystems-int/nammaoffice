import {isPortalDemoEmail} from './demo';
import {headers} from 'next/headers';
import {redirect} from 'next/navigation';
import type {PoolClient} from 'pg';
import {portalAuth} from './auth';
import {query} from '../studio/db';
import {StudioError,lockActor,requireModule,type Actor} from '../studio/access';
import {safePortalReturn} from './model';
export type PortalUser={id:string;name:string;email:string;hasPostings?:boolean};
export type PortalActor={type:'portal';user:PortalUser}|{type:'staff';user:Actor};
export async function portalUser(h:Headers){
 const session=await portalAuth.api.getSession({headers:h});if(!session)return null;
 const [user]=await query<PortalUser>(`SELECT u.id,u.name,u.email,EXISTS(SELECT 1 FROM portal_jobs j JOIN portal_memberships m ON m.company_id=j.company_id AND m.user_id=u.id WHERE j.created_by=u.id AND m.active) AS "hasPostings" FROM portal_user u WHERE u.id=$1 AND NOT u.disabled AND u."emailVerified"`,[session.user.id]);return user??null;
}
/** Publishing is an explicit staff-module capability, never a public signup or company role. */
export function requireOpportunityPublisher(actor:PortalActor){
 if(actor.type!=='staff')throw new StudioError('Posting requires an approved account with Opportunities access. Use the posting sign-in or contact NammaOffice.',403);
 requireModule(actor.user,'opportunities');
}
export async function requirePortalUser(request?:Request){const user=await portalUser(request?.headers??await headers());if(!user)throw new StudioError('Sign in to your Opportunities account.',401);return user;}
export async function requirePortalPage(returnTo='/portal'){const user=await portalUser(await headers());if(!user)redirect('/portal/login?returnTo='+encodeURIComponent(safePortalReturn(returnTo)));return user;}
export async function lockPortalActor(db:PoolClient,actor:PortalActor){
 // Same policy lock for company suspension, membership changes, applications and downloads.
 await db.query('SELECT pg_advisory_xact_lock(934879)');
 if(actor.type==='staff'){const user=await lockActor(db,actor.user);requireModule(user,'opportunities');return {type:'staff',user} as PortalActor;}
 const {rows:[user]}=await db.query<PortalUser>('SELECT id,name,email FROM portal_user WHERE id=$1 AND NOT disabled AND "emailVerified" FOR SHARE',[actor.user.id]);
 if(!user)throw new StudioError('Your session expired. Please sign in.',401);return {type:'portal',user} as PortalActor;
}
export async function companyAccess(db:Pick<PoolClient,'query'>,actor:PortalActor,id:string,options:{owner?:boolean;approved?:boolean}={}){
 const {rows:[company]}=await db.query('SELECT c.*,m.role,m.active FROM portal_companies c LEFT JOIN portal_memberships m ON m.company_id=c.id AND m.user_id=$2 WHERE c.id=$1',[id,actor.type==='portal'?actor.user.id:null]);
 if(!company||actor.type==='portal'&&(!company.active||options.owner&&company.role!=='owner'))throw new StudioError('Company not found or access is unavailable.',404);
 if(isPortalDemoEmail(actor.user.email)&&!company.is_demo)throw new StudioError('Demo accounts can manage only demo companies.',403);
 if(actor.type==='portal'&&company.status==='suspended')throw new StudioError('This company is suspended. Contact NammaOffice.',403);
 if(options.approved&&company.status!=='approved')throw new StudioError('The company must be approved before this action.',422);
 return company;
}
