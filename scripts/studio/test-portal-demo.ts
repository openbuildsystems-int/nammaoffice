import './env';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {pool} from '../../lib/studio/db';
import {auth} from '../../lib/studio/auth';
import {portalAuth} from '../../lib/portal/auth';
import {baseURL} from '../../lib/studio/config';
import {demoId,demoUsers,demoProfiles,demoSeedKey} from './portal-demo-data';
import {isPortalDemoHost} from '../../lib/portal/demo';
const input=JSON.parse(await readFile(process.argv[process.argv.indexOf('--input')+1],'utf8')) as {users:{key:string;email:string;password:string}[]};
const readonly=process.argv.includes('--read-only'),host=new URL(baseURL()).hostname;
assert(isPortalDemoHost(baseURL()));assert(readonly||host==='127.0.0.1'&&new URL(process.env.DATABASE_URL!).pathname.startsWith('/nammaoffice_verify_'));
let checks=0;const ok=(test:unknown,label:string)=>{assert(test,label);checks++;},id=(key:string)=>demoId(key),uid=(key:string)=>id('user:'+key),cid=(key:string)=>id('company:'+key),jid=(key:string)=>id('job:'+key);
const clients=new Map<string,Client>(),sessionTokens:{staff:boolean;token:string}[]=[];
class Client{cookie='';constructor(public staff=false){}async call(path:string,method='GET',body?:unknown){return fetch(new URL(path,process.env.CMS_CHECK_URL||baseURL()),{method,redirect:'manual',headers:{origin:baseURL(),cookie:this.cookie,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});}async data(path:string,status=200,method='GET',body?:unknown){const r=await this.call(path,method,body);ok(r.status===status,`${path}: expected ${status}, got ${r.status} ${r.status===status?'':await r.text()}`);return status===200||status===201?r.json():null;}}
const path=(key:string)=>clients.get(key)!.staff?'/api/studio/job-portal':'/api/portal';
try{
 const registry=(await pool.query('SELECT value FROM studio_meta WHERE key=$1',[demoSeedKey])).rows[0]?.value;ok(registry?.counts.applications===36,'Seed registry complete');
 for(const definition of demoUsers){
  const u=input.users.find(u=>u.key===definition.key)!;assert(u.email===definition.email);
  const staff=definition.realm==='staff',r=await(staff?auth:portalAuth).api.signInEmail({body:{email:u.email,password:u.password},asResponse:true});
  ok(r.status===200,'Password accepted for '+u.key);
  const body=await r.json();ok(body.user.id===uid(u.key),'Correct account for '+u.key);sessionTokens.push({staff,token:body.token});
  const client=new Client(staff);client.cookie=r.headers.getSetCookie().map(s=>s.split(';')[0]).join('; ');clients.set(u.key,client);
  const boot=await client.data(path(u.key)+'/bootstrap');ok(boot.user.email===u.email,'Authenticated HTTP session for '+u.key);
  const inbox=await client.data(path(u.key)+'/demo-mail');ok(inbox.length>0,'Own inbox seeded for '+u.key);
  if(staff){ok(boot.canAdmin===(u.key==='admin'),'Admin and editor separate');await client.data('/api/studio/proposals',403);}
  else await client.data('/api/studio/users',401);
 }
 const seeker=clients.get('seeker-tech')!,owner=clients.get('owner-tech')!,recruiter=clients.get('recruiter-tech')!,other=clients.get('owner-services')!,admin=clients.get('admin')!,editor=clients.get('editor')!,pending=clients.get('owner-pending')!;
 const a=id('application:seeker-tech:frontend');
 const detail=await owner.data('/api/portal/applications/'+a);ok(detail.profile_snapshot.email==='seeker-tech@demo.nammaoffice.test','Owner sees submitted applicant contact');
 ok(detail.profile_snapshot.phone===demoProfiles.find(p=>p.key==='seeker-tech')!.data.phone,'Owner sees submitted phone');
 const resume=await owner.call('/api/portal/applications/'+a+'/resume');ok(resume.status===200&&(await resume.text()).startsWith('%PDF'),'Original poster downloads submitted sample PDF');await recruiter.data('/api/portal/applications/'+a+'/resume',404);
 await other.data('/api/portal/applications/'+a,404);await other.data('/api/portal/resumes/'+id('resume:seeker-tech'),404);await recruiter.data('/api/portal/companies/'+cid('tech')+'/team',404);
 await editor.data('/api/studio/job-portal/companies/'+cid('pending')+'/review',403,'POST',{revision:1,status:'approved',note:''});
 const draft=await pending.data('/api/portal/jobs/'+jid('pending-designer'));await pending.data('/api/portal/jobs/'+draft.id,403,'PUT',{revision:draft.revision,companyId:cid('pending'),data:draft.draft,publish:true});
 await owner.data('/api/portal/companies/'+cid('tech')+'/invite',403,'POST',{email:'real-person@example.com',role:'recruiter'});
 const anon=new Client();await anon.data('/api/portal/demo-mail',401);await seeker.data('/api/studio/job-portal/bootstrap',401);await admin.data('/api/portal/bootstrap',401);
 const publicHTML=await(await anon.call('/opportunities/jobs/demo-qa')).text();ok(publicHTML.includes('Demo job.'),'Public demo disclosure');ok(!publicHTML.includes('owner-tech@demo.nammaoffice.test'),'Hiring contact not public');
 const ready=await seeker.data('/api/portal/profile');ok(ready.resume_filename?.endsWith('.pdf'),'Saved resume in profile');
 const newProfile=await clients.get('new-seeker')!.data('/api/portal/profile');ok(newProfile===null,'Empty profile ready for onboarding');
 const dual=await clients.get('owner-learning')!.data('/api/portal/bootstrap');ok(dual.profile&&dual.companies.length===1,'Dual seeker/employer role supported');
 if(!readonly){
  const application=await seeker.data('/api/portal/jobs/'+jid('qa')+'/apply',201,'POST',{profileRevision:ready.revision,jobRevision:1,consent:true,coverNote:'Demo verification application.'});
  const duplicate=await seeker.data('/api/portal/jobs/'+jid('qa')+'/apply',201,'POST',{profileRevision:ready.revision,jobRevision:1,consent:true});ok(application.id===duplicate.id,'Application retry deduplicated');
  const original=await seeker.data('/api/portal/applications/'+application.id);
  await seeker.data('/api/portal/profile',200,'PUT',{revision:ready.revision,data:{...ready.data,headline:'Updated after applying (Demo)'},resumeId:ready.resume_id});
  const after=await recruiter.data('/api/portal/applications/'+application.id);ok(after.profile_snapshot.headline===original.profile_snapshot.headline,'Submitted snapshot remains immutable');
  for(const status of ['reviewing','shortlisted','interview','offered','hired']){const current=await recruiter.data('/api/portal/applications/'+application.id);await recruiter.data('/api/portal/applications/'+application.id+'/status',200,'POST',{revision:current.revision,status,note:'Demo verification: '+status});}
  const finished=await seeker.data('/api/portal/applications/'+application.id);ok(finished.status==='hired','Applicant sees final hire');await seeker.data('/api/portal/applications/'+application.id+'/status',422,'POST',{revision:finished.revision,status:'withdrawn'});
  const inbox=await seeker.data('/api/portal/demo-mail');ok(inbox.some((m:{subject:string})=>m.subject==='Your application has an update'),'Status update captured in demo inbox');
  const ownInbox=await clients.get('seeker-accounts')!.data('/api/portal/demo-mail');ok(!ownInbox.some((m:{path:string})=>m.path.includes(application.id)),'Inboxes isolated by recipient');
  const invitee=clients.get('invitee')!;await admin.data('/api/studio/job-portal/companies/'+cid('tech')+'/invite',200,'POST',{email:'invitee@demo.nammaoffice.test',role:'recruiter'});
  const invited=(await invitee.data('/api/portal/demo-mail')).find((m:{path:string})=>m.path?.includes('/portal/invitations?'));ok(invited,'Invitation visible only in recipient inbox');const token=new URL(invited.path,baseURL()).searchParams.get('token');
  await clients.get('new-seeker')!.data('/api/portal/invitations?token='+token,404);await invitee.data('/api/portal/invitations',200,'POST',{token});ok((await invitee.data('/api/portal/bootstrap')).companies.some((c:{id:string})=>c.id===cid('tech')),'Invitee joined company');
  const pendingCompany=(await admin.data('/api/studio/job-portal/companies?q=Demo%20Vaigai')).items[0];await admin.data('/api/studio/job-portal/companies/'+cid('pending')+'/review',200,'POST',{revision:pendingCompany.revision,status:'approved',note:'Demo verification approval'});
  await pending.data('/api/portal/jobs/'+draft.id,403,'PUT',{revision:draft.revision,companyId:cid('pending'),data:draft.draft,publish:true});
  await admin.data('/api/studio/job-portal/jobs/'+draft.id,200,'PUT',{revision:draft.revision,companyId:cid('pending'),data:draft.draft,publish:true});
  ok((await anon.call('/opportunities/jobs/demo-pending-designer')).status===200,'Authorised admin publishes after company approval');
  const realJob=(await pool.query("SELECT j.id,j.published_revision FROM portal_jobs j JOIN portal_companies c ON c.id=j.company_id WHERE NOT c.is_demo AND c.status='approved' AND j.status='published' AND (j.closes_at IS NULL OR j.closes_at>now()) LIMIT 1")).rows[0];
  if(realJob)await seeker.data('/api/portal/jobs/'+realJob.id+'/apply',422,'POST',{profileRevision:ready.revision,jobRevision:realJob.published_revision,consent:true});
 }
 const messages=(await pool.query("SELECT count(*)::int AS total,count(*) FILTER(WHERE NOT is_demo OR sent_at IS NOT NULL OR attempts<>0)::int AS wrong FROM portal_mail WHERE email LIKE '%@demo.nammaoffice.test'")).rows[0];ok(messages.total>=18&&messages.wrong===0,'All demo mail captured and never dispatched');
 console.log(JSON.stringify({passed:true,readonly,checks,passwordsVerified:demoUsers.length,counts:registry.counts}));
}finally{
 for(const s of sessionTokens)await pool.query(`DELETE FROM ${s.staff?'session':'portal_session'} WHERE token=$1`,[s.token]);
 await pool.end();
}
