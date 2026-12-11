import {test,expect,type Page} from '@playwright/test';
import {readFileSync,mkdirSync} from 'node:fs';
import {Pool} from 'pg';

const config=JSON.parse(readFileSync('.local/verification.json','utf8'));
const fixture=JSON.parse(readFileSync('.local/job-portal-fixture.json','utf8'));
const evidence='.local/opportunities-feedback-evidence';
if(new URL(config.baseURL).hostname!=='127.0.0.1'||new URL(config.databaseURL).hostname!=='127.0.0.1'||!new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_'))throw new Error('Isolated local verification required.');
test.use({baseURL:config.baseURL});
test.beforeAll(()=>mkdirSync(evidence,{recursive:true}));
test.beforeEach(async()=>{const db=new Pool({connectionString:config.databaseURL});try{await db.query('DELETE FROM portal_rate_limit');}finally{await db.end();}});
async function fits(page:Page){expect(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);}
async function login(page:Page){
 await page.goto('/portal/login');await page.getByLabel('Email address',{exact:true}).fill(fixture.accounts.seeker.email);await page.getByLabel('Password',{exact:true}).fill(fixture.accounts.seeker.password);await page.getByRole('button',{name:'Sign in',exact:true}).click();await expect(page).toHaveURL(/\/portal\/profile$/);
}

test('public browsing has one profile entrance and preserves it through sign-in and signup',async({page})=>{
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:900});await page.goto('/opportunities');await fits(page);
  await expect(page.getByRole('heading',{level:1})).toContainText('Closer to home.');
  await expect(page.getByRole('link',{name:'Browse talent',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'Post a job',exact:true})).toHaveAttribute('href','/admin/opportunities');
  await expect(page.getByRole('link',{name:'My applications',exact:true})).toHaveCount(0);
  await expect(page.getByRole('link',{name:'My profile',exact:true})).toHaveCount(1);
  await expect(page.getByRole('link',{name:'Submit your profile',exact:true})).toHaveAttribute('href','/portal/profile');
  await page.screenshot({path:evidence+'/01-opportunities-'+width+'.png',fullPage:true});
  await page.getByRole('link',{name:'My profile',exact:true}).click();await expect(page).toHaveURL(/\/portal\/login\?returnTo=%2Fportal%2Fprofile$/);
  await page.getByRole('link',{name:'Create an account',exact:true}).click();await expect(page.getByRole('radio')).toHaveCount(0);
  expect(new URL(page.url()).searchParams.get('returnTo')).toBe('/portal/profile');await fits(page);
 }
 await page.goto('/opportunities?q=nomatch-'+Date.now());await expect(page.getByRole('heading',{name:'No jobs match this search.',exact:true})).toBeVisible();
 await page.getByRole('link',{name:'Submit your profile',exact:true}).click();await expect(page).toHaveURL(/\/portal\/login\?returnTo=%2Fportal%2Fprofile$/);
 expect((await page.goto('/opportunities/talent'))!.status()).toBe(404);await expect(page.getByRole('article')).toHaveCount(0);
});

test('company information precedes the role and the apply action remains available on phones',async({page})=>{
 for(const width of [320,390,1440]){
  await page.setViewportSize({width,height:900});await page.goto('/opportunities/jobs/'+fixture.staffJobSlug);await fits(page);
  const company=page.locator('.p-company-intro'),role=page.getByRole('heading',{level:1});await expect(company).toBeVisible();
  const companyBox=await company.boundingBox(),roleBox=await role.boundingBox();expect(companyBox!.y+companyBox!.height).toBeLessThan(roleBox!.y);
  await expect(page.getByRole('link',{name:'Company website →',exact:true})).toHaveCount(1);
  await page.screenshot({path:evidence+'/02-company-first-'+width+'.png',fullPage:true});
  await page.getByRole('link',{name:"I'm interested",exact:true}).first().click();await expect(page).toHaveURL(new RegExp('/portal/apply/'+fixture.staffJobSlug+'$'));
  await expect(page.getByRole('heading',{name:'Applicant sign in',exact:true})).toBeVisible();
 }
});

test('required guidance permits profile drafts, prevents incomplete applications and exposes application history',async({page})=>{
 await login(page);const initial=await(await page.request.get('/api/portal/profile')).json();
 try{
  await page.goto('/portal/profile');await expect(page.getByRole('region',{name:'Profile requirements'})).toContainText('Required to apply');
  await expect(page.getByLabel('Phone number',{exact:true})).toHaveAccessibleDescription(/Required to apply/);
  await expect(page.getByLabel('Education',{exact:true})).toHaveAccessibleDescription('Optional');
  await expect(page.getByLabel('Full name',{exact:true})).toHaveAttribute('required','');
  await page.getByLabel('Phone number',{exact:true}).fill('');await page.getByRole('button',{name:'Save profile',exact:true}).click();await expect(page.getByRole('status')).toContainText('Profile saved');
  await page.reload();await expect(page.getByLabel('Phone number',{exact:true})).toHaveValue('');
  await page.goto('/portal/apply/'+fixture.staffJobSlug);await expect(page.getByRole('heading',{name:'Finish your profile first.',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:"Submit — I'm interested",exact:true})).toHaveCount(0);
  await page.goto('/portal/profile');await page.getByRole('navigation',{name:'My profile actions'}).getByRole('link',{name:'My applications',exact:true}).click();await expect(page).toHaveURL(/\/portal\/applications$/);
 }finally{
  const current=await(await page.request.get('/api/portal/profile')).json();
  const restored=await page.request.put('/api/portal/profile',{headers:{origin:config.baseURL},data:{data:initial.data,resumeId:initial.resume_id,revision:current.revision}});expect(restored.status()).toBe(200);
 }
 for(const width of [320,390,1440]){await page.setViewportSize({width,height:900});await page.goto('/portal/profile');await fits(page);await page.screenshot({path:evidence+'/03-profile-guidance-'+width+'.png',fullPage:true});}
});
