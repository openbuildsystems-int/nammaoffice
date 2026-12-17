/** Full portal workflows against an isolated local database and local outbox only. */
import assert from 'node:assert/strict';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {PDFDocument} from 'pdf-lib';
import type {Company,Job,Profile,Application} from '../../lib/portal/model';
const config=JSON.parse(await readFile('.local/verification.json','utf8'));
if(new URL(config.baseURL).hostname!=='127.0.0.1'||new URL(config.databaseURL).hostname!=='127.0.0.1'||!new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_')||process.env.CMS_MAIL_MODE!=='local')throw new Error('Isolated local portal verification only.');
const db=new Pool({connectionString:config.databaseURL}),prefix='portal-'+randomUUID().slice(0,8);let checks=0;
function eq(a:unknown,b:unknown,label:string){assert.deepEqual(a,b,label);checks++;}
async function expected(r:Response,status:number,label:string){assert.equal(r.status,status,`${label}: ${r.status} ${r.status!==status?(await r.text()).slice(0,700):''}`);checks++;return r;}
class Client{
 jar=new Map<string,string>();
 async call(route:string,method='GET',data?:unknown,origin=config.baseURL){const form=data instanceof FormData,r=await fetch(new URL(route,config.baseURL),{method,redirect:'manual',headers:{origin,cookie:[...this.jar].map(([k,v])=>k+'='+v).join('; '),...(!form?{'content-type':'application/json'}:{})},body:data===undefined?undefined:form?data:JSON.stringify(data)});for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0],i=pair.indexOf('=');this.jar.set(pair.slice(0,i),pair.slice(i+1));}return r;}
 async json<T>(route:string,status=200,label=route,method='GET',data?:unknown):Promise<T>{return (await expected(await this.call(route,method,data),status,label)).json();}
}
const admin=new Client(),seeker=new Client(),employer=new Client(),outsider=new Client(),second=new Client(),anon=new Client(),limited=new Client(),publisher=new Client(),colleague=new Client();
const accounts:Record<string,{id:string;email:string;password:string}>={};
const originalStaff=(await db.query('SELECT id,role,modules FROM "user" WHERE id=ANY($1::text[])',[[config.users.member.id,config.users.member2.id]])).rows;
const api='/api/portal',staff='/api/studio/job-portal';
async function signUp(client:Client,key:string){
 const email=`${prefix}-${key}@studio-test.local`,password='Portal-test-'+randomUUID();
 const r=await client.json<{user:{id:string;emailVerified:boolean}}>('/api/portal-auth/sign-up/email',200,'Public signup','POST',{email,password,name:'Portal '+key,role:'super_admin',disabled:true,modules:['proposals'],callbackURL:config.baseURL+'/portal/login?returnTo=%2Fportal%2Fprofile'});
 accounts[key]={id:r.user.id,email,password};eq(r.user.emailVerified,false,'Signup cannot self-verify');
 await expected(await client.call('/api/portal-auth/sign-in/email','POST',{email,password}),403,'Unverified account cannot sign in');
 const mail=(await db.query('SELECT url FROM portal_mail WHERE user_id=$1 AND kind=\'verify\' ORDER BY created_at DESC LIMIT 1',[r.user.id])).rows[0];assert(mail,'Durable verification email queued');checks++;
 await expected(await client.call(mail.url),302,'Email verification link');
 await client.json('/api/portal-auth/sign-in/email',200,'Verified account signs in','POST',{email,password});
 return r.user.id;
}
const companyData=(name:string,email:string)=>({name,city:'Salem',website:'https://example.com',contactEmail:email,contactPhone:'+919876543210',description:'A fictional local verification company creating software and design jobs.'});
const jobData={title:prefix+' Software engineer',department:'Engineering',city:'Salem',workMode:'Hybrid',employmentType:'Full-time',description:'Build reliable software with our engineering team, review code and deliver useful features for customers.',requirements:'TypeScript, SQL and clear written communication are required.',benefits:'Flexible working hours.',skills:['TypeScript','SQL'],experienceMin:1,experienceMax:5,salaryMin:600000,salaryMax:1000000,salaryPeriod:'year',deadline:''};
async function upload(client:Client,label:string){const pdf=await PDFDocument.create();pdf.addPage().drawText(label);const bytes=Buffer.from(await pdf.save()),form=new FormData();form.set('file',new File([bytes],'resume.pdf',{type:'application/pdf'}));return {...await client.json<{id:string}>(api+'/resumes',201,'Upload private resume','POST',form),bytes};}
const profileData=(name:string)=>({name,phone:'+919123456789',headline:'Software engineer',city:'Salem',summary:'Private applicant summary.',skills:['TypeScript'],experienceYears:3,experience:'Three years building web apps.',education:'Computer science degree',portfolio:'https://example.com/work',linkedin:'',availability:'30 days',workMode:'Hybrid'});
try{
 await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM portal_rate_limit');await db.query('DELETE FROM studio_limits');
 await admin.json('/api/auth/sign-in/email',200,'Admin signs in','POST',config.users.admin);
 await expected(await anon.call(api+'/bootstrap'),401,'Anonymous cannot open an applicant account');
 await expected(await anon.call('/api/portal-auth/sign-up/email','POST',{},'https://evil.invalid'),403,'Cross-origin signup blocked');
 for(const [client,key] of [[seeker,'seeker'],[second,'second'],[employer,'employer'],[outsider,'outsider']] as const)await signUp(client,key);
 eq((await db.query('SELECT count(*)::int AS count FROM "user" WHERE id=ANY($1::text[])',[Object.values(accounts).map(a=>a.id)])).rows[0].count,0,'Public signup creates no staff account');
 await expected(await seeker.call(staff+'/bootstrap'),401,'Applicant session cannot enter staff workspace');
 await expected(await admin.call(api+'/bootstrap'),401,'Staff session does not impersonate applicant');
 await limited.json('/api/auth/sign-in/email',200,'Ungranted staff sign-in','POST',config.users.sales);
 await expected(await limited.call(staff+'/bootstrap'),403,'Staff without module access is denied');
 for(const key of ['member','member2'])await db.query('UPDATE "user" SET modules=ARRAY[\'opportunities\'] WHERE id=$1',[config.users[key].id]);
 await publisher.json('/api/auth/sign-in/email',200,'Approved individual signs in','POST',config.users.member2);
 await colleague.json('/api/auth/sign-in/email',200,'Another approved individual signs in','POST',config.users.member);
 eq((await publisher.json<{canAdmin:boolean}>(staff+'/bootstrap')).canAdmin,false,'Posting grant does not confer admin powers');
 await expected(await employer.call(api+'/companies','POST',{data:companyData(prefix+' Public company',accounts.employer.email),revision:0}),403,'Public signup cannot create a company workspace');
 const c=await admin.json<Company>(staff+'/companies',201,'Admin adds approved company','POST',{data:companyData(prefix+' Company','company@studio-test.local'),revision:0});
 eq(c.status,'approved','Admin company is approved');
 // Existing company memberships are historical fixtures; they must never grant publishing access.
 for(const key of ['employer','outsider'])await db.query("INSERT INTO portal_memberships(company_id,user_id,role) VALUES($1,$2,'owner')",[c.id,accounts[key].id]);
 await expected(await employer.call(api+'/jobs','POST',{companyId:c.id,revision:0,data:jobData,publish:true,role:'admin',modules:['opportunities']}),403,'Even an approved company owner cannot self-grant posting permission');
 await expected(await employer.call(api+'/companies/'+c.id,'PUT',{revision:c.revision,data:c.data}),403,'Company ownership cannot manage posting setup');
 await expected(await employer.call(api+'/companies/'+c.id+'/invite','POST',{email:accounts.outsider.email,role:'owner'}),403,'Public company owner cannot invite new publishers');
 await expected(await limited.call(staff+'/jobs','POST',{companyId:c.id,revision:0,data:jobData,publish:true}),403,'Ungranted staff cannot publish');
 const pending=await publisher.json<Company>(staff+'/companies',201,'Approved individual may prepare company details for admin review','POST',{data:companyData(prefix+' Pending company','pending@studio-test.local'),revision:0});
 eq(pending.status,'pending','Individual cannot self-approve a company');
 await expected(await publisher.call(staff+'/companies/'+pending.id+'/review','POST',{revision:pending.revision,status:'approved',note:''}),403,'Individual cannot approve company');
 await expected(await publisher.call(staff+'/jobs','POST',{companyId:pending.id,revision:0,data:jobData,publish:true}),422,'Unapproved company cannot publish');
 const incomplete=await publisher.json<Job>(staff+'/jobs',201,'Incomplete draft permitted','POST',{companyId:c.id,revision:0,data:{...jobData,title:prefix+' Draft',description:'',requirements:'',skills:[]},publish:false});
 await expected(await publisher.call(staff+'/jobs/'+incomplete.id,'PUT',{companyId:c.id,revision:incomplete.revision,data:incomplete.draft,publish:true}),422,'Incomplete draft cannot publish');
 let job=await publisher.json<Job>(staff+'/jobs',201,'Approved individual publishes first opportunity','POST',{companyId:c.id,revision:0,data:jobData,publish:true});
 const secondJob=await publisher.json<Job>(staff+'/jobs',201,'Approved individual publishes another opportunity','POST',{companyId:c.id,revision:0,data:{...jobData,title:prefix+' Second role'},publish:true});
 eq(job.staff_created_by,config.users.member2.id,'Original individual poster is recorded');eq(job.created_by,null,'Posting uses approved staff account');
 const staffJob=await admin.json<Job>(staff+'/jobs',201,'NammaOffice admin publishes opportunity','POST',{companyId:c.id,revision:0,data:{...jobData,title:prefix+' Admin role'},publish:true});
 for(const [route,method,body] of [[api+'/jobs/'+job.id,'PUT',{companyId:c.id,revision:job.revision,data:jobData,publish:true}],[api+'/jobs/'+job.id+'/close','POST',{revision:job.revision}]] as const)await expected(await employer.call(route,method,body),403,'Public membership cannot edit or close postings');
 const publicHTML=await(await expected(await anon.call('/opportunities/jobs/'+job.slug),200,'Published role is public')).text();eq(publicHTML.includes(config.users.member2.email),false,'Poster email is private');
 const login=await expected(await anon.call('/portal/apply/'+job.slug),200,'Applying keeps the job context at applicant sign-in');const loginHTML=await login.text();assert(loginHTML.includes('Applicant sign in')&&loginHTML.includes(job.draft.title));checks++;
 await expected(await seeker.call(api+'/jobs/'+job.id+'/apply','POST',{profileRevision:0,jobRevision:job.published_revision,consent:true}),422,'Applicants need a completed profile');
 const invalid=new FormData();invalid.set('file',new File(['invalid'],'fake.pdf',{type:'application/pdf'}));await expected(await seeker.call(api+'/resumes','POST',invalid),422,'PDF contents validated');
 const first=await upload(seeker,'Original submitted resume'),other=await upload(second,'Another applicant resume');
 await expected(await second.call(api+'/resumes/'+first.id),404,'Another applicant cannot read private resume');await expected(await anon.call(api+'/resumes/'+first.id),401,'Private resume requires sign-in');
 await expected(await seeker.call(api+'/profile','PUT',{revision:0,data:profileData('Applicant'),resumeId:other.id}),422,'Resume ownership enforced');
 let profile=await seeker.json<Profile>(api+'/profile',200,'Save complete applicant profile','PUT',{revision:0,data:profileData('Original candidate'),resumeId:first.id});
 await expected(await seeker.call(api+'/profile','PUT',{revision:0,data:profileData('Stale'),resumeId:first.id}),409,'Profile revision enforced');
 await expected(await seeker.call(api+'/jobs/'+job.id+'/apply','POST',{profileRevision:profile.revision,jobRevision:job.published_revision,consent:false}),422,'Sharing consent required');
 await expected(await seeker.call(api+'/jobs/'+job.id+'/apply','POST',{profileRevision:0,jobRevision:job.published_revision,consent:true}),409,'Stale profile cannot be submitted');
 const applicationInput={profileRevision:profile.revision,jobRevision:job.published_revision,consent:true};
 await expected(await seeker.call(api+'/jobs/'+job.id+'/apply','POST',applicationInput,'https://evil.invalid'),403,'Cross-origin application rejected');
 const submissions=await Promise.all([seeker.json<{id:string}>(api+'/jobs/'+job.id+'/apply',201,'Apply to opportunity','POST',applicationInput),seeker.json<{id:string}>(api+'/jobs/'+job.id+'/apply',201,'Concurrent duplicate application','POST',applicationInput)]);
 const applicationId=submissions[0].id;eq(submissions[1].id,applicationId,'Duplicate applications deduplicate');
 const submitted=await publisher.json<Application>(staff+'/applications/'+applicationId);eq(submitted.profile_snapshot.email,accounts.seeker.email,'Poster receives submitted contact details');
 eq(Buffer.from(await(await publisher.call(staff+'/applications/'+applicationId+'/resume')).arrayBuffer()),first.bytes,'Poster receives exact submitted resume');
 await admin.json(staff+'/applications/'+applicationId,200,'Authorised admin retains oversight');
 for(const client of [colleague])for(const suffix of ['', '/resume'])await expected(await client.call(staff+'/applications/'+applicationId+suffix),404,'Other approved individuals cannot read applicants');
 for(const client of [employer,outsider])for(const suffix of ['', '/resume'])await expected(await client.call(api+'/applications/'+applicationId+suffix),404,'Company ownership does not grant applicant access');
 await expected(await colleague.call(staff+'/applications/'+applicationId+'/status','POST',{revision:1,status:'reviewing'}),404,'Non-poster cannot change application stage');
 eq((await colleague.json<{total:number}>(staff+'/applications?companyId='+c.id)).total,0,'Colleague applicant list is private');
 eq((await employer.json<{total:number}>(api+'/applications?companyId='+c.id)).total,0,'Company owner has no staff-poster applicants');
 const colleagueView=await colleague.json<Job>(staff+'/jobs/'+job.id);eq(colleagueView.can_review_applications,false,'Applicant action is hidden for non-poster');eq(colleagueView.application_count,undefined,'Applicant count is private');
 const replacement=await upload(seeker,'Replacement future resume');profile=await seeker.json<Profile>(api+'/profile',200,'Update private profile','PUT',{revision:profile.revision,data:profileData('Updated candidate'),resumeId:replacement.id});
 eq((await publisher.json<Application>(staff+'/applications/'+applicationId)).profile_snapshot.name,'Original candidate','Submitted profile does not change');
 eq(Buffer.from(await(await publisher.call(staff+'/applications/'+applicationId+'/resume')).arrayBuffer()),first.bytes,'Submitted resume does not change');
 const secondApplication=await seeker.json<{id:string}>(api+'/jobs/'+secondJob.id+'/apply',201,'Apply to another opportunity with updated resume','POST',{profileRevision:profile.revision,jobRevision:secondJob.published_revision,consent:true});
 eq((await publisher.json<{total:number}>(staff+'/applications?companyId='+c.id)).total,2,'Poster sees applicants across their own postings');
 job=await publisher.json<Job>(staff+'/jobs/'+job.id,200,'Save private job edits','PUT',{companyId:c.id,revision:job.revision,data:{...jobData,title:'PRIVATE '+prefix},publish:false});
 eq((await(await anon.call('/opportunities/jobs/'+job.slug)).text()).includes('PRIVATE '+prefix),false,'Draft edits are not public');
 await expected(await publisher.call(staff+'/jobs/'+job.id,'PUT',{companyId:c.id,revision:job.revision-1,data:jobData,publish:true}),409,'Job revision is checked');
 await expected(await seeker.call(api+'/applications/'+applicationId+'/status','POST',{revision:1,status:'hired'}),422,'Applicant cannot hire themselves');
 await expected(await publisher.call(staff+'/applications/'+applicationId+'/status','POST',{revision:1,status:'hired'}),422,'Hiring stages cannot be skipped');
 for(const status of ['reviewing','shortlisted','interview','offered','hired']){const current=await publisher.json<Application>(staff+'/applications/'+applicationId);await publisher.json(staff+'/applications/'+applicationId+'/status',200,'Poster updates hiring stage','POST',{revision:current.revision,status,note:'Shared update'});}
 eq((await seeker.json<Application>(api+'/applications/'+applicationId)).status,'hired','Applicant sees hiring outcome');
 const legacy=await admin.json<Job>(staff+'/jobs',201,'Create isolated historical-posting fixture','POST',{companyId:c.id,revision:0,data:{...jobData,title:prefix+' Historical role'},publish:true});
 await db.query('UPDATE portal_jobs SET created_by=$2,staff_created_by=NULL WHERE id=$1',[legacy.id,accounts.employer.id]);
 const legacyApplication=await seeker.json<{id:string}>(api+'/jobs/'+legacy.id+'/apply',201,'Apply to existing historical opportunity','POST',{profileRevision:profile.revision,jobRevision:legacy.published_revision,consent:true});
 await employer.json(api+'/applications/'+legacyApplication.id,200,'Original historical poster retains their applicants');
 await expected(await outsider.call(api+'/applications/'+legacyApplication.id),404,'Other historical company owner cannot read applicant');
 await expected(await employer.call(api+'/jobs/'+legacy.id,'PUT',{companyId:c.id,revision:legacy.revision,data:jobData,publish:true}),403,'Historical poster still needs an explicit module grant to post');
 await db.query('UPDATE portal_memberships SET active=false WHERE company_id=$1 AND user_id=$2',[c.id,accounts.employer.id]);
 await expected(await employer.call(api+'/applications/'+legacyApplication.id+'/resume'),404,'Revoked membership removes historical resume access');
 await db.query('UPDATE portal_memberships SET active=true WHERE company_id=$1 AND user_id=$2',[c.id,accounts.employer.id]);
 // A request authorised before a grant is revoked must recheck it after acquiring the policy lock.
 const lock=await db.connect();let queued:Promise<Response>|undefined;
 try{await lock.query('BEGIN');await lock.query('SELECT pg_advisory_xact_lock(934879)');queued=publisher.call(staff+'/jobs','POST',{companyId:c.id,revision:0,data:{...jobData,title:prefix+' Queued denied role'},publish:true});let waiting=false;for(let i=0;i<100;i++){if((await db.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory' AND query LIKE '%934879%'")).rowCount){waiting=true;break;}await new Promise(r=>setTimeout(r,20));}assert(waiting);checks++;await lock.query('UPDATE "user" SET modules=\'{}\' WHERE id=$1',[config.users.member2.id]);await lock.query('COMMIT');await expected(await queued,403,'Queued publish rechecks revoked module');}finally{await lock.query('ROLLBACK');lock.release();if(queued)await queued;}
 await expected(await publisher.call(staff+'/applications/'+applicationId+'/resume'),403,'Revoked grant removes applicant access');
 await db.query('UPDATE "user" SET modules=ARRAY[\'opportunities\'] WHERE id=$1',[config.users.member2.id]);
 await publisher.json(staff+'/jobs/'+job.id+'/close',200,'Approved poster closes opportunity','POST',{revision:job.revision});
 await expected(await second.call(api+'/jobs/'+job.id+'/apply','POST',{profileRevision:0,jobRevision:job.published_revision,consent:true}),410,'Closed opportunity cannot accept applications');
 await expected(await anon.call('/opportunities/jobs/'+job.slug),200,'Closed role retains its reference page');
 const deletionPath=staff+'/jobs/'+secondJob.id, payload={revision:secondJob.revision};
 await expected(await colleague.call(deletionPath,'DELETE',payload),403,'Other staff cannot delete the posting');
 await expected(await seeker.call(api+'/jobs/'+secondJob.id,'DELETE',payload),403,'Applicants cannot delete the posting');
 await expected(await admin.call(deletionPath,'DELETE',{revision:secondJob.revision+1}),409,'Deletion checks revision');
 await expected(await admin.call(deletionPath,'DELETE',payload),200,'Admin can remove a live posting');
 await expected(await admin.call(deletionPath),404,'Deleted job cannot be opened in admin');
 await expected(await publisher.call(deletionPath,'PUT',{companyId:c.id,...payload,data:jobData,publish:true}),404,'Deleted job cannot be republished');
 eq((await admin.json<{total:number}>(staff+'/jobs?q='+encodeURIComponent(secondJob.draft.title))).total,0,'Removed from job list');
 await expected(await second.call(api+'/jobs/'+secondJob.id+'/apply','POST',{profileRevision:0,jobRevision:secondJob.published_revision,consent:true}),410,'Deleted job cannot accept applications');
 await expected(await seeker.call(api+'/applications/'+secondApplication.id),200,'Applicant retains submission');
 await expected(await publisher.call(staff+'/applications/'+secondApplication.id+'/resume'),200,'Poster retains resume access');
 await expected(await publisher.call(staff+'/jobs/'+incomplete.id,'DELETE',{revision:incomplete.revision}),200,'Original poster can delete a draft');
 await expected(await publisher.call(staff+'/users/'+accounts.seeker.id+'/status','POST',{disabled:true,note:'Denied'}),403,'Posting grant cannot suspend applicants');
 await admin.json(staff+'/users/'+accounts.outsider.id+'/status',200,'Admin suspends public account','POST',{disabled:true,note:'Local verification'});await expected(await outsider.call(api+'/bootstrap'),401,'Disabled public session is rejected');
 const notifications=(await db.query("SELECT staff_id,user_id FROM portal_mail WHERE kind='application' AND dedupe_key LIKE $1",['application:'+applicationId+':%'])).rows;eq(notifications,[{staff_id:config.users.member2.id,user_id:null}],'Only original poster receives applicant alert');
 const {queuePortalMail,processPortalMail}=await import('../../lib/portal/mail'),legacyKey=`application:${applicationId}:${accounts.employer.id}`;
 await queuePortalMail({key:legacyKey,email:accounts.employer.email,userId:accounts.employer.id,companyId:c.id,kind:'application',subject:'Old company alert',message:'Local verification only.',path:'/portal/hiring'});
 for(let i=0;i<8;i++)if(!await processPortalMail())break;
 eq(Boolean((await db.query('SELECT cancelled_at FROM portal_mail WHERE dedupe_key=$1',[legacyKey])).rows[0].cancelled_at),true,'Old team alert is cancelled');
 eq(Number((await db.query('SELECT count(*) FROM portal_mail WHERE sent_at IS NULL AND cancelled_at IS NULL AND attempts>=8')).rows[0].count),0,'Local mail delivery succeeds');
 await writeFile('.local/job-portal-fixture.json',JSON.stringify({prefix,accounts,companyId:c.id,managedCompanyId:c.id,staffJobId:staffJob.id,staffJobSlug:staffJob.slug,applicationId,jobId:job.id,jobSlug:job.slug,legacyJobId:legacy.id,legacyApplicationId:legacyApplication.id}),{mode:0o600});
 console.log(`PASS: ${checks} applicant onboarding, module posting, original-poster privacy, revocation and notification checks.`);
}finally{for(const user of originalStaff)await db.query('UPDATE "user" SET role=$2,modules=$3 WHERE id=$1',[user.id,user.role,user.modules]);await db.end();const {pool}=await import('../../lib/studio/db');await pool.end();}
