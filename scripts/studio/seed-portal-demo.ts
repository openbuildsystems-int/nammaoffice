/** Explicit, additive staging/local demo seed. Credentials/PDF bytes come from a private input file. */
import './env';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {hashPassword} from 'better-auth/crypto';
import {PDFDocument} from 'pdf-lib';
import {pool,transaction} from '../../lib/studio/db';
import {baseURL} from '../../lib/studio/config';
import {deadlineAt,consentVersion,nextApplicationStatuses} from '../../lib/portal/model';
import {isPortalDemoHost,isPortalDemoEmail} from '../../lib/portal/demo';
import {demoSeedKey,demoUsers,demoProfiles,demoCompanies,demoJobs,demoApplications,demoStatusPath,demoId,companyData} from './portal-demo-data';
const inputPath=process.argv[process.argv.indexOf('--input')+1];
assert(process.argv.includes('--input')&&inputPath,'Supply a private --input JSON file.');
const host=new URL(baseURL()).hostname,dbname=new URL(process.env.DATABASE_URL!).pathname.slice(1);
assert(isPortalDemoHost(baseURL()),'Demo seed is restricted to staging or local verification.');
assert(host==='staging.nammaoffice.com'?dbname==='nammaoffice'&&process.argv.includes('--allow-staging'):dbname.startsWith('nammaoffice_verify_'),'Use the staging flag or an isolated verification database.');
const input=JSON.parse(await readFile(inputPath,'utf8')) as {users:{key:string;email:string;password:string}[];resumes:Record<string,string>};
assert.equal(input.users.length,demoUsers.length);
const passwords=new Map<string,string>();
for(const user of demoUsers){const supplied=input.users.find(u=>u.key===user.key);assert(supplied&&supplied.email===user.email&&isPortalDemoEmail(supplied.email));assert(supplied.password.length>=12&&supplied.password.length<=64);passwords.set(user.key,await hashPassword(supplied.password));}
const resumes=new Map<string,Buffer>();
for(const profile of demoProfiles){const content=Buffer.from(input.resumes[profile.key]||'','base64');assert(content.length>500&&content.length<5242880);assert((await PDFDocument.load(content)).getPageCount()>0);resumes.set(profile.key,content);}
const jobs=demoJobs(),id=(key:string)=>demoId(key),uid=(key:string)=>id('user:'+key),cid=(key:string)=>id('company:'+key),jid=(key:string)=>id('job:'+key),rid=(key:string)=>id('resume:'+key);
const at=(days:number)=>new Date(Date.now()-days*86400000);
try{const result=await transaction(async db=>{
 await db.query('SELECT pg_advisory_xact_lock(934879)');
 if((await db.query('SELECT 1 FROM studio_meta WHERE key=$1',[demoSeedKey])).rowCount)return {alreadySeeded:true,message:'Existing demo data and test progress preserved.'};
 assert.equal((await db.query(`SELECT id FROM "user" WHERE lower(email)=ANY($1::text[]) UNION ALL SELECT id FROM portal_user WHERE lower(email)=ANY($1::text[])`,[demoUsers.map(u=>u.email)])).rowCount,0,'Demo emails already exist without the seed registry. Refusing to overwrite accounts.');
 for(const [index,u] of demoUsers.entries()){
  if(u.realm==='staff'){
   await db.query('INSERT INTO "user"(id,name,email,"emailVerified","createdAt","updatedAt",role,disabled,modules,"activatedAt") VALUES($1,$2,$3,true,$4,$4,$5,false,ARRAY[\'opportunities\'],$4)',[uid(u.key),u.name,u.email,at(21),u.role]);
   await db.query('INSERT INTO account(id,"accountId","providerId","userId",password,"createdAt","updatedAt") VALUES($1,$2,\'credential\',$2,$3,now(),now())',[id('account:'+u.key),uid(u.key),passwords.get(u.key)]);
  }else{
   await db.query('INSERT INTO portal_user(id,name,email,"emailVerified","createdAt","updatedAt",last_login_at) VALUES($1,$2,$3,true,$4,$4,$5)',[uid(u.key),u.name,u.email,at(20-index/4),u.key==='new-seeker'||u.key==='invitee'?null:at(index%6+1)]);
   await db.query('INSERT INTO portal_account(id,"accountId","providerId","userId",password) VALUES($1,$2,\'credential\',$2,$3)',[id('account:'+u.key),uid(u.key),passwords.get(u.key)]);
   await db.query('INSERT INTO portal_events(kind,user_id,detail,created_at) VALUES(\'signup\',$1,$2,$3)',[uid(u.key),JSON.stringify({demo:true,seed:demoSeedKey}),at(20-index/4)]);
   if(!['new-seeker','invitee'].includes(u.key))for(const day of [12+index%4,index%6+1])await db.query('INSERT INTO portal_events(kind,user_id,detail,created_at) VALUES(\'login\',$1,$2,$3)',[uid(u.key),JSON.stringify({demo:true,seed:demoSeedKey}),at(day)]);
  }
 }
 for(const c of demoCompanies){
  await db.query('INSERT INTO portal_companies(id,name,data,status,created_by,staff_created_by,reviewed_by,reviewed_at,review_note,created_at,is_demo) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,true)',[cid(c.key),c.name,JSON.stringify(companyData(c)),c.status,c.staff?null:uid(c.owner),c.staff?uid('editor'):null,c.status==='pending'?null:uid('admin'),c.status==='pending'?null:at(16),c.status==='rejected'?'Sample review: provide an accurate company website and clearer business description, then save to resubmit.':'',at(18)]);
  for(const [key,role] of [[c.owner,'owner'],...(c.recruiter?[[c.recruiter,'recruiter']]:[])])await db.query('INSERT INTO portal_memberships(company_id,user_id,role,created_at) VALUES($1,$2,$3,$4)',[cid(c.key),uid(key!),role,at(18)]);
  await db.query('INSERT INTO portal_events(kind,staff_id,company_id,detail,created_at) VALUES(\'company.demo-seeded\',$1,$2,$3,$4)',[uid('admin'),cid(c.key),JSON.stringify({demo:true,status:c.status}),at(17)]);
 }
 for(const [index,j] of jobs.entries()){
  const c=demoCompanies.find(c=>c.key===j.company)!,published=j.status!=='draft';
  await db.query('INSERT INTO portal_jobs(id,company_id,slug,draft,published,status,revision,published_revision,created_by,staff_created_by,published_at,closes_at,created_at) VALUES($1,$2,$3,$4,$5,$6,1,$7,$8,$9,$10,$11,$12)',[jid(j.key),cid(j.company),'demo-'+j.key,JSON.stringify(j.data),published?JSON.stringify(j.data):null,j.status,published?1:null,c.staff?null:uid(index%2&&c.recruiter?c.recruiter:c.owner),c.staff?uid('editor'):null,published?at(15-index/50):null,deadlineAt(j.data.deadline),at(16-index/50)]);
 }
 for(const p of demoProfiles){const content=resumes.get(p.key)!;await db.query('INSERT INTO portal_resumes(id,owner_id,filename,content,sha256,created_at) VALUES($1,$2,$3,$4,$5,$6)',[rid(p.key),uid(p.key),'NammaOffice_Demo_'+p.key+'_Resume.pdf',content,createHash('sha256').update(content).digest('hex'),at(14)]);await db.query('INSERT INTO portal_profiles(user_id,data,resume_id,created_at) VALUES($1,$2,$3,$4)',[uid(p.key),JSON.stringify(p.data),rid(p.key),at(14)]);}
 let applications=0;
 for(const [key,entries] of Object.entries(demoApplications))for(const [jobKey,status] of entries){
  const j=jobs.find(j=>j.key===jobKey)!,c=demoCompanies.find(c=>c.key===j.company)!,p=demoProfiles.find(p=>p.key===key)!,u=demoUsers.find(u=>u.key===key)!;
  const aid=id('application:'+key+':'+jobKey),path=demoStatusPath(status),submitted=at(10+applications%4);
  assert(j.status!=='draft');assert(c.owner!==key,'Cannot apply to own company');
  for(let i=1;i<path.length;i++)assert(path[i]==='withdrawn'||nextApplicationStatuses(path[i-1]).includes(path[i]));
  await db.query('INSERT INTO portal_applications(id,job_id,applicant_id,profile_snapshot,job_snapshot,resume_id,cover_note,consent_version,status,revision,submitted_at,updated_at) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)',[aid,jid(j.key),uid(key),JSON.stringify({...p.data,email:u.email}),JSON.stringify({...j.data,companyName:c.name}),rid(key),'Fictional application for testing. Please review the sample profile and attached demonstration resume.',consentVersion,status,path.length,submitted,new Date(+submitted+(path.length-1)*3600000)]);
  for(const [step,stage] of path.entries())await db.query('INSERT INTO portal_events(kind,user_id,company_id,job_id,application_id,detail,created_at) VALUES($1,$2,$3,$4,$5,$6,$7)',[step?'application.status':'application.submitted',uid(step&&stage!=='withdrawn'?c.recruiter||c.owner:key),cid(c.key),jid(j.key),aid,JSON.stringify({status:stage,note:step?'Sample hiring-team update: '+stage+'. Demonstration only.':'',demo:true}),new Date(+submitted+step*3600000)]);
  applications++;
 }
 // Initial inbox messages make the notification experience visible without any outgoing mail.
 for(const u of demoUsers){const staff=u.realm==='staff';await db.query('INSERT INTO portal_mail(id,dedupe_key,email,user_id,staff_id,kind,subject,message,url,expires_at,is_demo) VALUES($1,$2,$3,$4,$5,\'demo-welcome\',\'Welcome to your NammaOffice demo workspace\',$6,$7,now()+interval \'120 days\',true)',[id('welcome:'+u.key),'demo-welcome:'+u.key,u.email,staff?null:uid(u.key),staff?uid(u.key):null,u.purpose+'. All profiles, companies and applications in this sample set are fictional. Your demo notifications will appear here.',baseURL()+(staff?'/admin/opportunities':u.key.startsWith('owner')||u.key.startsWith('recruiter')?'/portal/hiring':'/portal/profile')]);}
 const counts={users:demoUsers.length,staffUsers:2,portalUsers:16,companies:demoCompanies.length,jobs:jobs.length,openJobs:24,profiles:demoProfiles.length,applications};
 await db.query('INSERT INTO studio_meta(key,value) VALUES($1,$2)',[demoSeedKey,JSON.stringify({createdAt:new Date().toISOString(),counts,users:demoUsers.map(u=>({id:uid(u.key),email:u.email,realm:u.realm})),companies:demoCompanies.map(c=>cid(c.key)),jobs:jobs.map(j=>jid(j.key))})]);
 return {alreadySeeded:false,...counts};
});console.log(JSON.stringify(result));}finally{await pool.end();}
