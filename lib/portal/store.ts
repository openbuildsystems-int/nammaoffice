import {createHash,randomBytes,randomUUID} from 'node:crypto';
import type {PoolClient} from 'pg';
import {z} from 'zod';
import {pool,query,transaction} from '../studio/db';
import {StudioError} from '../studio/access';
import {hasModule,isAdmin} from '../studio/permissions';
import {readResume} from '../studio/opportunity-files';
import {companyAccess,lockPortalActor,requireOpportunityPublisher,type PortalActor,type PortalUser} from './access';
import {queuePortalMail} from './mail';
import {applicationAccountIssue,isPortalDemoEmail} from './demo';
import {canReviewJobApplicants} from './applicant-access';
import {profileSchema,companySchema,jobSchema,jobDraftSchema,profileMissing,deadlineAt,consentVersion,nextApplicationStatuses,canWithdraw,type Profile,type Company,type Job,type Application} from './model';

type DB=Pick<PoolClient,'query'>;
export const idSchema=z.uuid();
const versionSchema=z.number().int().min(0);
const stale=()=>new StudioError('This has changed since you opened it. Reload before saving.',409);
const staffAdmin=(actor:PortalActor)=>actor.type==='staff'&&isAdmin(actor.user);
function requireAdmin(actor:PortalActor){if(!staffAdmin(actor))throw new StudioError('Portal administrator access is required.',403);}
async function event(db:DB,actor:PortalActor,kind:string,ids:{companyId?:string;jobId?:string;applicationId?:string}={},detail:object={}){
 await db.query('INSERT INTO portal_events(kind,user_id,staff_id,company_id,job_id,application_id,detail) VALUES($1,$2,$3,$4,$5,$6,$7)',[kind,actor.type==='portal'?actor.user.id:null,actor.type==='staff'?actor.user.id:null,ids.companyId??null,ids.jobId??null,ids.applicationId??null,JSON.stringify(detail)]);
}
export async function getProfile(userId:string,db:DB=pool){const {rows:[profile]}=await db.query<Profile>('SELECT p.*,r.filename AS resume_filename FROM portal_profiles p LEFT JOIN portal_resumes r ON r.id=p.resume_id WHERE p.user_id=$1',[userId]);return profile??null;}
export async function saveProfile(user:PortalUser,input:unknown){
 const parsed=z.object({data:profileSchema,resumeId:z.uuid().nullable(),revision:versionSchema}).parse(input);
 return transaction(async db=>{
  await lockPortalActor(db,{type:'portal',user});const current=await getProfile(user.id,db);
  if((current?.revision??0)!==parsed.revision)throw stale();
  if(parsed.resumeId&&!(await db.query('SELECT 1 FROM portal_resumes WHERE id=$1 AND owner_id=$2',[parsed.resumeId,user.id])).rowCount)throw new StudioError('Choose a resume uploaded to your own profile.',422);
  await db.query(`INSERT INTO portal_profiles(user_id,data,resume_id) VALUES($1,$2,$3) ON CONFLICT(user_id) DO UPDATE SET data=EXCLUDED.data,resume_id=EXCLUDED.resume_id,revision=portal_profiles.revision+1,updated_at=now()`,[user.id,JSON.stringify(parsed.data),parsed.resumeId]);
  await event(db,{type:'portal',user},current?'profile.updated':'profile.created');return getProfile(user.id,db);
 });
}
export async function uploadPrivateResume(user:PortalUser,file:FormDataEntryValue|null){
 const upload=await readResume(file);return transaction(async db=>{
  await lockPortalActor(db,{type:'portal',user});
  await db.query('INSERT INTO portal_resumes(id,owner_id,filename,content,sha256) VALUES($1,$2,$3,$4,$5)',[upload.id,user.id,upload.filename,upload.content,upload.hash]);
  await event(db,{type:'portal',user},'resume.uploaded',{}, {resumeId:upload.id});
  return {id:upload.id,filename:upload.filename};
 });
}
export async function ownedResume(user:PortalUser,id:string){return transaction(async db=>{await lockPortalActor(db,{type:'portal',user});return (await db.query('SELECT filename,content FROM portal_resumes WHERE id=$1 AND owner_id=$2',[id,user.id])).rows[0];});}
export async function bootstrap(actor:PortalActor){
 const companies=actor.type==='staff'?await query<Company>('SELECT c.* FROM portal_companies c WHERE (NOT $1::boolean OR c.is_demo) ORDER BY name',[isPortalDemoEmail(actor.user.email)]):await query<Company>('SELECT c.*,m.role FROM portal_companies c JOIN portal_memberships m ON m.company_id=c.id WHERE m.user_id=$1 AND m.active ORDER BY c.name',[actor.user.id]);
 return {user:actor.user,staff:actor.type==='staff',canAdmin:staffAdmin(actor),companies,profile:actor.type==='portal'?await getProfile(actor.user.id):null};
}
export async function saveCompany(actor:PortalActor,input:unknown){
 const p=z.object({id:z.uuid().optional(),data:companySchema,revision:versionSchema}).parse(input);
 return transaction(async db=>{
  actor=await lockPortalActor(db,actor);requireOpportunityPublisher(actor);let id=p.id;
  if(id){
   const current=await companyAccess(db,actor,id,{owner:true});if(current.revision!==p.revision)throw stale();
   const needsReview=actor.type==='portal'&&(current.status==='rejected'||current.name!==p.data.name||current.data.website!==p.data.website);
   await db.query('UPDATE portal_companies SET name=$2,data=$3,revision=revision+1,status=CASE WHEN $4 THEN \'pending\' ELSE status END,review_note=CASE WHEN $4 THEN \'\' ELSE review_note END,updated_at=now() WHERE id=$1',[id,p.data.name,JSON.stringify(p.data),needsReview]);
  }else{
   if(p.revision!==0)throw stale();
   id=randomUUID();await db.query('INSERT INTO portal_companies(id,name,data,status,created_by,staff_created_by,is_demo) VALUES($1,$2,$3,$4,$5,$6,$7)',[id,p.data.name,JSON.stringify(p.data),staffAdmin(actor)?'approved':'pending',actor.type==='portal'?actor.user.id:null,actor.type==='staff'?actor.user.id:null,isPortalDemoEmail(actor.user.email)]);
   if(actor.type==='portal')await db.query('INSERT INTO portal_memberships(company_id,user_id,role) VALUES($1,$2,\'owner\')',[id,actor.user.id]);
  }
  await event(db,actor,p.id?'company.updated':'company.created',{companyId:id});
  const saved=(await db.query<Company>('SELECT * FROM portal_companies WHERE id=$1',[id])).rows[0];
  if(saved.status==='pending'){
   const reviewers=(await db.query('SELECT id,email,role,modules FROM "user" WHERE NOT disabled AND role IN (\'super_admin\',\'admin\')')).rows;
   for(const reviewer of reviewers)if(hasModule(reviewer,'opportunities')&&(!saved.is_demo||isPortalDemoEmail(reviewer.email)))await queuePortalMail({demo:saved.is_demo,key:`company-review:${id}:${saved.revision}:${reviewer.id}`,email:reviewer.email,staffId:reviewer.id,kind:'company-review',subject:'A company is awaiting review',message:`${saved.name} has submitted company details. Review them in Opportunities before its jobs can be published.`,path:'/admin/opportunities'},db);
  }
  return saved;
 });
}
export async function reviewCompany(actor:PortalActor,id:string,input:unknown){
 const p=z.object({revision:versionSchema,status:z.enum(['approved','rejected','suspended']),note:z.string().trim().max(2000)}).parse(input);
 return transaction(async db=>{
  actor=await lockPortalActor(db,actor);requireAdmin(actor);const company=await companyAccess(db,actor,id);
  if(company.revision!==p.revision)throw stale();if(p.status!=='approved'&&!p.note)throw new StudioError('Explain the decision so the company can respond.',422);
  await db.query('UPDATE portal_companies SET status=$2,review_note=$3,reviewed_by=$4,reviewed_at=now(),revision=revision+1,updated_at=now() WHERE id=$1',[id,p.status,p.note,actor.user.id]);
  await event(db,actor,'company.'+p.status,{companyId:id},{note:p.note});
  const members=(await db.query('SELECT u.id,u.email FROM portal_memberships m JOIN portal_user u ON u.id=m.user_id WHERE m.company_id=$1 AND m.active AND NOT u.disabled',[id])).rows;
  for(const u of members)await queuePortalMail({demo:company.is_demo,key:`company:${id}:${company.revision+1}:${u.id}`,email:u.email,userId:u.id,kind:'company',subject:'Your company review has been updated',message:`The review for ${company.name} is now ${p.status}. Sign in to see the decision and next steps.`,path:'/portal/hiring'},db);
  return {ok:true};
 });
}
export async function inviteMember(actor:PortalActor,id:string,input:unknown){
 const p=z.object({email:z.email().transform(s=>s.toLowerCase()),role:z.enum(['owner','recruiter']).default('recruiter')}).parse(input);
 return transaction(async db=>{
  actor=await lockPortalActor(db,actor);requireOpportunityPublisher(actor);requireAdmin(actor);const company=await companyAccess(db,actor,id,{owner:true});
  if(company.is_demo!==isPortalDemoEmail(p.email))throw new StudioError('Use a demo email for a demo company, or a regular email for a live company.',422);
  const token=randomBytes(32).toString('base64url'),inviteId=randomUUID();
  await db.query('UPDATE portal_company_invites SET revoked_at=now() WHERE company_id=$1 AND lower(email)=$2 AND accepted_at IS NULL AND revoked_at IS NULL',[id,p.email]);
  await db.query('INSERT INTO portal_company_invites(id,company_id,email,role,token_hash,created_by,staff_created_by,expires_at) VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval \'7 days\')',[inviteId,id,p.email,p.role,createHash('sha256').update(token).digest('hex'),actor.type==='portal'?actor.user.id:null,actor.type==='staff'?actor.user.id:null]);
  await queuePortalMail({key:'invite:'+inviteId,email:p.email,kind:'company-invite',subject:'You are invited to a NammaOffice hiring workspace',message:'Sign in or create an account with this email address, verify your email, then accept the invitation to access the company workspace.',path:'/portal/invitations?token='+token},db);
  await event(db,actor,'company.invited',{companyId:id},{email:p.email,role:p.role});return {ok:true};
 });
}
export async function invitation(user:PortalUser,token:string,accept=false){
 if(!/^[\w-]{40,100}$/.test(token))throw new StudioError('This invitation is invalid or expired.',404);
 return transaction(async db=>{
  await lockPortalActor(db,{type:'portal',user});const {rows:[invite]}=await db.query('SELECT i.*,c.name FROM portal_company_invites i JOIN portal_companies c ON c.id=i.company_id WHERE i.token_hash=$1 AND i.expires_at>now() AND i.revoked_at IS NULL AND c.status<>\'suspended\'',[createHash('sha256').update(token).digest('hex')]);
  if(!invite||invite.email.toLowerCase()!==user.email.toLowerCase())throw new StudioError('Sign in with the invited email address, or request a new invitation.',404);
  if(accept&&!invite.accepted_at){
   if(invite.created_by){
    if(!(await db.query('SELECT 1 FROM portal_memberships m JOIN portal_user u ON u.id=m.user_id WHERE m.company_id=$1 AND m.user_id=$2 AND m.active AND m.role=\'owner\' AND NOT u.disabled',[invite.company_id,invite.created_by])).rowCount)throw new StudioError('The person who invited you no longer manages this company. Request a new invitation.',409);
   }else{
    const {rows:[staff]}=await db.query('SELECT role,modules,disabled FROM "user" WHERE id=$1',[invite.staff_created_by]);
    if(!staff||staff.disabled||!hasModule(staff,'opportunities'))throw new StudioError('This staff invitation is no longer active. Request a new invitation.',409);
   }
   await db.query(`INSERT INTO portal_memberships(company_id,user_id,role) VALUES($1,$2,$3) ON CONFLICT(company_id,user_id) DO UPDATE SET active=true,role=CASE WHEN portal_memberships.active AND portal_memberships.role='owner' THEN 'owner' ELSE EXCLUDED.role END`,[invite.company_id,user.id,invite.role]);
   await db.query('UPDATE portal_company_invites SET accepted_at=now() WHERE id=$1',[invite.id]);await event(db,{type:'portal',user},'company.invitation-accepted',{companyId:invite.company_id});
  }
  return {companyId:invite.company_id,companyName:invite.name,role:invite.role,accepted:accept||Boolean(invite.accepted_at)};
 });
}
export async function companyTeam(actor:PortalActor,id:string){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);await companyAccess(db,actor,id,{owner:true});
 return {members:(await db.query('SELECT u.id,u.name,u.email,m.role,m.active FROM portal_memberships m JOIN portal_user u ON u.id=m.user_id WHERE m.company_id=$1 ORDER BY u.name',[id])).rows,invitations:(await db.query('SELECT id,email,role,expires_at,accepted_at,revoked_at FROM portal_company_invites WHERE company_id=$1 ORDER BY created_at DESC LIMIT 50',[id])).rows};
});}
export async function revokeInvitation(actor:PortalActor,companyId:string,id:string){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);await companyAccess(db,actor,companyId,{owner:true});
 const result=await db.query('UPDATE portal_company_invites SET revoked_at=now() WHERE id=$1 AND company_id=$2 AND accepted_at IS NULL RETURNING id',[id,companyId]);
 if(!result.rowCount)throw new StudioError('Pending invitation not found. Remove company access if it was already accepted.',409);
 await event(db,actor,'company.invitation-revoked',{companyId},{invitationId:id});return {ok:true};
});}
export async function removeMember(actor:PortalActor,companyId:string,userId:string){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);await companyAccess(db,actor,companyId,{owner:true});
 const {rows:[member]}=await db.query('SELECT role FROM portal_memberships WHERE company_id=$1 AND user_id=$2 AND active',[companyId,userId]);
 if(!member)throw new StudioError('Active member not found.',404);
 if(member.role==='owner'&&(await db.query('SELECT 1 FROM portal_memberships WHERE company_id=$1 AND active AND role=\'owner\'',[companyId])).rowCount!<=1)throw new StudioError('Keep at least one company owner. Invite another owner first.',409);
 await db.query('UPDATE portal_memberships SET active=false WHERE company_id=$1 AND user_id=$2',[companyId,userId]);
 await db.query('UPDATE portal_company_invites SET revoked_at=now() WHERE company_id=$1 AND accepted_at IS NULL AND revoked_at IS NULL AND (created_by=$2 OR lower(email)=(SELECT lower(email) FROM portal_user WHERE id=$2))',[companyId,userId]);
 await event(db,actor,'company.member-removed',{companyId},{userId});return {ok:true};
});}
const jobSelect=`SELECT j.*,c.name AS company_name,c.status AS company_status,c.is_demo,COALESCE(u.name,s.name,'Former account') AS poster_name,COALESCE(u.email,s.email,'') AS poster_email,(SELECT count(*)::int FROM portal_applications a WHERE a.job_id=j.id) AS application_count FROM portal_jobs j JOIN portal_companies c ON c.id=j.company_id LEFT JOIN portal_user u ON u.id=j.created_by LEFT JOIN "user" s ON s.id=j.staff_created_by`;
function jobForActor(actor:PortalActor,job:Job):Job {
 const canReview=canReviewJobApplicants(actor,job)&&(actor.type==='staff'||job.company_status==='approved');
 return {...job,can_delete:actor.type==='staff'&&canReview,can_review_applications:canReview,application_count:canReview?job.application_count:undefined};
}
export async function getJob(actor:PortalActor,id:string,db?:DB):Promise<Job>{
 if(!db)return transaction(async tx=>getJob(await lockPortalActor(tx,actor),id,tx));
 const {rows:[job]}=await db.query<Job>(jobSelect+' WHERE j.id=$1 AND j.deleted_at IS NULL',[id]);if(!job)throw new StudioError('Job not found.',404);
 await companyAccess(db,actor,job.company_id);return jobForActor(actor,job);
}
export async function saveJob(actor:PortalActor,input:unknown){
 const envelope=z.object({id:z.uuid().optional(),companyId:z.uuid(),revision:versionSchema,data:z.unknown(),publish:z.boolean().default(false)}).parse(input);
 const p={...envelope,data:(envelope.publish?jobSchema:jobDraftSchema).parse(envelope.data)};
 return transaction(async db=>{
  actor=await lockPortalActor(db,actor);requireOpportunityPublisher(actor);await companyAccess(db,actor,p.companyId,{approved:p.publish});
  const existing=p.id?await getJob(actor,p.id,db):null;if(existing&&existing.company_id!==p.companyId)throw new StudioError('A posting cannot be moved to a different company.',422);
  if((existing?.revision??0)!==p.revision)throw stale();
  if(p.publish&&deadlineAt(p.data.deadline)&&deadlineAt(p.data.deadline)!.getTime()<Date.now())throw new StudioError('Choose a future closing date before publishing.',422);
  const id=p.id??randomUUID(),slug=existing?.slug??(p.data.title.toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,75)||'job')+'-'+id.slice(0,8);
  if(existing)await db.query(`UPDATE portal_jobs SET draft=$2,revision=revision+1,updated_at=now(),published=CASE WHEN $3 THEN $2::jsonb ELSE published END,status=CASE WHEN $3 THEN 'published' ELSE status END,published_revision=CASE WHEN $3 THEN revision+1 ELSE published_revision END,published_at=CASE WHEN $3 THEN COALESCE(published_at,now()) ELSE published_at END,closes_at=CASE WHEN $3 THEN $4 ELSE closes_at END WHERE id=$1`,[id,JSON.stringify(p.data),p.publish,deadlineAt(p.data.deadline)]);
  else await db.query(`INSERT INTO portal_jobs(id,company_id,slug,draft,published,status,published_revision,published_at,closes_at,created_by,staff_created_by) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,[id,p.companyId,slug,JSON.stringify(p.data),p.publish?JSON.stringify(p.data):null,p.publish?'published':'draft',p.publish?1:null,p.publish?new Date():null,p.publish?deadlineAt(p.data.deadline):null,actor.type==='portal'?actor.user.id:null,actor.type==='staff'?actor.user.id:null]);
  await event(db,actor,p.publish?'job.published':existing?'job.edited':'job.created',{companyId:p.companyId,jobId:id},{revision:(existing?.revision??0)+1});return getJob(actor,id,db);
 });
}
export async function closeJob(actor:PortalActor,id:string,revision:number){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);requireOpportunityPublisher(actor);const job=await getJob(actor,id,db);if(job.revision!==revision)throw stale();
 await db.query('UPDATE portal_jobs SET status=\'closed\',revision=revision+1,updated_at=now() WHERE id=$1',[id]);await event(db,actor,'job.closed',{jobId:id,companyId:job.company_id});return {ok:true};
});}

export async function deleteJob(actor:PortalActor,id:string,revision:number){
 return transaction(async db=>{
  actor=await lockPortalActor(db,actor);
  requireOpportunityPublisher(actor);
  const job=await getJob(actor,id,db);
  if(!job.can_delete)throw new StudioError('Only the original poster or an administrator can delete this job.',403);
  if(job.revision!==revision)throw stale();
  await db.query(`UPDATE portal_jobs SET status='closed',deleted_at=now(),updated_at=now(),revision=revision+1 WHERE id=$1`,[id]);
  await event(db,actor,'job.deleted',{jobId:id,companyId:job.company_id},{revision});
  return {ok:true};
 });
}

export type ListOptions={page?:number;q?:string;status?:string;companyId?:string;jobId?:string};
async function paginated<T extends import('pg').QueryResultRow>(select:string,from:string,where:string,values:unknown[],page=1,order='created_at DESC',db:DB=pool){
 const {rows:[{total}]}=await db.query<{total:number}>('SELECT count(*)::int AS total '+from+' WHERE '+where,values);const pages=Math.max(1,Math.ceil(total/20)),current=Math.max(1,Math.min(pages,page));
 const {rows:items}=await db.query<T>(select+' '+from+' WHERE '+where+' ORDER BY '+order+` LIMIT 20 OFFSET $${values.length+1}`,[...values,(current-1)*20]);return {items,total,page:current,pages};
}
export async function listJobs(actor:PortalActor,o:ListOptions={}){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);
 if(actor.type==='portal'&&!o.companyId)throw new StudioError('Choose a company.',422);if(o.companyId)await companyAccess(db,actor,o.companyId);
 const from=jobSelect.slice(jobSelect.indexOf(' FROM portal_jobs'));
 const result=await paginated<Job>(jobSelect.slice(0,jobSelect.indexOf(' FROM portal_jobs')),from,'j.deleted_at IS NULL AND ($1::uuid IS NULL OR j.company_id=$1) AND ($2=\'\' OR j.status=$2) AND ($3=\'\' OR j.draft->>\'title\' ILIKE $3) AND (NOT $4::boolean OR c.is_demo)',[o.companyId??null,o.status??'',o.q?'%'+literal(o.q)+'%':'',isPortalDemoEmail(actor.user.email)],o.page,'j.created_at DESC,j.id',db);
 return {...result,items:result.items.map(job=>jobForActor(actor,job))};
});}
export async function listCompanies(actor:PortalActor,o:ListOptions={}){
 if(actor.type!=='staff')throw new StudioError('Portal staff access required.',403);
 return paginated<Company>('SELECT c.*','FROM portal_companies c','($1=\'\' OR c.status=$1) AND ($2=\'\' OR c.name ILIKE $2) AND (NOT $3::boolean OR c.is_demo)',[o.status??'',o.q?'%'+literal(o.q)+'%':'',isPortalDemoEmail(actor.user.email)],o.page,'c.created_at DESC,c.id');
}
export const literal=(s:string)=>s.trim().slice(0,100).replace(/[\\%_]/g,v=>'\\'+v);
export async function publicJobs(o:{q?:string;city?:string;mode?:string;type?:string;page?:number}={}){
 const result=await paginated<{id:string;slug:string;company_name:string;published:Job['draft'];published_at:string;is_demo:boolean;total_openings:string}>(
  `SELECT j.id,j.slug,c.name AS company_name,c.is_demo,j.published,j.published_at,
    sum(coalesce((j.published->>'openings')::bigint,1)) OVER () AS total_openings`,'FROM portal_jobs j JOIN portal_companies c ON c.id=j.company_id',`j.status='published' AND c.status='approved' AND (j.closes_at IS NULL OR j.closes_at>now()) AND ($1='' OR concat_ws(' ',j.published->>'title',j.published->>'description',j.published->>'skills',c.name) ILIKE $1) AND ($2='' OR j.published->>'city' ILIKE $2) AND ($3='' OR j.published->>'workMode'=$3) AND ($4='' OR j.published->>'employmentType'=$4)`,[o.q?'%'+literal(o.q)+'%':'',o.city?'%'+literal(o.city)+'%':'',o.mode??'',o.type??''],o.page,'j.published_at DESC,j.id');
 return {...result,totalOpenings:Number(result.items[0]?.total_openings??0)};
}
export async function publicJob(slug:string){const [job]=await query<{id:string;slug:string;company_id:string;company_name:string;company_website:string;company_description:string;is_demo:boolean;published:Job['draft'];published_revision:number;status:string;accepting:boolean;published_at:string}>(`SELECT j.id,j.slug,j.company_id,c.name AS company_name,c.is_demo,c.data->>'website' AS company_website,c.data->>'description' AS company_description,j.published,j.published_revision,j.status,j.published_at,(j.status='published' AND (j.closes_at IS NULL OR j.closes_at>now())) AS accepting FROM portal_jobs j JOIN portal_companies c ON c.id=j.company_id WHERE j.slug=$1 AND j.deleted_at IS NULL AND j.published IS NOT NULL AND c.status='approved'`,[slug]);return job??null;}
export async function apply(user:PortalUser,jobId:string,input:unknown){
 const p=z.object({profileRevision:versionSchema,jobRevision:versionSchema,consent:z.literal(true),coverNote:z.string().trim().max(3000).default('')}).parse(input);
 return transaction(async db=>{
  const actor=await lockPortalActor(db,{type:'portal',user});
  const existing=(await db.query<{id:string}>('SELECT id FROM portal_applications WHERE job_id=$1 AND applicant_id=$2',[jobId,user.id])).rows[0];if(existing)return {id:existing.id,alreadyApplied:true};
  const {rows:[job]}=await db.query<Job&{accepting:boolean}>(jobSelect+` WHERE j.id=$1 AND j.status='published' AND c.status='approved' AND (j.closes_at IS NULL OR j.closes_at>now())`,[jobId]);
  if(!job)throw new StudioError('This job is no longer accepting applications.',410);
  const accountIssue=applicationAccountIssue(job.is_demo,user.email);if(accountIssue)throw new StudioError(accountIssue,422);
  if(job.published_revision!==p.jobRevision)throw new StudioError('The job has changed. Read the latest description before applying.',409);
  if((await db.query('SELECT 1 FROM portal_memberships WHERE company_id=$1 AND user_id=$2 AND active',[job.company_id,user.id])).rowCount)throw new StudioError('You cannot apply to a job in your own hiring workspace.',422);
  const profile=await getProfile(user.id,db),missing=profileMissing(profile);if(missing.length)throw new StudioError('Complete your profile before applying: '+missing.join(', ')+'.',422);
  if(profile!.revision!==p.profileRevision)throw new StudioError('Your profile has changed. Review it again before submitting.',409);
  const id=randomUUID();await db.query('INSERT INTO portal_applications(id,job_id,applicant_id,profile_snapshot,job_snapshot,resume_id,cover_note,consent_version) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id,jobId,user.id,JSON.stringify({...profile!.data,email:user.email}),JSON.stringify({...job.published,companyName:job.company_name}),profile!.resume_id,p.coverNote,consentVersion]);
  await event(db,actor,'application.submitted',{applicationId:id,jobId,companyId:job.company_id},{status:'submitted'});
  const members=(await db.query('SELECT u.id,u.email FROM portal_memberships m JOIN portal_user u ON u.id=m.user_id WHERE m.company_id=$1 AND m.user_id=$2 AND m.active AND NOT u.disabled AND u."emailVerified"',[job.company_id,job.created_by])).rows;
  for(const member of members)await queuePortalMail({demo:job.is_demo,key:`application:${id}:${member.id}`,email:member.email,userId:member.id,companyId:job.company_id,kind:'application',subject:'A new application is ready to review',message:`A candidate has applied for ${job.published!.title}. Open your hiring workspace to review their submitted details and resume.`,path:'/portal/hiring?company='+job.company_id+'&application='+id},db);
  if(job.staff_created_by)await queuePortalMail({demo:job.is_demo,key:`application:${id}:staff`,email:job.poster_email,staffId:job.staff_created_by,kind:'application',subject:'New application for a job you posted',message:`An application for ${job.published!.title} is ready in Opportunities.`,path:'/admin/opportunities?application='+id},db);
  await queuePortalMail({demo:job.is_demo,key:`application:${id}:receipt`,email:user.email,userId:user.id,kind:'application-receipt',subject:'Your application has been submitted',message:`Your application for ${job.published!.title} at ${job.company_name} was saved with the resume and profile you confirmed.`,path:'/portal/applications?application='+id},db);
  return {id,alreadyApplied:false};
 });
}
const applicationSelect='SELECT a.*,j.company_id,j.slug AS job_slug FROM portal_applications a JOIN portal_jobs j ON j.id=a.job_id';
async function applicationAccess(db:DB,actor:PortalActor,id:string){
 const {rows:[application]}=await db.query<Application>(applicationSelect+' WHERE a.id=$1',[id]);if(!application)throw new StudioError('Application not found.',404);
 const own=actor.type==='portal'&&application.applicant_id===actor.user.id;
 if(!own){
  await companyAccess(db,actor,application.company_id,{approved:actor.type==='portal'});
  const {rows:[job]}=await db.query<Pick<Job,'created_by'|'staff_created_by'>>('SELECT created_by,staff_created_by FROM portal_jobs WHERE id=$1',[application.job_id]);
  if(!canReviewJobApplicants(actor,job))throw new StudioError('Application not found.',404);
 }
 return {application,own};
}
export async function getApplication(actor:PortalActor,id:string){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);const {application}=await applicationAccess(db,actor,id);
 const events=(await db.query("SELECT id,kind,detail,created_at FROM portal_events WHERE application_id=$1 AND kind LIKE 'application.%' ORDER BY created_at,id",[id])).rows;
 return {...application,events};
});}
export async function listApplications(actor:PortalActor,o:ListOptions={}){return transaction(async db=>{
 actor=await lockPortalActor(db,actor);
 if(o.companyId)await companyAccess(db,actor,o.companyId,{approved:actor.type==='portal'});
 const own=actor.type==='portal'&&!o.companyId;
 const reviewer=own||staffAdmin(actor)?null:actor.user.id,posterColumn=actor.type==='staff'?'j.staff_created_by':'j.created_by';
 return paginated<Application>(applicationSelect.slice(0,applicationSelect.indexOf(' FROM')),applicationSelect.slice(applicationSelect.indexOf(' FROM')),`($1::text IS NULL OR a.applicant_id=$1) AND ($2::uuid IS NULL OR j.company_id=$2) AND ($3::uuid IS NULL OR j.id=$3) AND ($4='' OR a.status=$4) AND ($5='' OR concat_ws(' ',a.profile_snapshot->>'name',a.job_snapshot->>'title') ILIKE $5) AND ($6::text IS NULL OR ${posterColumn}=$6) AND (NOT $7::boolean OR EXISTS(SELECT 1 FROM portal_companies c WHERE c.id=j.company_id AND c.is_demo))`,[own?actor.user.id:null,o.companyId??null,o.jobId??null,o.status??'',o.q?'%'+literal(o.q)+'%':'',reviewer,isPortalDemoEmail(actor.user.email)],o.page,'a.submitted_at DESC,a.id',db);
});}
export async function applicationResume(actor:PortalActor,id:string){return transaction(async db=>{actor=await lockPortalActor(db,actor);const {application}=await applicationAccess(db,actor,id);await event(db,actor,'resume.downloaded',{applicationId:id,jobId:application.job_id,companyId:application.company_id});return (await db.query('SELECT filename,content FROM portal_resumes WHERE id=$1 AND owner_id=$2',[application.resume_id,application.applicant_id])).rows[0];});}
export async function updateApplication(actor:PortalActor,id:string,input:unknown){
 const p=z.object({revision:versionSchema,status:z.enum(['reviewing','shortlisted','interview','offered','hired','rejected','withdrawn']),note:z.string().trim().max(2000).default('')}).parse(input);
 return transaction(async db=>{
  actor=await lockPortalActor(db,actor);const {application:a,own}=await applicationAccess(db,actor,id);
  if(a.revision!==p.revision)throw stale();
  if(own){if(p.status!=='withdrawn'||!canWithdraw(a.status))throw new StudioError('This application cannot be withdrawn at its current stage.',422);}
  else if(!nextApplicationStatuses(a.status).includes(p.status))throw new StudioError('Choose a valid next stage for this application.',422);
  await db.query('UPDATE portal_applications SET status=$2,revision=revision+1,updated_at=now() WHERE id=$1',[id,p.status]);
  await event(db,actor,'application.status',{applicationId:id,jobId:a.job_id,companyId:a.company_id},{status:p.status,note:p.note});
  if(!own)await queuePortalMail({key:`application-status:${id}:${a.revision+1}`,email:a.profile_snapshot.email,userId:a.applicant_id,kind:'application-status',subject:'Your application has an update',message:`There is an update to your application for ${a.job_snapshot.title}. Sign in to see the current stage and any message from the hiring team.`,path:'/portal/applications?application='+id},db);
  return {ok:true};
 });
}
export async function portalMetrics(actor:PortalActor,days=30){
 requireAdmin(actor);
 const values=[days,isPortalDemoEmail(actor.user.email)];
 // Demo administrators see the same metrics, scoped to the demo dataset.
 const scope=`WITH users AS (SELECT * FROM portal_user WHERE NOT $2::boolean OR lower(email) LIKE '%@demo.nammaoffice.test'),
 companies AS (SELECT * FROM portal_companies WHERE NOT $2::boolean OR is_demo),
 jobs AS (SELECT j.* FROM portal_jobs j JOIN companies c ON c.id=j.company_id),
 applications AS (SELECT a.* FROM portal_applications a JOIN jobs j ON j.id=a.job_id),
 events AS (SELECT e.* FROM portal_events e WHERE NOT $2::boolean OR e.user_id IN (SELECT id FROM users) OR e.company_id IN (SELECT id FROM companies) OR e.job_id IN (SELECT id FROM jobs) OR e.application_id IN (SELECT id FROM applications)),
 period AS (SELECT now()-$1*interval '1 day' AS start)`;
 const [metrics]=await query(scope+`, logged AS (SELECT DISTINCT user_id FROM events,period WHERE kind='login' AND created_at>=start), applicants AS (SELECT DISTINCT applicant_id FROM applications,period WHERE submitted_at>=start)
 SELECT (SELECT count(*)::int FROM users) AS accounts,(SELECT count(*)::int FROM users WHERE "emailVerified") AS verified_accounts,
 (SELECT count(*)::int FROM portal_profiles WHERE user_id IN (SELECT id FROM users)) AS job_seekers,(SELECT count(DISTINCT m.user_id)::int FROM portal_memberships m JOIN companies c ON c.id=m.company_id WHERE m.active) AS hiring_users,
 (SELECT count(*)::int FROM companies) AS companies,(SELECT count(*)::int FROM companies WHERE status='pending') AS pending_companies,
 (SELECT count(*)::int FROM jobs j JOIN companies c ON c.id=j.company_id WHERE j.status='published' AND c.status='approved' AND (j.closes_at IS NULL OR j.closes_at>now())) AS live_jobs,
 (SELECT count(*)::int FROM jobs WHERE deleted_at IS NULL) AS total_jobs,(SELECT count(*)::int FROM applications) AS total_applications,
 (SELECT count(*)::int FROM users,period WHERE "createdAt">=start) AS signups,
 (SELECT count(*)::int FROM events,period WHERE kind='login' AND created_at>=start) AS login_events,
 (SELECT count(*)::int FROM logged) AS unique_logins,
 (SELECT count(*)::int FROM logged l JOIN portal_profiles p ON p.user_id=l.user_id) AS seeker_logins,
 (SELECT count(*)::int FROM applicants) AS unique_applicants,
 (SELECT count(*)::int FROM applicants JOIN logged ON user_id=applicant_id JOIN portal_profiles p ON p.user_id=applicant_id) AS logged_in_applicants,
 (SELECT count(*)::int FROM applications,period WHERE submitted_at>=start) AS applications,
 (SELECT count(*)::int FROM portal_mail WHERE NOT $2::boolean AND NOT is_demo AND sent_at IS NULL AND cancelled_at IS NULL AND expires_at>now() AND attempts>=8) AS failed_mail`,values);
 const stages=await query(scope+" SELECT status,count(*)::int AS count FROM applications WHERE submitted_at>=now()-$1*interval '1 day' GROUP BY status",values);
 const daily=await query(scope+` SELECT to_char(created_at AT TIME ZONE 'Asia/Kolkata','YYYY-MM-DD') AS day,count(*) FILTER(WHERE kind='signup')::int AS signups,count(DISTINCT user_id) FILTER(WHERE kind='login')::int AS people_logged_in,count(*) FILTER(WHERE kind='application.submitted')::int AS applications FROM events WHERE created_at>=now()-$1*interval '1 day' GROUP BY day ORDER BY day`,values);
 return {days,metrics,stages,daily};
}
export async function listPortalUsers(actor:PortalActor,o:ListOptions={}){
 requireAdmin(actor);
 return paginated('SELECT u.id,u.name,u.email,u."emailVerified",u.disabled,u.last_login_at,u."createdAt",EXISTS(SELECT 1 FROM portal_profiles p WHERE p.user_id=u.id) AS job_seeker,EXISTS(SELECT 1 FROM portal_memberships m WHERE m.user_id=u.id AND m.active) AS employer,(SELECT count(*)::int FROM portal_applications a WHERE a.applicant_id=u.id) AS applications','FROM portal_user u',`($1='' OR concat_ws(' ',u.name,u.email) ILIKE $1) AND (NOT $2::boolean OR lower(u.email) LIKE '%@demo.nammaoffice.test')`,[o.q?'%'+literal(o.q)+'%':'',isPortalDemoEmail(actor.user.email)],o.page,'u."createdAt" DESC,u.id');
}
export async function setPortalUserDisabled(actor:PortalActor,id:string,input:unknown){
 const p=z.object({disabled:z.boolean(),note:z.string().trim().min(3).max(1000)}).parse(input);
 return transaction(async db=>{actor=await lockPortalActor(db,actor);requireAdmin(actor);
  if(isPortalDemoEmail(actor.user.email)){const target=(await db.query('SELECT email FROM portal_user WHERE id=$1',[id])).rows[0];if(!target||!isPortalDemoEmail(target.email))throw new StudioError('Demo administrators can change only demo accounts.',403);}
  if(!(await db.query('UPDATE portal_user SET disabled=$2,"updatedAt"=now() WHERE id=$1 RETURNING id',[id,p.disabled])).rowCount)throw new StudioError('Account not found.',404);
  await db.query('DELETE FROM portal_session WHERE "userId"=$1',[id]);await event(db,actor,p.disabled?'account.suspended':'account.enabled',{}, {userId:id,note:p.note});return {ok:true};
 });
}
