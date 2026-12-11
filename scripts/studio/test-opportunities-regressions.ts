/** HTTP regressions for the Opportunities module. Never run against live business data. */
import './env';
import {readFile,writeFile} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {PDFDocument} from 'pdf-lib';
import {demoId} from './portal-demo-data';
const config=JSON.parse(await readFile('.local/verification.json','utf8'));
const fixture=JSON.parse(await readFile('.local/job-portal-fixture.json','utf8'));
const input=JSON.parse(await readFile(process.argv[process.argv.indexOf('--input')+1],'utf8'));
if(new URL(config.baseURL).hostname!=='127.0.0.1'||new URL(config.databaseURL).hostname!=='127.0.0.1'||!new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_')||process.env.CMS_MAIL_MODE!=='local')throw new Error('Isolated local verification with local mail required.');
const db=new Pool({connectionString:config.databaseURL}),checks:{name:string;passed:boolean;actual?:unknown}[]=[];
function check(name:string,passed:boolean,actual?:unknown){checks.push({name,passed,...(!passed?{actual}: {})});if(!passed)console.log('FAIL: '+name+' '+JSON.stringify(actual));}
class Client{
 jar=new Map<string,string>();
 async call(path:string,method='GET',data?:unknown,origin=config.baseURL){const form=data instanceof FormData;const r=await fetch(new URL(path,config.baseURL),{method,redirect:'manual',headers:{origin,cookie:[...this.jar].map(([k,v])=>k+'='+v).join('; '),...(!form?{'content-type':'application/json'}:{})},body:data===undefined?undefined:form?data:JSON.stringify(data)});for(const c of r.headers.getSetCookie()){const pair=c.split(';')[0],i=pair.indexOf('=');if(/max-age=0/i.test(c))this.jar.delete(pair.slice(0,i));else this.jar.set(pair.slice(0,i),pair.slice(i+1));}return r;}
 async expect(name:string,path:string,status:number,method='GET',data?:unknown,origin?:string){const r=await this.call(path,method,data,origin);check(name,r.status===status,r.status);return r;}
 async login(account:{email:string;password:string},staff=false){const r=await this.call(staff?'/api/auth/sign-in/email':'/api/portal-auth/sign-in/email','POST',account);if(r.status!==200)throw new Error('Fixture sign-in failed: '+r.status);}
}
const staff='/api/studio/job-portal',portal='/api/portal',admin=new Client(),poster=new Client(),other=new Client(),candidate=new Client(),demoAdmin=new Client(),demoEditor=new Client(),anon=new Client(),newAccount=new Client(),secondSession=new Client();
const demo=(key:string)=>input.users.find((u:{key:string})=>u.key===key);
try{
 for(const table of ['"rateLimit"','portal_rate_limit','studio_limits'])await db.query('DELETE FROM '+table);
 await admin.login(config.users.admin,true);await poster.login(config.users.member2,true);await other.login(config.users.member,true);await candidate.login(fixture.accounts.seeker);await demoAdmin.login(demo('admin'),true);await demoEditor.login(demo('editor'),true);
 await poster.expect('Approved poster cannot enumerate all applicant accounts',staff+'/users',403);
 await poster.expect('Approved poster cannot read administrator analytics',staff+'/metrics',403);
 await admin.expect('Authorised admin can read People',staff+'/users',200);
 await admin.expect('Authorised admin can read analytics',staff+'/metrics',200);
 const demoBoot=await(await demoEditor.call(staff+'/bootstrap')).json();check('Demo bootstrap excludes real companies',demoBoot.companies.every((c:{is_demo:boolean})=>c.is_demo));
 for(const [label,path,valid] of [
  ['Demo company listing excludes real company contacts','/companies',(x:{is_demo:boolean})=>x.is_demo],
  ['Demo job listing excludes real drafts and applicant counts','/jobs',(x:{is_demo:boolean})=>x.is_demo],
  ['Demo People excludes personal email accounts','/users',(x:{email:string})=>x.email.endsWith('@demo.nammaoffice.test')],
  ['Demo applicant lists exclude real applicant profiles','/applications',(x:{profile_snapshot:{email:string}})=>x.profile_snapshot.email.endsWith('@demo.nammaoffice.test')],
 ] as const){for(const page of [1,100000]){const body=await(await demoAdmin.call(staff+path+'?page='+page)).json();check(label+' (page '+page+')',body.items.every(valid as (x:never)=>boolean));}}
 const demoUsers=await(await demoAdmin.call(staff+'/users')).json();const expectedDemoUsers=(await db.query("SELECT count(*)::int n FROM portal_user WHERE lower(email) LIKE '%@demo.nammaoffice.test'")).rows[0].n;check('Demo People pagination count is scoped to demo accounts',demoUsers.total===expectedDemoUsers,demoUsers.total);
 const demoMetrics=await(await demoAdmin.call(staff+'/metrics')).json();check('Demo analytics account count excludes personal accounts',demoMetrics.metrics.accounts===expectedDemoUsers,demoMetrics.metrics.accounts);
 await demoAdmin.expect('Demo direct access cannot read a real job',staff+'/jobs/'+fixture.jobId,403);
 await demoAdmin.expect('Demo filters cannot reach a real company',staff+'/applications?companyId='+fixture.companyId,403);
 await other.expect('A second publisher cannot read another poster application',staff+'/applications/'+fixture.applicationId,404);
 await candidate.expect('An applicant cannot use administrator People endpoint',portal+'/users',403);
 const samplePDF=await PDFDocument.create();samplePDF.addPage().drawText('Local QA resume');const bytes=Buffer.from(await samplePDF.save());
 const email='qa-auth-'+randomUUID()+'@studio-test.local',password='Qa-pass-'+randomUUID();
 const signup=await newAccount.expect('New signup queues verification without signing in','/api/portal-auth/sign-up/email',200,'POST',{email,password,name:'QA Applicant',callbackURL:config.baseURL+'/portal/login?returnTo=%2Fportal%2Fapply%2F'+fixture.staffJobSlug});const newUser=(await signup.json()).user;
 await newAccount.expect('Unverified signup cannot read its profile',portal+'/profile',401);
 await newAccount.expect('Unverified email cannot sign in','/api/portal-auth/sign-in/email',403,'POST',{email,password});
 await newAccount.expect('Resending verification succeeds','/api/portal-auth/send-verification-email',200,'POST',{email,callbackURL:config.baseURL+'/portal/login?returnTo=%2Fportal%2Fapply%2F'+fixture.staffJobSlug});
 const mails=(await db.query("SELECT url FROM portal_mail WHERE user_id=$1 AND kind='verify' ORDER BY created_at DESC",[newUser.id])).rows;
 check('Verification messages exist in the durable local queue',mails.length>=1,mails.length);
 const verified=await newAccount.expect('Verification link redirects to the selected job sign-in',mails[0].url,302);check('Verification callback retains the selected application',new URL(verified.headers.get('location')!,config.baseURL).searchParams.get('returnTo')==='/portal/apply/'+fixture.staffJobSlug);
 await newAccount.login({email:email.toUpperCase(),password});await secondSession.login({email,password});
 const own=(await(await newAccount.call('/api/portal-auth/get-session')).json());
 const tampered=new Client();tampered.jar=new Map(newAccount.jar);for(const [k,v] of tampered.jar)if(k.includes('session_token'))tampered.jar.set(k,v.slice(0,-1)+(v.endsWith('a')?'b':'a'));
 await tampered.expect('Applicant signed cookie cannot be tampered with',portal+'/profile',401);
 const form=new FormData();form.set('file',new File([bytes],'QA résumé.pdf',{type:'application/pdf'}));const upload=await newAccount.expect('Verified applicant can upload a real PDF',portal+'/resumes',201,'POST',form);const resume=await upload.json();
 const profileData={name:'QA Applicant',phone:'+919123456789',city:'Salem',headline:'Test engineer',skills:['TypeScript']};
 const saved=await newAccount.expect('Verified applicant saves required profile details',portal+'/profile',200,'PUT',{revision:0,data:profileData,resumeId:resume.id});const profile=await saved.json();
 const file=await newAccount.expect('Applicant can download their uploaded PDF',portal+'/resumes/'+resume.id,200);check('Uploaded bytes and Unicode filename are preserved',Buffer.from(await file.arrayBuffer()).equals(bytes)&&file.headers.get('content-disposition')!.includes(encodeURIComponent('QA résumé.pdf')));
 await candidate.expect('A different applicant cannot download that PDF',portal+'/resumes/'+resume.id,404);
 await newAccount.expect('Cross-origin profile changes are rejected',portal+'/profile',403,'PUT',{revision:profile.revision,data:profileData,resumeId:resume.id},'https://untrusted.invalid');
 await newAccount.expect('Stale profile changes cannot overwrite saved details',portal+'/profile',409,'PUT',{revision:0,data:profileData,resumeId:resume.id});
 await newAccount.expect('Malformed application IDs are validation errors',portal+'/jobs/not-a-uuid/apply',422,'POST',{profileRevision:profile.revision,jobRevision:1,consent:true});
 await newAccount.expect('Invalid application pages do not trigger server errors',portal+'/applications?page=-1',422);
 const {rows:[source]}=await db.query('SELECT draft FROM portal_jobs WHERE slug=$1',[fixture.staffJobSlug]);
 const job=await(await poster.expect('Approved individual publishes without a per-job approval',staff+'/jobs',201,'POST',{companyId:fixture.companyId,revision:0,data:{...source.draft,title:'Full QA '+randomUUID()},publish:true})).json();
 const applyInput={profileRevision:profile.revision,jobRevision:job.published_revision,consent:true};
 const applications=await Promise.all([newAccount.call(portal+'/jobs/'+job.id+'/apply','POST',applyInput),newAccount.call(portal+'/jobs/'+job.id+'/apply','POST',applyInput)]);
 const ids=await Promise.all(applications.map(r=>r.json()));check('Concurrent submissions produce exactly one application',applications.every(r=>r.status===201)&&ids[0].id===ids[1].id);
 const applicationId=ids[0].id;
 await poster.expect('Original poster can read the submitted profile',staff+'/applications/'+applicationId,200);
 await other.expect('Other approved poster cannot list this applicant',staff+'/applications/'+applicationId,404);
 const outsiders=await(await other.call(staff+'/applications?jobId='+job.id)).json();check('Job-specific applicant lists respect original poster ownership',outsiders.total===0,outsiders.total);
 await demoAdmin.expect('Demo administrator cannot open personal applicant details',staff+'/applications/'+applicationId,403);
 const mail=(await db.query("SELECT kind,user_id,staff_id FROM portal_mail WHERE dedupe_key LIKE $1",['application:'+applicationId+':%'])).rows;check('Only the original poster and applicant receive new-application messages',mail.length===2&&mail.some(m=>m.staff_id===config.users.member2.id)&&mail.some(m=>m.user_id===newUser.id));
 await poster.expect('Published job can be closed',staff+'/jobs/'+job.id+'/close',200,'POST',{revision:job.revision});
 const closed=await(await anon.call('/portal/apply/'+job.slug)).text();check('A closed application link explains closure before signup',closed.includes('no longer accepting applications')&&!closed.includes('type="password"'));
 await candidate.expect('Closed jobs reject new applications',portal+'/jobs/'+job.id+'/apply',410,'POST',applyInput);
 await newAccount.expect('Existing application remains available after closing',portal+'/applications/'+applicationId,200);
 let application=await(await newAccount.call(portal+'/applications/'+applicationId)).json();
 await newAccount.expect('Applicant can withdraw a closed-job application',portal+'/applications/'+applicationId+'/status',200,'POST',{revision:application.revision,status:'withdrawn'});
 application=await(await newAccount.call(portal+'/applications/'+applicationId)).json();
 await poster.expect('A withdrawn application cannot be reopened by the poster',staff+'/applications/'+applicationId+'/status',422,'POST',{revision:application.revision,status:'reviewing'});
 await newAccount.expect('Applicant sign-out does not revoke other signed-in sessions','/api/portal-auth/sign-out',200,'POST',{});
 await secondSession.expect('Second applicant session remains usable',portal+'/profile',200);
 await secondSession.expect('Wrong current password cannot change the password','/api/portal-auth/change-password',400,'POST',{currentPassword:'WrongPass!',newPassword:password+'X',revokeOtherSessions:true});
 const reset=await anon.expect('Password reset request is accepted','/api/portal-auth/request-password-reset',200,'POST',{email,redirectTo:config.baseURL+'/portal/reset-password?returnTo=%2Fportal%2Fapply%2F'+job.slug});
 check('Password reset response does not disclose whether email exists',!JSON.stringify(await reset.json()).includes(newUser.id));
 const resetMail=(await db.query("SELECT url FROM portal_mail WHERE user_id=$1 AND kind='reset' ORDER BY created_at DESC LIMIT 1",[newUser.id])).rows[0];
 const resetRedirect=await anon.expect('Reset email link returns to the reset form',resetMail.url,302);const resetURL=new URL(resetRedirect.headers.get('location')!,config.baseURL),token=resetURL.searchParams.get('token');
 check('Password reset preserves the selected application',resetURL.searchParams.get('returnTo')==='/portal/apply/'+job.slug);
 await anon.expect('Reset accepts an eight-character password','/api/portal-auth/reset-password',200,'POST',{token,newPassword:'Good8!pw'});
 await secondSession.expect('Password reset revokes existing applicant sessions',portal+'/profile',401);
 await anon.expect('A used password reset token cannot be reused','/api/portal-auth/reset-password',400,'POST',{token,newPassword:password});
 await newAccount.login({email,password:'Good8!pw'});
 await db.query('UPDATE portal_session SET "expiresAt"=now()-interval \'1 second\' WHERE "userId"=$1',[newUser.id]);
 await newAccount.expect('Expired applicant sessions cannot read a profile',portal+'/profile',401);
 await newAccount.login({email,password:'Good8!pw'});
 await admin.expect('Administrator can suspend an applicant',staff+'/users/'+newUser.id+'/status',200,'POST',{disabled:true,note:'Local QA suspension'});
 await newAccount.expect('Suspension immediately removes applicant session access',portal+'/profile',401);
 await newAccount.expect('Suspended applicant cannot sign in','/api/portal-auth/sign-in/email',403,'POST',{email,password:'Good8!pw'});
 await admin.expect('Administrator can re-enable an applicant',staff+'/users/'+newUser.id+'/status',200,'POST',{disabled:false,note:'Local QA re-enable'});
 await newAccount.login({email,password:'Good8!pw'});await newAccount.expect('Re-enabled applicant can sign in again',portal+'/profile',200);
 const secretSession=await(await newAccount.call('/api/portal-auth/get-session')).json();check('Re-enabled login creates a fresh session',secretSession.session.token!==own.session.token);
}finally{await db.end();}
const failures=checks.filter(x=>!x.passed);await writeFile('.local/opportunities-regression-result.json',JSON.stringify({checks,passed:!failures.length},null,2));console.log(JSON.stringify({checks:checks.length,failures:failures.length,passed:!failures.length}));if(failures.length)process.exitCode=1;
