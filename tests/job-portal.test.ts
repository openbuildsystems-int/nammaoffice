import test from 'node:test';
import assert from 'node:assert/strict';
import {jobSchema,jobDraftSchema,profileSchema,companySchema,safePortalReturn,portalEntryDestination,deadlineAt,nextApplicationStatuses,canWithdraw,profileMissing,blankJob} from '../lib/portal/model';
const job={...blankJob,title:'Software engineer',city:'Salem',description:'Build useful software with our engineering team and support reliable product releases.',requirements:'Experience with TypeScript and relational databases.',skills:['TypeScript']};
test('draft jobs can be incomplete but cannot be published until complete',()=>{
 const draft={...blankJob,title:'Work in progress'};
 assert.equal(jobDraftSchema.safeParse(draft).success,true);
 assert.equal(jobSchema.safeParse(draft).success,false);
 assert.equal(jobDraftSchema.safeParse({...draft,title:''}).success,false);
});
test('publishing rejects invalid dates, reversed ranges and incomplete salary disclosure',()=>{
 for(const deadline of ['2026-99-12','2026-02-31','not-a-date'])assert.equal(jobSchema.safeParse({...job,deadline}).success,false);
 assert.equal(jobSchema.safeParse({...job,experienceMin:5,experienceMax:2}).success,false);
 assert.equal(jobSchema.safeParse({...job,salaryMin:1000,salaryMax:null}).success,false);
 assert.equal(jobSchema.safeParse({...job,salaryMin:2000,salaryMax:1000}).success,false);
 assert.equal(jobSchema.safeParse({...job,salaryMin:0,salaryMax:0}).success,true);
 assert.equal(deadlineAt('2026-12-31')!.toISOString(),'2026-12-31T18:29:59.000Z');
});
test('private profiles permit preparation but applications need contact details and a resume',()=>{
 const data=profileSchema.parse({name:'Applicant'});assert.equal(data.phone,'');
 for(const phone of ['-------','(  )   ','+123','1234567890123456'])assert.equal(profileSchema.safeParse({name:'Applicant',phone}).success,false);
 assert.deepEqual(profileMissing({user_id:'u',data,resume_id:null,resume_filename:null,revision:1}),['Phone number','City','Professional title','Resume']);
 assert.deepEqual(profileMissing({user_id:'u',data:{...data,phone:'+919876543210',city:'Salem',headline:'Engineer'},resume_id:'id',resume_filename:'cv.pdf',revision:1}),[]);
});
test('portal returns never escape into staff, external or authentication routes',()=>{
 for(const value of ['https://evil.test','//evil.test','/\\evil.test','/portal/../admin','/portal/%2e%2e/admin','/portal/login','/api/studio/users','/portal\n//evil.test'])assert.equal(safePortalReturn(value),'/portal');
 assert.equal(safePortalReturn('/portal/apply/engineer-123?from=job'),'/portal/apply/engineer-123?from=job');
 assert.equal(safePortalReturn('/portal/invitations?token=abc'),'/portal/invitations?token=abc');
});
test('terminal hiring decisions cannot be silently reopened and applicant withdrawal is bounded',()=>{
 for(const status of ['hired','rejected','withdrawn'] as const){assert.deepEqual(nextApplicationStatuses(status),[]);assert.equal(canWithdraw(status),false);}
 assert.equal(nextApplicationStatuses('submitted').includes('hired'),false);
 assert.equal(nextApplicationStatuses('offered').includes('hired'),true);
 assert.equal(canWithdraw('interview'),true);
});
test('public sign-in keeps applicant destinations and never offers a posting role',()=>{
 for(const target of [undefined,'/portal','/portal/profile','https://evil.test','/admin/users'])assert.equal(portalEntryDestination(target),'/portal/profile');
 for(const target of ['/portal/apply/job-one','/portal/applications?application=123','/portal/hiring?company=123'])assert.equal(portalEntryDestination(target),target);
});
test('profile and company links exclude executable schemes and credential-bearing links',()=>{
 const company={name:'Example company',city:'Salem',description:'A company description long enough for review.',contactEmail:'TEAM@EXAMPLE.COM'};
 for(const [website,expected] of [[' lykspire.com ','https://lykspire.com'],['www.example.com/jobs','https://www.example.com/jobs'],['http://example.com','http://example.com'],['','']]){
  assert.equal(companySchema.parse({...company,website}).website,expected);
 }
 for(const website of ['invalid','bad domain.com','ftp://example.com','user@example.com','javascript:alert(1)','data:text/html,hi','https://password:secret@example.com'])assert.equal(companySchema.safeParse({...company,website}).success,false);
 assert.equal(companySchema.parse({...company,website:'https://example.com'}).contactEmail,'team@example.com');
});

test('new and legacy jobs default to one opening and require positive whole counts',()=>{
 for(const schema of [jobDraftSchema,jobSchema]){
  assert.equal(schema.parse({...job,openings:undefined}).openings,1);
  assert.equal(schema.parse({...job,openings:8}).openings,8);
  for(const openings of [0,-2,1.5,null,'3'])assert.equal(schema.safeParse({...job,openings}).success,false);
 }
});
