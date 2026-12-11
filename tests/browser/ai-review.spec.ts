import { test, expect, type BrowserContext } from '@playwright/test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { reviewDocxFixture, reviewWordParts } from '../fixtures/review-docx';

const c=JSON.parse(fs.readFileSync('.local/verification.json','utf8'));
test('staff upload, review findings, comments, sharing, report and admin checklist work in the browser',async({browser},info)=>{
  test.setTimeout(150000);
  if(new URL(c.databaseURL).hostname!=='127.0.0.1'||!new URL(c.databaseURL).pathname.startsWith('/nammaoffice_verify_'))throw Error('Isolated fixture only');
  const db=new Pool({connectionString:c.databaseURL}),contexts:BrowserContext[]=[],name=`Browser review ${randomUUID().slice(0,8)}`;
  const settings=(await db.query('SELECT * FROM studio_review_settings')).rows[0],profiles=(await db.query('SELECT * FROM studio_review_profiles')).rows;
  async function pageFor(user:string){const context=await browser.newContext({baseURL:c.baseURL});contexts.push(context);expect((await context.request.post('/api/auth/sign-in/email',{headers:{origin:c.baseURL},data:c.users[user]})).status()).toBe(200);const page=await context.newPage();page.setDefaultTimeout(15000);return page;}
  let id='';
  try {
    await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM studio_limits');
    const admin=await pageFor('admin');await admin.goto('/admin/ai-review');
    await expect(admin.getByText('AI connection needs setup',{exact:true})).toBeVisible();
    await admin.getByRole('button',{name:'Review settings',exact:true}).click();await admin.getByRole('button',{name:'Configure AI connection',exact:true}).click();
    await admin.getByLabel('OpenAI API key',{exact:true}).fill('sk-browser-fixture-not-a-real-credential-000000');await admin.getByLabel('Enable AI reviews',{exact:true}).check();
    await admin.getByRole('button',{name:'Save connection',exact:true}).click();await expect(admin.getByRole('status')).toContainText('AI connection settings saved.');
    await admin.getByRole('button',{name:'Configure AI connection',exact:true}).click();
    await admin.getByRole('combobox',{name:'AI provider',exact:true}).selectOption('openrouter');
    await expect(admin.getByRole('textbox',{name:'Model',exact:true})).toHaveValue('openai/gpt-4.1');
    await expect(admin.getByText(/Uploaded content is sent to OpenRouter and the selected model provider/)).toBeVisible();
    await admin.getByRole('button',{name:'Save connection',exact:true}).click();await expect(admin.getByRole('alert').filter({hasText:'Add an OpenRouter API key'})).toBeVisible();
    await admin.getByLabel('OpenRouter API key',{exact:true}).fill('sk-or-v1-browser-fixture-not-a-real-credential-000000');
    await admin.getByRole('button',{name:'Show API key',exact:true}).click();await expect(admin.getByLabel('OpenRouter API key',{exact:true})).toHaveAttribute('type','text');
    await admin.getByRole('combobox',{name:'AI provider',exact:true}).selectOption('openai');await expect(admin.getByLabel('OpenAI API key',{exact:true})).toHaveValue('');
    await admin.getByRole('combobox',{name:'AI provider',exact:true}).selectOption('openrouter');await expect(admin.getByLabel('OpenRouter API key',{exact:true})).toHaveAttribute('type','password');
    await admin.getByLabel('OpenRouter API key',{exact:true}).fill('sk-or-v1-browser-fixture-not-a-real-credential-000000');
    for(const width of [390,1440]){await admin.setViewportSize({width,height:1000});expect(await admin.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await admin.screenshot({path:info.outputPath(`connection-${width}.png`),fullPage:true});}
    await admin.getByRole('button',{name:'Save connection',exact:true}).click();await expect(admin.getByRole('status')).toContainText('AI connection settings saved.');
    await expect(admin.locator('.ai-facts')).toContainText('OpenRouter');
    await admin.getByRole('button',{name:/Proposal review.*Version/}).click();
    await admin.getByRole('textbox',{name:/^Required sections/}).fill('Commercial terms\nAgreement period');
    await admin.getByLabel('Approved wording and reference facts',{exact:false}).fill('Company name: NammaOffice');
    await admin.getByRole('button',{name:'Save checklist',exact:true}).click();await expect(admin.getByRole('status')).toContainText('Review checklist saved.');
    const owner=await pageFor('sales');await owner.goto('/admin/ai-review');await owner.getByRole('button',{name:'New review',exact:true}).click();
    await owner.getByLabel('Review title',{exact:true}).fill(name);await owner.getByLabel('Review checklist',{exact:true}).selectOption({label:'Proposal review'});
    await owner.getByLabel('Expected facts for this document',{exact:false}).fill('Customer: Example Limited. Monthly fee: INR 10000.');
    await owner.locator('input[type=file]').setInputFiles({name:'agreement.docx',mimeType:'application/vnd.openxmlformats-officedocument.wordprocessingml.document',buffer:reviewDocxFixture(reviewWordParts)});
    await owner.getByRole('group',{name:'Share with colleagues'}).getByRole('checkbox',{name:/Test member member@/}).check();
    await owner.getByRole('checkbox',{name:/Send this document.*OpenRouter and the selected model provider.*openai\/gpt-4.1/}).check();
    for(const width of [390,1440]){await owner.setViewportSize({width,height:1000});expect(await owner.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await owner.screenshot({path:info.outputPath(`upload-${width}.png`),fullPage:true});}
    await owner.getByRole('button',{name:'Start AI review',exact:true}).click();await expect(owner).toHaveURL(/review=/);id=new URL(owner.url()).searchParams.get('review')!;
    await expect(owner.locator('.ai-status-queued')).toBeVisible();
    const stored=(await db.query('SELECT profile,expected_facts,provider,model FROM studio_reviews WHERE id=$1',[id])).rows[0];
    expect(stored.provider).toBe('openrouter');expect(stored.model).toBe('openai/gpt-4.1');
    expect(stored.profile.name).toBe('Proposal review');expect(stored.profile.required_sections).toContain('Commercial terms');expect(stored.expected_facts).toContain('Example Limited');
    await db.query("UPDATE studio_reviews SET status='failed',failure='Simulated provider interruption',revision=revision+1 WHERE id=$1",[id]);
    await owner.getByRole('button',{name:'Refresh',exact:true}).click();await expect(owner.locator('.ai-status-failed')).toBeVisible();
    await owner.getByRole('button',{name:'Retry review',exact:true}).click();
    const retry=owner.getByRole('dialog');await expect(retry).toContainText('OpenRouter and the selected model provider using openai/gpt-4.1');
    await retry.getByRole('button',{name:'Retry review',exact:true}).click();await expect(owner.locator('.ai-status-queued')).toBeVisible();
    const consent=(await db.query("SELECT detail FROM studio_review_events WHERE review_id=$1 AND action='retry'",[id])).rows[0].detail;
    expect(consent).toEqual({consent:true,provider:'openrouter',model:'openai/gpt-4.1'});
    // The worker is verified separately by test-ai-review.ts. Seed only this isolated browser fixture's result.
    await db.query("UPDATE studio_reviews SET status='completed',result=$2,revision=revision+1,finished_at=now() WHERE id=$1",[id,{summary:'One spelling issue found in the opening paragraph.',coverage:'complete',warnings:[],findings:[{category:'spelling',severity:'minor',location:'document, paragraph 1',page:null,quote:'aggreement',explanation:'Correct the spelling of agreement.',suggestion:'agreement',basis:'document',reference:''}]}]);
    await expect(owner.locator('.ai-status-completed')).toBeVisible();await expect(owner.getByRole('heading',{name:'1 finding · 1 open'})).toBeVisible();
    const shared=await pageFor('member');await shared.goto(`/admin/ai-review?review=${id}`);await expect(shared.getByRole('button',{name:'Manage sharing'})).toHaveCount(0);
    await shared.getByRole('button',{name:'Review this finding',exact:true}).click();await shared.getByLabel('Finding status',{exact:true}).selectOption('resolved');await shared.getByLabel('Reviewer note',{exact:true}).fill('Corrected the working copy.');await shared.getByRole('button',{name:'Save finding decision',exact:true}).click();await expect(shared.getByRole('heading',{name:'1 finding · 0 open'})).toBeVisible();
    await shared.getByLabel('Add a comment',{exact:true}).fill('Please verify the final customer name.');await shared.getByRole('button',{name:'Post comment',exact:true}).click();await expect(shared.getByText('Please verify the final customer name.',{exact:true})).toBeVisible();
    const download=shared.waitForEvent('download');await shared.getByRole('link',{name:'Download review report',exact:true}).click();const report=await download;const reportPath=await report.path();expect(fs.readFileSync(reportPath!,'utf8')).toContain('Corrected the working copy.');
    for(const width of [390,1440]){await shared.setViewportSize({width,height:1000});expect(await shared.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);await expect(shared.locator('.studio-header')).toHaveCount(1);await shared.locator('.ai-finding').scrollIntoViewIfNeeded();await shared.screenshot({path:info.outputPath(`review-${width}.png`)});}
    await owner.reload();await owner.getByRole('button',{name:'Manage sharing',exact:true}).click();await owner.getByRole('group',{name:'Share with colleagues'}).getByRole('checkbox',{name:/Test member member@/}).uncheck();await owner.getByRole('button',{name:'Save sharing',exact:true}).click();await expect(owner.getByRole('button',{name:'Save sharing',exact:true})).toHaveCount(0);expect((await shared.request.get(`/api/studio/ai-review/${id}`)).status()).toBe(404);
    await owner.getByRole('button',{name:'New review',exact:true}).click();await owner.getByLabel('Review title',{exact:true}).fill('Unsaved draft');await owner.getByRole('button',{name:'All reviews',exact:true}).click();await expect(owner.getByLabel('Review title',{exact:true})).toHaveValue('Unsaved draft');await owner.getByRole('button',{name:'Discard upload',exact:true}).click();await expect(owner.getByRole('button',{name:new RegExp(name)})).toBeVisible();
  } finally {
    if(id){await db.query('DELETE FROM studio_review_events WHERE review_id=$1',[id]);await db.query('DELETE FROM studio_review_runs WHERE review_id=$1',[id]);await db.query('DELETE FROM studio_reviews WHERE id=$1',[id]);}
    await db.query('UPDATE studio_review_settings SET revision=$1,enabled=$2,model=$3,encrypted_key=$4,daily_limit=$5,provider=$6,encrypted_openrouter_key=$7',[settings.revision,settings.enabled,settings.model,settings.encrypted_key,settings.daily_limit,settings.provider,settings.encrypted_openrouter_key]);
    for(const p of profiles)await db.query('UPDATE studio_review_profiles SET revision=$2,required_sections=$3,reference_text=$4 WHERE id=$1',[p.id,p.revision,p.required_sections,p.reference_text]);
    for(const context of contexts)await context.close();await db.end();
  }
});
