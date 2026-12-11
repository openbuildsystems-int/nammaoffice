import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PDFDocument } from 'pdf-lib';
import { openStudioNavigation } from './studio-navigation';

const config = JSON.parse(fs.readFileSync('.local/verification.json','utf8'));
const origin = config.baseURL;
test('staff submission, department rejection, resubmission, two approvals and finance receipt work through the UI', async ({ browser }, info) => {
  test.setTimeout(180000);
  if (new URL(config.databaseURL).hostname !== '127.0.0.1' || !new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_')) throw new Error('Isolated local verification only.');
  const db = new Pool({connectionString:config.databaseURL}), contexts: BrowserContext[] = [];
  const original = (await db.query('SELECT modules FROM "user" WHERE id=$1',[config.users.sales.id])).rows[0];
  const originalSettings = (await db.query('SELECT finance_ids FROM studio_reimbursement_settings')).rows[0];
  const name = `Browser ${randomUUID().slice(0,8)}`;
  async function pageFor(key: string): Promise<Page> {
    const context = await browser.newContext({baseURL:origin}); contexts.push(context);
    expect((await context.request.post(`${origin}/api/auth/sign-in/email`,{headers:{origin},data:config.users[key]})).status()).toBe(200);
    const page = await context.newPage(); page.setDefaultTimeout(15000); return page;
  }
  async function confirm(page: Page, name: string) { const dialog=page.getByRole('dialog'); await expect(dialog).toBeVisible(); await dialog.getByRole('button',{name,exact:true}).click(); await expect(dialog).toHaveCount(0); }
  try {
    await db.query('DELETE FROM "rateLimit"'); await db.query('DELETE FROM studio_limits');
    await db.query('UPDATE "user" SET modules=ARRAY[\'reimbursements\'] WHERE id=$1',[config.users.sales.id]);
    const admin = await pageFor('admin');
    expect((await (await admin.request.get(`${origin}/api/studio/status`)).json()).localMail).toBe(true);
    await admin.goto(`${origin}/admin/reimbursements`);
    await admin.getByRole('button',{name:'Reimbursement settings',exact:true}).click();
    await admin.getByRole('button',{name:'Add department',exact:true}).click();
    const department = admin.locator('section[aria-label^="Department "]').last();
    await department.getByLabel('Department name',{exact:true}).fill(name);
    await department.getByLabel('Active for new submissions',{exact:true}).check();
    await department.getByRole('group',{name:'Department reviewers',exact:true}).getByRole('checkbox',{name:/Test member member@/}).check();
    await department.getByRole('group',{name:'Second approvers',exact:true}).getByRole('checkbox',{name:/Test member2 member2@/}).check();
    await admin.getByRole('group',{name:'Finance staff',exact:true}).getByRole('checkbox',{name:/Test spare spare@/}).check();
    for (const width of [390,1440]) { await admin.setViewportSize({width,height:950}); expect(await admin.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true); await admin.screenshot({path:info.outputPath(`settings-${width}.png`),fullPage:true}); }
    await admin.getByRole('button',{name:'Save settings',exact:true}).click();
    await expect(admin.getByRole('status')).toContainText('Reimbursement settings saved.');
    const owner=await pageFor('sales'); await owner.goto(`${origin}/admin`);
    await expect(owner).toHaveURL(`${origin}/admin/reimbursements`);
    const nav = await openStudioNavigation(owner); await expect(nav.getByRole('link',{name:'Reimbursements',exact:true})).toBeVisible();
    await owner.getByRole('button',{name:'New reimbursement',exact:true}).click();
    await owner.getByLabel('Name',{exact:true}).fill('Site visit expenses');
    await owner.getByLabel('Department',{exact:true}).selectOption({label:name});
    await owner.getByLabel('Invoice number',{exact:true}).fill(name+'-INV');
    await owner.getByLabel('Amount (INR)',{exact:false}).fill('1234.56');
    await owner.getByLabel('Description',{exact:true}).fill('Travel to the client site.');
    const pdf=await PDFDocument.create();pdf.addPage().drawText('Local browser test invoice');const bytes=Buffer.from(await pdf.save());
    await owner.getByLabel('Invoice upload',{exact:false}).setInputFiles({name:'invoice.pdf',mimeType:'application/pdf',buffer:bytes});
    await owner.getByRole('button',{name:'Submit for approval',exact:true}).click();
    await expect(owner.locator('.reim-status')).toHaveText('Department review');
    const url=owner.url(), id=new URL(url).searchParams.get('request');expect(id).toBeTruthy();
    await owner.getByRole('button',{name:'Edit reimbursement',exact:true}).click();
    await owner.getByLabel('Description',{exact:true}).fill('Travel to client site with updated invoice details.');
    await owner.getByRole('button',{name:'Save changes & notify',exact:true}).click();
    await expect(owner.getByText('Travel to client site with updated invoice details.',{exact:true}).first()).toBeVisible();
    const head=await pageFor('member');await head.goto(url);
    await head.getByLabel('Add a comment',{exact:true}).fill('Please add the visit purpose.');await head.getByRole('button',{name:'Post comment',exact:true}).click();
    await expect(head.getByText('Please add the visit purpose.',{exact:true})).toBeVisible();
    await head.getByRole('button',{name:'Reject reimbursement',exact:true}).click();
    await head.getByRole('dialog').getByLabel('Reason for rejection',{exact:true}).fill('The meeting purpose is missing.');await confirm(head,'Reject reimbursement');
    await expect(head.locator('.reim-status')).toHaveText('Rejected');
    await owner.reload();await owner.getByRole('button',{name:'Edit reimbursement',exact:true}).click();
    await owner.getByLabel('Description',{exact:true}).fill('Client onboarding meeting and travel.');
    await owner.getByRole('button',{name:'Resubmit for approval',exact:true}).click();await expect(owner.locator('.reim-status')).toHaveText('Department review');
    await head.reload();await head.getByRole('button',{name:'Approve reimbursement',exact:true}).click();await confirm(head,'Confirm approval');
    await expect(head.locator('.reim-status')).toHaveText('Second approval');
    await owner.reload();await expect(owner.getByRole('button',{name:'Edit reimbursement',exact:true})).toHaveCount(0);
    const second=await pageFor('member2');await second.goto(url);
    await second.getByRole('button',{name:'Approve reimbursement',exact:true}).click();await confirm(second,'Confirm approval');await expect(second.locator('.reim-status')).toHaveText('Awaiting payment');
    const finance=await pageFor('spare');await finance.goto(url);
    await finance.getByLabel('Transaction reference',{exact:true}).fill('TRANSFER-'+name);
    await finance.getByLabel('Transfer receipt',{exact:false}).setInputFiles({name:'transfer.pdf',mimeType:'application/pdf',buffer:bytes});
    await finance.getByRole('button',{name:'Record payment',exact:true}).click();await confirm(finance,'Record payment');await expect(finance.locator('.reim-status')).toHaveText('Paid');
    await owner.reload();await expect(owner.getByRole('heading',{name:'Payment completed',exact:true})).toBeVisible();
    const link=owner.getByRole('link',{name:'Download transfer receipt',exact:true});await expect(link).toBeVisible();
    const receipt=await owner.request.get((await link.getAttribute('href'))!);expect(receipt.status()).toBe(200);expect(receipt.headers()['cache-control']).toBe('private, no-store');expect(await receipt.body()).toEqual(bytes);
    await expect(owner.getByText('The meeting purpose is missing.',{exact:true})).toBeVisible();
    for (const width of [390,1440]) { await owner.setViewportSize({width,height:950});expect(await owner.evaluate(()=>document.documentElement.scrollWidth <= innerWidth + 1)).toBe(true);await owner.screenshot({path:info.outputPath(`paid-${width}.png`),fullPage:true}); }
    const anonymous=await browser.newContext();contexts.push(anonymous);const signedOut=await anonymous.newPage();await signedOut.goto(url);await expect(signedOut).toHaveURL(/\/admin\/login\?returnTo=/);expect(new URL(signedOut.url()).searchParams.get('returnTo')).toBe(`/admin/reimbursements?request=${id}`);
  } finally {
    await Promise.all(contexts.map(c=>c.close()));
    await db.query('UPDATE "user" SET modules=$2 WHERE id=$1',[config.users.sales.id,original.modules]);
    await db.query('UPDATE studio_reimbursement_departments SET active=false WHERE name=$1',[name]);
    await db.query('UPDATE studio_reimbursement_settings SET finance_ids=$1,revision=revision+1 WHERE singleton',[originalSettings.finance_ids]);
    await db.end();
  }
});

test('flow chart heads, three approval levels, rejection and finance receipt work on touch screens', async ({ browser }, info) => {
  test.setTimeout(180000);
  const url = new URL(config.databaseURL);
  if (url.hostname !== '127.0.0.1' || !url.pathname.startsWith('/nammaoffice_verify_')) throw new Error('Local isolated verification only.');
  const db = new Pool({ connectionString: config.databaseURL }), contexts: BrowserContext[] = [], errors: string[] = [];
  const originalDepartment = (await db.query("SELECT * FROM studio_reimbursement_departments WHERE name='Infra'")).rows[0];
  const originalFinance = (await db.query('SELECT finance_ids FROM studio_reimbursement_settings')).rows[0];
  const prefix = `Mobile-${randomUUID().slice(0,8)}`;
  async function pageFor(key: string) {
    const context = await browser.newContext({ baseURL: origin, viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
    contexts.push(context);
    expect((await context.request.post('/api/auth/sign-in/email', { headers: { origin }, data: config.users[key] })).status()).toBe(200);
    const page = await context.newPage(); page.on('pageerror', error => errors.push(error.message)); return page;
  }
  async function fit(page: Page) { expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && [...document.querySelectorAll('.studio-main,.reim-workspace,.reim-panel,.reim-department')].every(node => node.scrollWidth <= node.clientWidth + 1))).toBe(true); }
  async function confirm(page: Page, label: string) { const dialog = page.getByRole('dialog'); await expect(dialog).toBeVisible(); await fit(page); await dialog.getByRole('button', { name: label, exact: true }).tap(); await expect(dialog).toHaveCount(0); }
  async function approve(page: Page, claimURL: string) { await page.goto(claimURL); await fit(page); await page.getByRole('button', { name: 'Approve reimbursement', exact: true }).tap(); await confirm(page, 'Confirm approval'); }
  try {
    await db.query('DELETE FROM "rateLimit"'); await db.query('DELETE FROM studio_limits');
    const admin = await pageFor('admin'); await admin.goto('/admin/reimbursements');
    await admin.getByRole('button', { name: 'Reimbursement settings', exact: true }).tap();
    const department = admin.locator('.reim-department').filter({ has: admin.getByText('Infra', { exact: true }) });
    await department.locator('summary').tap();
    await expect(department.getByLabel('Head / role name (L1)', { exact: true })).toHaveValue('Akilan');
    await expect(department.getByLabel('Head / role name (L2)', { exact: true })).toHaveValue('Pavish');
    await expect(department.getByLabel('Head / role name (L3)', { exact: true })).toHaveValue('Harishankher Selvaraj (VP)');
    await department.getByLabel('Active for new submissions', { exact: true }).check();
    await admin.getByRole('button', { name: 'Save settings', exact: true }).tap();
    const settingsError = admin.locator('.reim-settings').getByRole('alert');
    await expect(settingsError).toContainText('different active reviewer');
    await expect(settingsError).toBeFocused(); await expect(settingsError).toBeInViewport();
    await department.getByRole('group', { name: 'Department reviewers', exact: true }).getByRole('checkbox', { name: /Test member member@/ }).check();
    await department.getByRole('group', { name: 'Second approvers', exact: true }).getByRole('checkbox', { name: /Test member2 member2@/ }).check();
    await department.getByRole('group', { name: 'VP approvers (L3)', exact: true }).getByRole('checkbox', { name: /Test admin admin@/ }).check();
    await expect(department.getByRole('list', { name: 'Selected vp approvers (l3)' })).toContainText('Test admin');
    await department.getByLabel('Active for new submissions', { exact: true }).check();
    await admin.getByRole('group', { name: 'Finance staff', exact: true }).getByRole('checkbox', { name: /Test spare spare@/ }).check();
    for (const width of [320,390,768,1440]) {
      await admin.setViewportSize({width,height:844}); await fit(admin);
      await department.locator('summary').evaluate(node=>node.scrollIntoView({block:'start'}));
      await admin.screenshot({path:info.outputPath(`chart-department-${width}.png`)});
    }
    await admin.setViewportSize({width:390,height:844});
    await admin.getByRole('button', { name: 'Save settings', exact: true }).tap();
    await expect(admin.getByRole('status')).toContainText('Reimbursement settings saved.');
    const owner = await pageFor('sales'); await owner.goto('/admin/reimbursements');
    await owner.getByRole('button', { name: 'New reimbursement', exact: true }).tap();
    await owner.getByLabel('Name', { exact: true }).fill(`${prefix} infrastructure site visit`);
    await owner.getByLabel('Department', { exact: true }).selectOption({label:'Infra'});
    const route = owner.getByRole('region', { name: 'Approval route' });
    await expect(route).toContainText('Akilan'); await expect(route).toContainText('Pavish'); await expect(route).toContainText('Harishankher Selvaraj (VP)');
    await owner.getByLabel('Invoice number', { exact: true }).fill(`${prefix}-LONG-INVOICE-REFERENCE-1234567890`);
    await owner.getByLabel('Amount (INR)', { exact: true }).fill('2380.75');
    await owner.getByLabel('Description', { exact: true }).fill('Infrastructure materials purchased during the Kongu site inspection.');
    const pdf=await PDFDocument.create();pdf.addPage().drawText('Local mobile reimbursement invoice and transfer receipt');const bytes=Buffer.from(await pdf.save());
    await owner.getByLabel('Invoice upload', { exact: true }).setInputFiles({name:'mobile-invoice.pdf',mimeType:'application/pdf',buffer:bytes});
    for (const width of [320,390]) { await owner.setViewportSize({width,height:844}); await fit(owner); await owner.screenshot({path:info.outputPath(`mobile-form-${width}.png`),fullPage:true}); }
    await owner.getByRole('button', { name: 'Submit for approval', exact: true }).tap();
    await expect(owner.locator('.reim-status')).toHaveText('Department review');
    const claimURL = owner.url();
    await owner.getByRole('button', { name: 'Edit reimbursement', exact: true }).tap();
    await owner.getByLabel('Description', { exact: true }).fill('Updated infrastructure materials invoice with site and purchase details.');
    await owner.getByRole('button', { name: 'Save changes & notify', exact: true }).tap();
    await expect(owner.locator('.reim-status')).toHaveText('Department review');
    const head = await pageFor('member'); await head.goto(claimURL);
    await head.getByLabel('Add a comment', { exact: true }).fill('Please confirm the site name on the invoice.');
    await head.getByRole('button', { name: 'Post comment', exact: true }).tap();
    await expect(head.getByText('Please confirm the site name on the invoice.', { exact: true })).toBeVisible();
    await head.getByRole('button', { name: 'Reject reimbursement', exact: true }).tap();
    await head.getByRole('dialog').getByLabel('Reason for rejection', { exact: true }).fill('Add the site name before approval.');
    await confirm(head,'Reject reimbursement'); await expect(head.locator('.reim-status')).toHaveText('Rejected');
    await owner.reload(); await owner.getByRole('button', { name: 'Edit reimbursement', exact: true }).tap();
    await owner.getByLabel('Description', { exact: true }).fill('Kongu site: infrastructure materials invoice and purchase details.');
    await owner.getByRole('button', { name: 'Resubmit for approval', exact: true }).tap();
    await expect(owner.locator('.reim-status')).toHaveText('Department review');
    await approve(head,claimURL); await expect(head.locator('.reim-status')).toHaveText('Second approval');
    const second = await pageFor('member2'); await approve(second,claimURL);
    await expect(second.locator('.reim-status')).toHaveText('VP approval (L3)');
    await owner.reload(); await expect(owner.getByRole('button', { name: 'Edit reimbursement', exact: true })).toHaveCount(0);
    await expect(owner.locator('.reim-stages [aria-current="step"]')).toContainText('Harishankher Selvaraj');
    await owner.screenshot({path:info.outputPath('mobile-waiting-vp.png'),fullPage:true});
    await admin.goto('/admin/reimbursements'); await admin.getByRole('button', { name: 'Needs my action', exact: true }).tap();
    await fit(admin); await admin.locator('.reim-record-link').filter({hasText:prefix}).tap();
    await admin.getByRole('button', { name: 'Approve reimbursement', exact: true }).tap(); await confirm(admin,'Confirm approval');
    await expect(admin.locator('.reim-status')).toHaveText('Awaiting payment');
    const finance = await pageFor('spare'); await finance.goto(claimURL);
    await finance.getByLabel('Transaction reference', { exact: true }).fill(`${prefix}-BANK-TRANSFER-1234567890`);
    await finance.getByLabel('Transfer receipt', { exact: true }).setInputFiles({name:'mobile-transfer.pdf',mimeType:'application/pdf',buffer:bytes});
    await finance.setViewportSize({width:320,height:844}); await fit(finance);
    await finance.getByRole('button', { name: 'Record payment', exact: true }).tap(); await confirm(finance,'Record payment');
    await expect(finance.locator('.reim-status')).toHaveText('Paid');
    await owner.reload(); await expect(owner.getByRole('heading', { name: 'Payment completed', exact: true })).toBeVisible();
    const downloadPromise = owner.waitForEvent('download'); await owner.getByRole('link', { name: 'Download transfer receipt', exact: true }).tap();
    const download = await downloadPromise; expect(download.suggestedFilename()).toBe('mobile-transfer.pdf'); expect(fs.readFileSync((await download.path())!)).toEqual(bytes);
    for (const width of [320,390,768,1440]) {
      await owner.setViewportSize({width,height:844}); await fit(owner);
      await owner.screenshot({path:info.outputPath(`chart-paid-${width}.png`),fullPage:true});
    }
    await owner.setViewportSize({width:320,height:844}); await owner.getByRole('button', { name: 'All requests', exact: true }).tap();
    await owner.getByLabel('Search requests', { exact: true }).fill(prefix); await expect(owner.locator('.reim-record-link').filter({hasText:prefix})).toBeVisible(); await fit(owner);
    await owner.screenshot({path:info.outputPath('mobile-request-list.png'),fullPage:true});
    expect(errors).toEqual([]);
  } finally {
    await Promise.all(contexts.map(c=>c.close()));
    await db.query('UPDATE studio_reimbursement_departments SET active=$2,reviewer_ids=$3,second_ids=$4,third_ids=$5 WHERE id=$1',[originalDepartment.id,originalDepartment.active,originalDepartment.reviewer_ids,originalDepartment.second_ids,originalDepartment.third_ids]);
    await db.query('UPDATE studio_reimbursement_settings SET finance_ids=$1,revision=revision+1 WHERE singleton',[originalFinance.finance_ids]);
    await db.end();
  }
});
