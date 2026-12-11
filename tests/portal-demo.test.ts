import test from 'node:test';
import assert from 'node:assert/strict';
import {isPortalDemoEmail,isPortalDemoHost} from '../lib/portal/demo';
import {allowedStaffEmail} from '../lib/studio/identity';
import {demoUsers,demoProfiles,demoJobs,demoApplications,demoStatusPath,demoId} from '../scripts/studio/portal-demo-data';
import {nextApplicationStatuses,applicationStatuses,profileMissing} from '../lib/portal/model';
test('demo identities match the exact reserved domain and cannot enter production staff login',()=>{
 assert(isPortalDemoEmail('Admin@demo.nammaoffice.test'));
 for(const address of ['admin@nammaoffice.com','admin@demo.nammaoffice.test.evil.com','admin@other.test'])assert(!isPortalDemoEmail(address));
 for(const origin of ['https://nammaoffice.com','https://staging.nammaoffice.com.evil.test','invalid'])assert(!isPortalDemoHost(origin));
 assert(allowedStaffEmail('admin@demo.nammaoffice.test',{BETTER_AUTH_URL:'https://staging.nammaoffice.com',CMS_GOOGLE_WORKSPACE_DOMAIN:'nammaoffice.com'}));
 assert(!allowedStaffEmail('admin@demo.nammaoffice.test',{BETTER_AUTH_URL:'https://nammaoffice.com'}));
});
test('demo data covers realistic roles, complete private profiles, pagination and every application stage',()=>{
 assert.equal(new Set(demoUsers.map(u=>u.email)).size,18);assert.equal(demoUsers.filter(u=>u.realm==='staff').length,2);assert(!demoUsers.some(u=>u.role==='super_admin'));
 assert.equal(demoJobs().filter(j=>j.status==='published'&&!j.expired).length,24);
 for(const p of demoProfiles)assert.deepEqual(profileMissing({user_id:demoId(p.key),data:p.data,resume_id:demoId('cv:'+p.key),resume_filename:'demo.pdf',revision:1}),[]);
 const applications=Object.values(demoApplications).flat();assert.equal(applications.length,36);assert.deepEqual(new Set(applications.map(a=>a[1])),new Set(applicationStatuses));
 for(const [job,status] of applications){assert(demoJobs().some(j=>j.key===job));const path=demoStatusPath(status);for(let i=1;i<path.length;i++)assert(path[i]==='withdrawn'||nextApplicationStatuses(path[i-1]).includes(path[i]));}
});
test('reserved demo mail is captured locally even when real mail uses Resend',async()=>{
 const {mkdtemp,readFile,readdir,rm}=await import('node:fs/promises');const {tmpdir}=await import('node:os');const {join}=await import('node:path');const {sendMailMessage}=await import('../lib/studio/mail');
 const dir=await mkdtemp(join(tmpdir(),'namma-demo-mail-'));
 try{const result=await sendMailMessage('test','admin@demo.nammaoffice.test',{subject:'Demo',text:'Sample',html:'<p>Sample</p>'},{key:'demo-check',env:{CMS_MAIL_MODE:'resend',RESEND_API_KEY:'unused-demo-test-key',CMS_MAIL_FROM:'NammaOffice <staff@example.com>',CMS_DATA_DIR:dir}});assert.equal(result.mode,'local');const names=await readdir(join(dir,'mail'));assert.equal(names.length,1);assert.equal(JSON.parse(await readFile(join(dir,'mail',names[0]),'utf8')).to,'admin@demo.nammaoffice.test');}finally{await rm(dir,{recursive:true,force:true});}
});

import {applicationAccountIssue} from '../lib/portal/demo';
test('application entry explains mismatched demo accounts before requesting a resume',()=>{
 assert.equal(applicationAccountIssue(true,'seeker@demo.nammaoffice.test'),null);
 assert.equal(applicationAccountIssue(false,'person@example.com'),null);
 assert.match(applicationAccountIssue(true,'person@example.com')!,/applicant demo account/);
 assert.match(applicationAccountIssue(false,'seeker@demo.nammaoffice.test')!,/personal applicant account/);
});
