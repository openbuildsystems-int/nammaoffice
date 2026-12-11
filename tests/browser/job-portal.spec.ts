import {test,expect,type Page} from '@playwright/test';
import {readFileSync,writeFileSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {PDFDocument} from 'pdf-lib';

const config=JSON.parse(readFileSync('.local/verification.json','utf8'));
const fixture=JSON.parse(readFileSync('.local/job-portal-fixture.json','utf8'));
const evidence='.local/job-portal-evidence';
if(new URL(config.baseURL).hostname!=='127.0.0.1'||new URL(config.databaseURL).hostname!=='127.0.0.1'||!new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_'))throw new Error('Local verification database required.');
test.use({baseURL:config.baseURL,actionTimeout:15000,navigationTimeout:20000});
test.setTimeout(120000);
async function dbQuery(sql:string,values:unknown[]=[]){const db=new Pool({connectionString:config.databaseURL});try{return(await db.query(sql,values)).rows;}finally{await db.end();}}
test.beforeAll(()=>mkdir(evidence,{recursive:true}));
test.beforeEach(async()=>{await dbQuery('DELETE FROM portal_rate_limit');await dbQuery('DELETE FROM "rateLimit"');await dbQuery('DELETE FROM studio_limits');});
// Let background route prefetches settle before a test forces a full document navigation.
// WebKit reports aborted prefetches as access-control page errors during an immediate page.goto.
async function visit(page:Page,path:string){await page.waitForLoadState('networkidle');await page.goto(path);}
async function login(page:Page,account:{email:string;password:string},staff=false){
 await visit(page,config.baseURL+(staff?'/admin/login':'/portal/login'));
 await page.getByLabel('Email address',{exact:true}).fill(account.email);
 await page.getByLabel('Password',{exact:true}).fill(account.password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page).toHaveURL(staff?/\/admin\/(?!login)/:/\/portal\/profile(?:\?.*)?$/);
}
async function verifyAndSignIn(page:Page,email:string,password:string){
 const rows=await dbQuery("SELECT url FROM portal_mail WHERE email=$1 AND kind='verify' ORDER BY created_at DESC LIMIT 1",[email]);
 expect(rows).toHaveLength(1);await page.goto(rows[0].url);
 await page.getByLabel('Email address',{exact:true}).fill(email);await page.getByLabel('Password',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
}
async function noOverflow(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);}
async function screenshot(page:Page,name:string){await noOverflow(page);await page.screenshot({path:`${evidence}/${name}.png`,fullPage:true});}

test('a new seeker signs up from a job, verifies, uploads a resume, applies and tracks the hiring update',async({page,browser})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));
 const email=`browser-seeker-${randomUUID()}@studio-test.local`,password='Seeker-test-'+randomUUID(),name='Browser job seeker';
 await page.goto('/opportunities/jobs/'+fixture.staffJobSlug);
 await page.getByRole('link',{name:"I'm interested",exact:true}).first().click();
 await expect(page).toHaveURL(new RegExp('/portal/apply/'+fixture.staffJobSlug+'$'));
 await expect(page.getByRole('heading',{name:'Applicant sign in',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Create an account',exact:true}).click();
 await page.getByLabel('Full name',{exact:true}).fill(name);await page.getByLabel('Email address',{exact:true}).fill(email);
 await page.getByLabel('Password',{exact:true}).fill(password);
 await page.getByRole('button',{name:'Show password',exact:true}).click();await expect(page.getByLabel('Password',{exact:true})).toHaveAttribute('type','text');
 await page.getByRole('button',{name:'Hide password',exact:true}).click();await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Create account',exact:true}).click();await expect(page.getByRole('status')).toContainText('Check your email');
 await verifyAndSignIn(page,email,password);await expect(page.getByRole('heading',{name:'Finish your profile first.'})).toBeVisible();
 await page.getByRole('link',{name:'Complete my profile',exact:true}).click();
 await page.getByLabel('Phone number',{exact:false}).fill('+919123456789');await page.getByLabel('Professional title',{exact:true}).fill('Product engineer');await page.getByLabel('City',{exact:true}).fill('Salem');
 await page.getByLabel('Skills',{exact:false}).fill('TypeScript, Design');await page.getByLabel('Work experience',{exact:true}).fill('Three years building accessible software.');await page.getByLabel('Education',{exact:true}).fill('Computer science degree.');
 const pdf=await PDFDocument.create();pdf.addPage().drawText('Private browser test resume');const resume=Buffer.from(await pdf.save());
 await page.getByLabel('Upload resume PDF',{exact:true}).setInputFiles({name:'browser-private-resume.pdf',mimeType:'application/pdf',buffer:resume});await expect(page.getByRole('status')).toContainText('Resume uploaded');
 await screenshot(page,'01-private-profile-desktop');await page.getByRole('button',{name:'Save and continue',exact:true}).click();
 await expect(page.getByRole('heading',{name:'Your submission'})).toBeVisible();await expect(page.getByText(email,{exact:false})).toBeVisible();await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:"Submit — I'm interested",exact:true}).click();await expect(page).toHaveURL(/\/portal\/applications\?application=/);
 const applicationId=new URL(page.url()).searchParams.get('application')!;
 await expect(page.getByRole('heading',{name:'Application history'})).toBeVisible();await screenshot(page,'02-submitted-application-desktop');
 const staff=await browser.newPage();await login(staff,config.users.admin,true);await staff.goto(config.baseURL+'/admin/opportunities?application='+applicationId);
 await expect(staff.getByRole('heading',{name,exact:true}).first()).toBeVisible();await expect(staff.getByRole('link',{name:email,exact:true})).toBeVisible();await expect(staff.getByRole('link',{name:'+919123456789',exact:true})).toBeVisible();
 const downloaded=await staff.request.get(config.baseURL+'/api/studio/job-portal/applications/'+applicationId+'/resume');expect(downloaded.status()).toBe(200);expect(await downloaded.body()).toEqual(resume);
 await staff.getByLabel('Next stage',{exact:true}).selectOption('shortlisted');await staff.getByLabel('Message to applicant',{exact:false}).fill('Your interview will be arranged shortly.');await staff.getByRole('button',{name:'Save update',exact:true}).click();await expect(staff.getByRole('status')).toContainText('Application updated');
 await screenshot(staff,'03-admin-applicant-review');await page.reload();await expect(page.getByText('Your interview will be arranged shortly.',{exact:true})).toBeVisible();
 await page.goto('/portal/profile');await page.getByLabel('Full name',{exact:true}).fill('Changed after submission');await page.getByRole('button',{name:'Save profile',exact:true}).click();await expect(page.getByRole('status')).toContainText('Profile saved');
 await page.goto('/portal/apply/'+fixture.staffJobSlug);await expect(page.getByRole('heading',{name:'You have already applied.'})).toBeVisible();await page.getByRole('link',{name:'View my application',exact:true}).click();await expect(page.getByRole('heading',{name,exact:true})).toBeVisible();
 await page.setViewportSize({width:390,height:844});await screenshot(page,'04-application-mobile');
 page.once('dialog',dialog=>dialog.accept());await page.getByRole('button',{name:'Withdraw application',exact:true}).click();await expect(page.locator('.p-badge.withdrawn')).toBeVisible();
 await staff.close();expect(errors).toEqual([]);
});

test('an individual with Opportunities access posts directly and reviews only their applicants',async({page,browser})=>{
 const title='Approved publisher role '+randomUUID().slice(0,8);
 await login(page,config.users.member2,true);await page.goto(config.baseURL+'/admin/opportunities');
 await expect(page.getByRole('tab',{name:'Companies',exact:true})).toHaveCount(0);
 await expect(page.getByRole('tab',{name:'People',exact:true})).toHaveCount(0);
 await page.getByRole('button',{name:'Post a job',exact:true}).click();
 await page.getByLabel('Company',{exact:true}).selectOption(fixture.companyId);
 await page.getByLabel('Job title',{exact:true}).fill(title);
 await page.getByLabel('Skills',{exact:true}).fill('TypeScript, Accessibility');
 await page.getByLabel('Job description',{exact:true}).fill('Build useful web applications and improve accessibility with our local software team.');
 await page.getByLabel('Requirements and qualifications',{exact:true}).fill('Experience with TypeScript and accessible web development.');
 await page.getByRole('button',{name:'Publish job',exact:true}).click();
 const posting=page.getByRole('article').filter({has:page.getByRole('heading',{name:title,exact:true})});await expect(posting).toBeVisible();
 const jobPath=await posting.getByRole('link',{name:'View job'}).getAttribute('href');
 const applicant=await browser.newPage();await login(applicant,fixture.accounts.seeker);await applicant.goto(config.baseURL+jobPath!.replace('/opportunities/jobs/','/portal/apply/'));
 await applicant.getByRole('checkbox').check();await applicant.getByRole('button',{name:"Submit — I'm interested",exact:true}).click();await expect(applicant).toHaveURL(/\/portal\/applications\?application=/);
 const applicationId=new URL(applicant.url()).searchParams.get('application')!;
 await page.reload();await page.getByRole('article').filter({hasText:title}).getByRole('button',{name:'Applicants (1)',exact:true}).click();
 await page.getByRole('button',{name:'View application',exact:true}).click();await expect(page.getByRole('link',{name:fixture.accounts.seeker.email,exact:true})).toBeVisible();
 expect((await page.request.get(config.baseURL+'/api/studio/job-portal/applications/'+applicationId+'/resume')).status()).toBe(200);
 await page.setViewportSize({width:390,height:900});await screenshot(page,'05-approved-poster-applicants');
 const colleague=await browser.newPage();await login(colleague,config.users.member,true);await colleague.goto(config.baseURL+'/admin/opportunities');
 await expect(colleague.getByRole('article').filter({hasText:title}).getByRole('button',{name:/Applicants/})).toHaveCount(0);
 for(const suffix of ['', '/resume'])expect((await colleague.request.get(config.baseURL+'/api/studio/job-portal/applications/'+applicationId+suffix)).status()).toBe(404);
 const publicOwner=await browser.newPage();await login(publicOwner,fixture.accounts.employer);await publicOwner.goto(config.baseURL+'/portal/hiring');
 await expect(publicOwner.getByRole('button',{name:'Post a job',exact:true})).toHaveCount(0);await expect(publicOwner.getByRole('tab',{name:'Team',exact:true})).toHaveCount(0);
 await publicOwner.goto(config.baseURL+'/portal/signup');await expect(publicOwner.getByRole('radio')).toHaveCount(0);
 await applicant.close();await colleague.close();await publicOwner.close();
});

test('password recovery supports an eight-character password and invalidates previous sessions',async({page,browser})=>{
 const account=fixture.accounts.second,other=await browser.newPage();await login(other,account);
 await page.goto('/portal/forgot-password');await page.getByLabel('Email address',{exact:true}).fill(account.email);await page.getByRole('button',{name:'Send password link',exact:true}).click();await expect(page.getByRole('status')).toContainText('If an account exists');
 const [{url}]=await dbQuery("SELECT url FROM portal_mail WHERE email=$1 AND kind='reset' ORDER BY created_at DESC LIMIT 1",[account.email]);await page.goto(url);await page.getByLabel('New password',{exact:true}).fill('Good8!pw');await page.getByRole('button',{name:'Set password',exact:true}).click();await expect(page.getByRole('status')).toContainText('Password updated');
 account.password='Good8!pw';writeFileSync('.local/job-portal-fixture.json',JSON.stringify(fixture),{mode:0o600});await login(page,account);await other.goto(config.baseURL+'/portal/profile');await expect(other).toHaveURL(/\/portal\/login/);await other.close();
});

test('public, private and admin workspaces fit mobile and show separate roles and metrics',async({page,browser})=>{
 const errors:string[]=[];page.on('pageerror',e=>errors.push(e.message));const staff=await browser.newPage();staff.on('pageerror',e=>errors.push(e.message));await login(page,fixture.accounts.seeker);await login(staff,config.users.admin,true);
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:900});await staff.setViewportSize({width,height:900});
  for(const path of ['/opportunities','/portal/profile','/portal/applications','/portal/hiring','/portal/security']){await visit(page,path);await expect(page.locator('main h1, main h2').first()).toBeVisible();await noOverflow(page);}
  await visit(staff,config.baseURL+'/admin/opportunities');await staff.getByRole('tab',{name:'Analytics',exact:true}).click();await expect(staff.getByText('Portal accounts',{exact:true})).toBeVisible();await expect(staff.getByText('People who signed in',{exact:true})).toBeVisible();await screenshot(staff,'08-admin-analytics-'+width);
  await staff.getByRole('tab',{name:'People',exact:true}).click();await expect(staff.getByRole('heading',{name:'Portal accounts',exact:true})).toBeVisible();await noOverflow(staff);
 }
 await staff.getByLabel('Search portal accounts',{exact:true}).fill(fixture.accounts.employer.email);await staff.getByRole('button',{name:'Search',exact:true}).click();const person=staff.locator('.p-list-row').filter({hasText:fixture.accounts.employer.email});await expect(person.getByText('Hiring team',{exact:true})).toBeVisible();expect(errors).toEqual([]);await staff.close();
});

test('posting sessions survive Interested, an incorrect applicant login and a second posting login',async({page})=>{
 const errors:string[]=[],signOuts:string[]=[];page.on('pageerror',e=>errors.push(e.message));page.on('request',r=>{if(r.url().endsWith('/sign-out'))signOuts.push(r.url());});
 for(let attempt=0;attempt<2;attempt++){
  await login(page,config.users.member2,true);
  await visit(page,'/opportunities/jobs/'+fixture.staffJobSlug);
  await expect(page.getByRole('link',{name:'Posting workspace',exact:true})).toBeVisible();
  const before=signOuts.length;
  await page.getByRole('link',{name:"I'm interested",exact:true}).last().click();
  await expect(page).toHaveURL(new RegExp('/portal/apply/'+fixture.staffJobSlug+'$'));
  await expect(page.getByRole('region',{name:'Posting account'})).toContainText('Your posting account is still signed in.');
  await expect(page.getByRole('region',{name:'Posting account'})).toContainText(config.users.member2.email);
  await expect(page.getByRole('heading',{name:'Applicant sign in',exact:true})).toBeVisible();
  expect(signOuts.length).toBe(before);
  expect((await page.request.get('/api/studio/job-portal/bootstrap')).status()).toBe(200);
  expect((await page.request.get('/api/portal/bootstrap')).status()).toBe(401);
  if(attempt===0){
   await page.getByRole('link',{name:'Back to posting workspace',exact:true}).click();
   await expect(page.getByRole('heading',{name:'Opportunities',exact:true})).toBeVisible();
   await page.request.post('/api/auth/sign-out',{headers:{origin:config.baseURL},data:{}});
  }
 }
 await page.getByLabel('Email address',{exact:true}).fill(config.users.member2.email);
 await page.getByLabel('Password',{exact:true}).fill(config.users.member2.password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.locator('.p-alert[role="alert"]')).toBeVisible();
 expect((await page.request.get('/api/studio/job-portal/bootstrap')).status()).toBe(200);
 await page.setViewportSize({width:390,height:844});await screenshot(page,'09-posting-session-applicant-entry');
 await page.getByLabel('Email address',{exact:true}).fill(fixture.accounts.seeker.email);
 await page.getByLabel('Password',{exact:true}).fill(fixture.accounts.seeker.password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await expect(page.getByRole('heading',{name:/Your submission|You have already applied/})).toBeVisible();
 expect((await page.request.get('/api/studio/job-portal/bootstrap')).status()).toBe(200);
 expect((await(await page.request.get('/api/portal/bootstrap')).json()).user.id).toBe(fixture.accounts.seeker.id);
 const [{draft}]=await dbQuery('SELECT draft FROM portal_jobs WHERE slug=$1',[fixture.staffJobSlug]);
 expect((await page.request.post('/api/portal/jobs',{headers:{origin:config.baseURL},data:{companyId:fixture.companyId,revision:0,data:draft,publish:true}})).status()).toBe(403);
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await expect(page).toHaveURL(/\/opportunities$/);
 expect((await page.request.get('/api/studio/job-portal/bootstrap')).status()).toBe(200);
 expect((await page.request.get('/api/portal/bootstrap')).status()).toBe(401);
 expect(errors).toEqual([]);
});

test('an applicant can sign in a second time from the same job without losing the application destination',async({page})=>{
 for(let attempt=0;attempt<2;attempt++){
  await page.goto('/opportunities/jobs/'+fixture.staffJobSlug);
  await page.getByRole('link',{name:"I'm interested",exact:true}).first().click();
  await expect(page).toHaveURL(new RegExp('/portal/apply/'+fixture.staffJobSlug+'$'));
  await expect(page.getByRole('heading',{name:'Applicant sign in',exact:true})).toBeVisible();
  await page.getByLabel('Email address',{exact:true}).fill(fixture.accounts.seeker.email);
  await page.getByLabel('Password',{exact:true}).fill(fixture.accounts.seeker.password);
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await expect(page.getByRole('heading',{name:/Your submission|You have already applied/})).toBeVisible();
  await expect(page).toHaveURL(new RegExp('/portal/apply/'+fixture.staffJobSlug+'$'));
  await page.getByRole('link',{name:'Back to job description',exact:false}).click();
  await page.getByRole('link',{name:"I'm interested",exact:true}).last().click();
  await expect(page.getByRole('heading',{name:/Your submission|You have already applied/})).toBeVisible();
  expect((await(await page.request.get('/api/portal/bootstrap')).json()).user.id).toBe(fixture.accounts.seeker.id);
  await page.getByRole('button',{name:'Sign out',exact:true}).click();await expect(page).toHaveURL(/\/opportunities$/);
 }
});

test('personal accounts see a demo-job explanation before profile completion and remain signed in',async({page})=>{
 const companyId=randomUUID(),jobId=randomUUID(),slug='demo-entry-'+randomUUID();
 await dbQuery("INSERT INTO portal_companies(id,name,data,status,staff_created_by,is_demo) SELECT $1,'Application entry demo',data,'approved',$3,true FROM portal_companies WHERE id=$2",[companyId,fixture.companyId,config.users.admin.id]);
 try{
  await dbQuery("INSERT INTO portal_jobs(id,company_id,slug,draft,published,status,revision,published_revision,staff_created_by,published_at) SELECT $1,$2,$3,draft,published,'published',1,1,$5,now() FROM portal_jobs WHERE slug=$4",[jobId,companyId,slug,fixture.staffJobSlug,config.users.admin.id]);
  await login(page,fixture.accounts.second);
  await page.goto('/portal/apply/'+slug);
  await expect(page.getByRole('heading',{name:'Use an applicant demo account.',exact:true})).toBeVisible();
  await expect(page.getByText('Your personal account is still signed in.',{exact:false})).toBeVisible();
  await expect(page.getByRole('link',{name:'Complete my profile',exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:"Submit — I'm interested",exact:true})).toHaveCount(0);
  expect((await(await page.request.get('/api/portal/bootstrap')).json()).user.id).toBe(fixture.accounts.second.id);
  expect((await page.request.post('/api/portal/jobs/'+jobId+'/apply',{headers:{origin:config.baseURL},data:{profileRevision:1,jobRevision:1,consent:true}})).status()).toBe(422);
  await page.setViewportSize({width:390,height:844});await screenshot(page,'10-demo-job-personal-account');
 }finally{await dbQuery('DELETE FROM portal_jobs WHERE id=$1',[jobId]);await dbQuery('DELETE FROM portal_companies WHERE id=$1',[companyId]);}
});
