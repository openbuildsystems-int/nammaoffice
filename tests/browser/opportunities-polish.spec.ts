import {test,expect,type Page} from '@playwright/test';
import {readFileSync,mkdirSync} from 'node:fs';
import {randomUUID} from 'node:crypto';
import {Pool} from 'pg';
import {PDFDocument,PDFName} from 'pdf-lib';
import {blankJob} from '../../lib/portal/model';

const config=JSON.parse(readFileSync('.local/verification.json','utf8'));
const fixture=JSON.parse(readFileSync('.local/job-portal-fixture.json','utf8'));
const evidence='.local/opportunities-polish-evidence';
if(new URL(config.baseURL).hostname!=='127.0.0.1'||new URL(config.databaseURL).hostname!=='127.0.0.1'||!new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_'))throw new Error('Isolated local verification required.');
test.use({baseURL:config.baseURL});
test.setTimeout(150000);
test.beforeAll(()=>mkdirSync(evidence,{recursive:true}));
test.beforeEach(async()=>{const db=new Pool({connectionString:config.databaseURL});try{await db.query('DELETE FROM portal_rate_limit');}finally{await db.end();}});
async function fits(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);}
async function login(page:Page,key:string,staff=false){
 const account=staff?config.users[key]:fixture.accounts[key];await page.goto(config.baseURL+(staff?'/admin/login':'/portal/login'));
 await page.getByLabel('Email address',{exact:true}).fill(account.email);await page.getByLabel('Password',{exact:true}).fill(account.password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(staff?/\/admin\/(?!login)/:/\/portal\/profile$/);
}

test('opportunities navigation, posting entry and filters fit all supported screen sizes',async({page})=>{
 for(const width of [1920,1440,1024,768,390,320]){
  await page.setViewportSize({width,height:1050});await page.goto('/opportunities');await page.waitForLoadState('networkidle');await fits(page);
  await expect(page.getByRole('link',{name:'Browse talent',exact:true})).toHaveCount(0);
  const nav=await page.locator('.p-directory-bar').boundingBox();expect(nav).toBeTruthy();
  const title=await page.getByRole('heading',{level:1}).boundingBox();expect(title!.x).toBeCloseTo(nav!.x,0);
  const tabs=page.getByRole('navigation',{name:'Opportunity directories'}).getByRole('link');
  const first=await tabs.nth(0).boundingBox(),second=await tabs.nth(1).boundingBox();expect(first!.width).toBeCloseTo(second!.width,0);expect(first!.height).toBe(44);expect(second!.height).toBe(44);
  const form=page.getByRole('form',{name:'Filter jobs'}),bounds=await form.boundingBox();expect(bounds!.x).toBeCloseTo(nav!.x,0);expect(bounds!.width).toBeCloseTo(nav!.width,0);
  for(const control of await form.locator('input,select,button').all())expect((await control.boundingBox())!.height).toBe(48);
  await page.screenshot({path:`${evidence}/jobs-${width}.png`});
  await page.getByRole('link',{name:'Post a job',exact:true}).click();
  await expect(page).toHaveURL(/\/admin\/login\?returnTo=%2Fadmin%2Fopportunities$/);
  await expect(page.getByRole('radio')).toHaveCount(0);
 }
});

test('saved and replaced resumes reach only the relevant hiring dashboard and earlier submissions stay unchanged',async({page,browser})=>{
 const employer=await browser.newPage(),outsider=await browser.newPage();
 const errors:string[]=[];for(const p of [page,employer,outsider])p.on('pageerror',e=>errors.push(e.message));
 await login(employer,'member2',true);await login(page,'seeker');
 const initial=await(await page.request.get('/api/portal/profile')).json();
 const jobData={...blankJob,city:'Salem',description:'Work with our software team to deliver accessible, reliable products and support our customers.',requirements:'TypeScript and clear communication with the team.',skills:['TypeScript']};
 const jobs=[];
 for(let i=1;i<=2;i++){
  const response=await employer.request.post(config.baseURL+'/api/studio/job-portal/jobs',{headers:{origin:config.baseURL},data:{companyId:fixture.companyId,revision:0,data:{...jobData,title:`Resume journey ${i} ${randomUUID().slice(0,8)}`},publish:true}});
  expect(response.status()).toBe(201);jobs.push(await response.json());
 }
 const pdfs:Buffer[]=[],applications:string[]=[];
 try{
  for(let i=0;i<2;i++){
   let bytes:Buffer;
   if(i===0){
    const exporter=await browser.newPage();
    try{await exporter.setContent('<h1>Sample resume</h1><p>Software engineer in Salem</p><p><a href="tel:+919876543210">Phone</a> · <a href="mailto:applicant@example.com">Email</a> · <a href="https://example.com">Portfolio</a></p>');bytes=await exporter.pdf({format:'A4'});}finally{await exporter.close();}
   }else{
    const pdf=await PDFDocument.create(),sheet=pdf.addPage();sheet.drawText('Private resume version 2');
    pdf.catalog.set(PDFName.of('OpenAction'),pdf.context.register(pdf.context.obj({S:'GoTo',D:[sheet.ref,'Fit']})));bytes=Buffer.from(await pdf.save());
   }
   pdfs.push(bytes);
   await page.goto('/portal/profile');
   for(const control of await page.locator('.p-field input,.p-field select').all())expect((await control.boundingBox())!.height).toBe(48);
   if(i===0){await page.getByLabel('Upload resume PDF',{exact:true}).setInputFiles({name:'invalid.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a readable PDF')});await expect(page.getByRole('alert').filter({hasText:'This PDF could not be read'})).toBeVisible();}
   await page.getByLabel('Upload resume PDF',{exact:true}).setInputFiles({name:`latest-resume-${i+1}.pdf`,mimeType:'application/pdf',buffer:bytes});
   await expect(page.getByRole('status')).toContainText('Resume uploaded');await page.getByRole('button',{name:'Save profile',exact:true}).click();await expect(page.getByRole('status')).toContainText('Profile saved');
   await page.goto('/opportunities/jobs/'+jobs[i].slug);await page.getByRole('link',{name:"I'm interested",exact:true}).first().click();
   await expect(page).toHaveURL(new RegExp('/portal/apply/'+jobs[i].slug+'$'));
   await expect(page.getByRole('heading',{name:'Your submission',exact:true})).toBeVisible();
   await expect(page.getByRole('link',{name:'Review latest-resume-'+(i+1)+'.pdf',exact:true})).toBeVisible();
   await page.setViewportSize({width:390,height:900});await fits(page);await page.screenshot({path:`${evidence}/ready-to-apply-${i+1}.png`,fullPage:true});
   await page.getByRole('checkbox').check();await page.getByRole('button',{name:"Submit — I'm interested",exact:true}).click();
   await expect(page).toHaveURL(/\/portal\/applications\?application=/);applications.push(new URL(page.url()).searchParams.get('application')!);
   await expect(page.getByRole('heading',{name:'Application history',exact:true})).toBeVisible();
   await employer.goto(config.baseURL+'/admin/opportunities');
   await employer.getByRole('article').filter({has:employer.getByRole('heading',{name:jobs[i].draft.title,exact:true})}).getByRole('button',{name:'Applicants (1)',exact:true}).click();
   await expect(employer.getByRole('button',{name:'View application',exact:true})).toHaveCount(1);await employer.getByRole('button',{name:'View application',exact:true}).click();
   await expect(employer.getByRole('link',{name:fixture.accounts.seeker.email,exact:true})).toBeVisible();
   await expect(employer.getByRole('link',{name:initial.data.phone,exact:true})).toBeVisible();
   const response=await employer.request.get(config.baseURL+'/api/studio/job-portal/applications/'+applications[i]+'/resume');expect(response.status()).toBe(200);expect(await response.body()).toEqual(bytes);
  }
  const original=await employer.request.get(config.baseURL+'/api/studio/job-portal/applications/'+applications[0]+'/resume');expect(await original.body()).toEqual(pdfs[0]);
  await page.goto('/portal/apply/'+jobs[1].slug);await expect(page.getByRole('heading',{name:'You have already applied.',exact:true})).toBeVisible();
  const current=await(await page.request.get('/api/portal/profile')).json();
  expect((await employer.request.get(config.baseURL+'/api/portal/resumes/'+current.resume_id)).status()).toBe(401);
  expect((await page.request.get('/api/portal/applications?companyId='+fixture.companyId)).status()).toBe(404);
  expect((await page.request.get('/api/portal/jobs?companyId='+fixture.companyId)).status()).toBe(404);
  await login(outsider,'member',true);
  for(const suffix of ['', '/resume'])expect((await outsider.request.get(config.baseURL+'/api/studio/job-portal/applications/'+applications[0]+suffix)).status()).toBe(404);
  expect((await (await outsider.request.get(config.baseURL+'/api/studio/job-portal/applications?companyId='+fixture.companyId)).json()).total).toBe(0);
  expect((await page.request.get('/api/studio/job-portal/bootstrap')).status()).toBe(401);
  await employer.setViewportSize({width:320,height:900});await fits(employer);await employer.screenshot({path:evidence+'/employer-applicant-mobile.png',fullPage:true});
  expect(errors).toEqual([]);
 }finally{
  const current=await(await page.request.get('/api/portal/profile')).json();
  const restored=await page.request.put('/api/portal/profile',{headers:{origin:config.baseURL},data:{data:initial.data,resumeId:initial.resume_id,revision:current.revision}});expect(restored.status()).toBe(200);
  await employer.close();await outsider.close();
 }
});
