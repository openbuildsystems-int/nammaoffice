import {randomUUID} from 'node:crypto';
import {isPortalDemoEmail} from './demo';
import type {PortalActor} from './access';
import {StudioError} from '../studio/access';
import type {PoolClient} from 'pg';
import {pool,query} from '../studio/db';
import {baseURL} from '../studio/config';
import {hasModule} from '../studio/permissions';
import {MailError,mailLayout,sendMailMessage} from '../studio/mail';

type MailInput={demo?:boolean;key:string;email:string;userId?:string;staffId?:string;companyId?:string;kind:string;subject:string;message:string;path:string;hours?:number};
export async function queuePortalMail(input:MailInput,db:Pick<PoolClient,'query'>=pool){
 const url=new URL(input.path,baseURL());if(url.origin!==new URL(baseURL()).origin)throw new Error('Portal mail requires a local destination.');
 await db.query(`INSERT INTO portal_mail(id,dedupe_key,email,user_id,staff_id,company_id,kind,subject,message,url,expires_at,is_demo)
 VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now()+$11*interval '1 hour',$12) ON CONFLICT(dedupe_key) DO NOTHING`,[randomUUID(),input.key,input.email,input.userId??null,input.staffId??null,input.companyId??null,input.kind,input.subject,input.message,url.href,input.hours??168,Boolean(input.demo)||isPortalDemoEmail(input.email)]);
}
export async function processPortalMail(){
 const lease=randomUUID();
 const rows=await query<{id:string;dedupe_key:string;email:string;user_id:string|null;staff_id:string|null;company_id:string|null;kind:string;subject:string;message:string;url:string;attempts:number;expired:boolean}>(`WITH due AS (
 SELECT id FROM portal_mail WHERE NOT is_demo AND sent_at IS NULL AND cancelled_at IS NULL AND attempts<8 AND next_attempt_at<=now() AND (lease_until IS NULL OR lease_until<now()) ORDER BY created_at LIMIT 20 FOR UPDATE SKIP LOCKED)
 UPDATE portal_mail m SET lease_id=$1,lease_until=now()+interval '3 minutes',attempts=attempts+1 FROM due WHERE m.id=due.id
 RETURNING m.*,m.expires_at<now() AS expired`,[lease]);
 for(const row of rows){
  try{
   let eligible=!row.expired;
   // Recheck older queued messages too: only the original poster receives applicant alerts.
   if(row.kind==='application')eligible=eligible&&Boolean((await query(`SELECT 1 FROM portal_applications a JOIN portal_jobs j ON j.id=a.job_id WHERE a.id::text=$1 AND (($2::text IS NOT NULL AND j.created_by=$2) OR ($3::text IS NOT NULL AND j.staff_created_by=$3))`,[row.dedupe_key.split(':')[1],row.user_id,row.staff_id])).length);
   if(row.kind==='company-invite')eligible=eligible&&Boolean((await query('SELECT 1 FROM portal_company_invites i JOIN portal_companies c ON c.id=i.company_id WHERE i.id=$1 AND i.accepted_at IS NULL AND i.revoked_at IS NULL AND i.expires_at>now() AND c.status<>\'suspended\'',[row.dedupe_key.slice('invite:'.length)])).length);
   if(row.user_id){const [user]=await query<{disabled:boolean;email:string;emailVerified:boolean}>('SELECT disabled,email,"emailVerified" FROM portal_user WHERE id=$1',[row.user_id]);eligible=eligible&&!!user&&!user.disabled&&user.email.toLowerCase()===row.email.toLowerCase();
    if(row.company_id)eligible=eligible&&Boolean((await query('SELECT 1 FROM portal_memberships m JOIN portal_companies c ON c.id=m.company_id WHERE m.company_id=$1 AND m.user_id=$2 AND m.active AND c.status=\'approved\'',[row.company_id,row.user_id])).length);
   }
   if(row.staff_id){const [staff]=await query<{role:'super_admin'|'admin'|'member';modules:string[];disabled:boolean;email:string}>('SELECT role,modules,disabled,email FROM "user" WHERE id=$1',[row.staff_id]);eligible=eligible&&!!staff&&!staff.disabled&&hasModule(staff,'opportunities')&&staff.email.toLowerCase()===row.email.toLowerCase();}
   if(!eligible){await query('UPDATE portal_mail SET cancelled_at=now(),lease_until=NULL WHERE id=$1 AND lease_id=$2',[row.id,lease]);continue;}
   const layout=mailLayout({brand:"Opportunities",heading:row.subject,paragraphs:[row.message],button:{label:'Open NammaOffice',url:row.url},notes:['For your privacy, resumes and applicant contact details are available only after signing in.'],footer:'NammaOffice Opportunities'});
   await sendMailMessage('portal-'+row.kind,row.email,{subject:row.subject,...layout},{key:row.id,url:row.url});
   await query('UPDATE portal_mail SET sent_at=now(),lease_until=NULL,last_error=NULL WHERE id=$1 AND lease_id=$2',[row.id,lease]);
  }catch(error){
   const terminal=error instanceof MailError&&(!error.retryable||error.requiresReview);
   await query(`UPDATE portal_mail SET lease_until=NULL,attempts=CASE WHEN $3 THEN 8 ELSE attempts END,next_attempt_at=now()+$4*interval '1 second',last_error=$5 WHERE id=$1 AND lease_id=$2`,[row.id,lease,terminal,Math.max(error instanceof MailError?(error.retryAfterMs??0)/1000:0,Math.min(3600,30*2**row.attempts)),terminal?'Delivery needs administrator review.':'Delivery will be retried.']);
  }
 }
 return rows.length;
}

export async function demoInbox(actor:PortalActor){
 if(!isPortalDemoEmail(actor.user.email))throw new StudioError('Demo inbox is available only to demo accounts.',403);
 const rows=await query<{id:string;subject:string;message:string;url:string;created_at:string;expired:boolean}>(`SELECT id,subject,message,url,created_at,expires_at<now() AS expired FROM portal_mail WHERE is_demo AND lower(email)=$1 ORDER BY created_at DESC LIMIT 50`,[actor.user.email.toLowerCase()]);
 return rows.map(({url,...row})=>{const target=new URL(url);return {...row,path:target.origin===new URL(baseURL()).origin?target.pathname+target.search+target.hash:null};});
}
