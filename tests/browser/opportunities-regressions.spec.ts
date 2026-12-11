import {test,expect,type Page} from '@playwright/test';
import {readFileSync} from 'node:fs';
import {mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {blankJob} from '../../lib/portal/model';
const config=JSON.parse(readFileSync('.local/verification.json','utf8'));
const fixture=JSON.parse(readFileSync('.local/job-portal-fixture.json','utf8'));
if(new URL(config.baseURL).hostname!=='127.0.0.1'||new URL(config.databaseURL).hostname!=='127.0.0.1'||!new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_'))throw new Error('Local test data required.');
test.use({baseURL:config.baseURL});
test.beforeEach(async()=>{const db=new Pool({connectionString:config.databaseURL});try{for(const table of ['"rateLimit"','portal_rate_limit','studio_limits'])await db.query('DELETE FROM '+table);}finally{await db.end();}});
async function signIn(page:Page,staff=true){const account=staff?config.users.member2:fixture.accounts.second;await page.goto(staff?'/admin/login':'/portal/login');await page.getByLabel('Email address',{exact:true}).fill(account.email);await page.getByLabel('Password',{exact:true}).fill(account.password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(staff?/\/admin\/(?!login)/:/\/portal\/profile$/);}
async function makeJob(page:Page,title:string){const r=await page.request.post('/api/studio/job-portal/jobs',{headers:{origin:config.baseURL},data:{companyId:fixture.companyId,revision:0,publish:true,data:{...blankJob,title,city:'Salem',skills:['TypeScript'],description:'Build accessible software and help our team deliver reliable products to our customers.',requirements:'TypeScript experience and clear communication with the team.'}}});expect(r.status()).toBe(201);return r.json();}
async function row(page:Page,title:string){return page.getByRole('article').filter({has:page.getByRole('heading',{name:title,exact:true})});}

test('approved poster can close and reopen a job from the main Jobs screen',async({page,browser})=>{
 await signIn(page);const title='Close and reopen '+randomUUID().slice(0,8),job=await makeJob(page,title);await page.goto('/admin/opportunities');
 const posting=await row(page,title);await expect(posting.getByRole('button',{name:'Close job',exact:true})).toBeVisible();
 page.once('dialog',d=>d.dismiss());await posting.getByRole('button',{name:'Close job',exact:true}).click();await expect(posting.locator('.p-badge')).toHaveText('published');
 page.once('dialog',d=>d.accept());await posting.getByRole('button',{name:'Close job',exact:true}).click();await expect(posting.locator('.p-badge')).toHaveText('closed');
 const visitor=await browser.newPage();await visitor.goto(config.baseURL+'/opportunities/jobs/'+job.slug);await expect(visitor.getByRole('link',{name:"I'm interested",exact:true})).toHaveCount(0);
 await visitor.goto(config.baseURL+'/portal/apply/'+job.slug);await expect(visitor.getByText('This job is no longer accepting applications.',{exact:true})).toBeVisible();await expect(visitor.getByRole('button',{name:'Sign in',exact:true})).toHaveCount(0);
 await posting.getByRole('button',{name:'Edit posting',exact:true}).click();await page.getByRole('button',{name:'Publish changes',exact:true}).click();await expect((await row(page,title)).locator('.p-badge')).toHaveText('published');
 await visitor.goto(config.baseURL+'/opportunities/jobs/'+job.slug);await expect(visitor.getByRole('link',{name:"I'm interested",exact:true}).first()).toBeVisible();await visitor.close();
});

test('saving draft edits clearly distinguishes them from the published job',async({page,browser})=>{
 await signIn(page);const title='Published version '+randomUUID().slice(0,8),draftTitle=title+' private changes',job=await makeJob(page,title);
 await page.goto('/admin/opportunities');await(await row(page,title)).getByRole('button',{name:'Edit posting',exact:true}).click();await page.getByLabel('Job title',{exact:true}).fill(draftTitle);await page.getByRole('button',{name:'Save draft',exact:true}).click();
 const posting=await row(page,draftTitle);await expect(posting.getByText('Unpublished changes saved',{exact:true})).toBeVisible();
 const visitor=await browser.newPage();await visitor.goto(config.baseURL+'/opportunities/jobs/'+job.slug);await expect(visitor.getByRole('heading',{level:1})).toHaveText(title);
 await posting.getByRole('button',{name:'Edit posting',exact:true}).click();await page.getByRole('button',{name:'Publish changes',exact:true}).click();await expect((await row(page,draftTitle)).getByText('Unpublished changes saved',{exact:true})).toHaveCount(0);
 await visitor.reload();await expect(visitor.getByRole('heading',{level:1})).toHaveText(draftTitle);await visitor.close();
});

test('an unavailable application shows one clear error and a working way back',async({page})=>{
 await signIn(page,false);
 for(const id of [randomUUID(),fixture.applicationId]){
  await page.goto('/portal/applications?application='+id);
  await expect(page.locator('.p-alert[role="alert"]')).toContainText(/not found|access is unavailable/i);
  await expect(page.getByText('Loading your workspace…',{exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Back to applications',exact:true}).click();await expect(page.getByRole('heading',{name:'My applications',exact:true})).toBeVisible();
 }
});

test('rapid job searches cannot replace the latest results with an older response',async({page})=>{
 await signIn(page);const tag=randomUUID().slice(0,8),first='Search A '+tag,second='Search B '+tag;await makeJob(page,first);await makeJob(page,second);await page.goto('/admin/opportunities');
 let release!:()=>void,received!:()=>void;const held=new Promise<void>(r=>release=r),started=new Promise<void>(r=>received=r);
 await page.route('**/api/studio/job-portal/jobs?*',async route=>{if(new URL(route.request().url()).searchParams.get('q')===first){const response=await route.fetch();received();await held;await route.fulfill({response});}else await route.continue();});
 try{
  await page.getByLabel('Search jobs',{exact:true}).fill(first);await page.getByRole('button',{name:'Search',exact:true}).click();await started;
  await page.getByLabel('Search jobs',{exact:true}).fill(second);await page.getByRole('button',{name:'Search',exact:true}).click();await expect((await row(page,second))).toBeVisible();release();
  await expect.poll(async()=>await page.getByRole('article').locator('h3').allTextContents()).toEqual([second]);
 }finally{release();await page.unrouteAll({behavior:'wait'});}
});

test('job and application forms remain usable at narrow mobile widths and keyboard-only focus',async({page})=>{
 await signIn(page);await page.goto('/admin/opportunities');await page.getByRole('button',{name:'Post a job',exact:true}).click();
 for(const width of [320,390,768]){
  await page.setViewportSize({width,height:900});expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
  await page.getByLabel('Job title',{exact:true}).focus();await page.keyboard.press('Tab');await expect(page.getByLabel('Department',{exact:true})).toBeFocused();
 }
 await mkdir('.local/full-qa-screenshots',{recursive:true});await page.screenshot({path:'.local/full-qa-screenshots/posting-mobile.png',fullPage:true});
});
