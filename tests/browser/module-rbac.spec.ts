import { test, expect } from '@playwright/test';
import fs from 'node:fs';
import { Pool } from 'pg';
import { openStudioNavigation } from './studio-navigation';

const fixture=JSON.parse(fs.readFileSync('.local/verification.json','utf8'));
for(const width of [1440,390,320]) test(`super admin grants and revokes admin module access at ${width}px`,async({browser},info)=>{
  const database=new URL(fixture.databaseURL);
  if(database.hostname!=='127.0.0.1'||!database.pathname.startsWith('/nammaoffice_verify_'))throw new Error('Isolated local fixture required');
  const db=new Pool({connectionString:fixture.databaseURL});
  const original=(await db.query('SELECT role,modules FROM "user" WHERE id=$1',[fixture.users.manager.id])).rows[0];
  const root=await browser.newContext({baseURL:fixture.baseURL,viewport:{width,height:980}});
  const member=await browser.newContext({baseURL:fixture.baseURL,viewport:{width,height:980}});
  const errors:string[]=[];
  try {
    await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM studio_limits');
    await db.query('UPDATE "user" SET role=\'admin\',modules=\'{}\' WHERE id=$1',[fixture.users.manager.id]);
    const login=async(context:typeof root,key:string)=>expect((await context.request.post('/api/auth/sign-in/email',{headers:{origin:fixture.baseURL},data:fixture.users[key]})).status()).toBe(200);
    await login(root,'admin');await login(member,'manager');
    const ownerPage=await root.newPage(),userPage=await member.newPage();
    ownerPage.on('pageerror',e=>errors.push(e.message));userPage.on('pageerror',e=>errors.push(e.message));
    await userPage.goto('/admin');await expect(userPage).toHaveURL(/\/admin\/security$/);
    await ownerPage.goto('/admin/users');
    const row=ownerPage.getByRole('row').filter({hasText:fixture.users.manager.email});
    await row.getByRole('button',{name:'Edit access',exact:true}).click();
    let dialog=ownerPage.getByRole('dialog');await expect(dialog).toBeVisible();
    await dialog.getByRole('checkbox',{name:'Reimbursements for Test manager',exact:true}).check();
    await dialog.getByRole('checkbox',{name:'AI Review for Test manager',exact:true}).check();
    expect(await ownerPage.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)).toBe(true);
    await ownerPage.screenshot({path:info.outputPath(`access-${width}.png`),fullPage:true});
    await dialog.getByRole('button',{name:'Save access',exact:true}).click();await expect(dialog).toHaveCount(0);
    await login(member,'manager');await userPage.goto('/admin');await expect(userPage).toHaveURL(/\/admin\/reimbursements$/);
    const nav=await openStudioNavigation(userPage);
    await expect(nav.getByRole('link',{name:'Reimbursements',exact:true})).toBeVisible();
    await expect(nav.getByRole('link',{name:'AI Review',exact:true})).toBeVisible();
    await expect(nav.getByRole('link',{name:'Proposal generator',exact:true})).toHaveCount(0);
    await expect(nav.getByRole('link',{name:'Team & access',exact:true})).toHaveCount(0);
    expect((await member.request.get('/api/studio/users')).status()).toBe(403);
    await row.getByRole('button',{name:'Edit access',exact:true}).click();dialog=ownerPage.getByRole('dialog');
    await dialog.getByRole('checkbox',{name:'Reimbursements for Test manager',exact:true}).uncheck();
    await dialog.getByRole('checkbox',{name:'AI Review for Test manager',exact:true}).uncheck();
    await dialog.getByRole('button',{name:'Save access',exact:true}).click();await expect(dialog).toHaveCount(0);
    expect((await member.request.get('/api/studio/reimbursements')).status()).toBe(401);
    await login(member,'manager');expect((await member.request.get('/api/studio/ai-review')).status()).toBe(403);
    await userPage.goto('/admin');await expect(userPage).toHaveURL(/\/admin\/security$/);
    expect(errors).toEqual([]);
  } finally {
    await root.close();await member.close();
    await db.query('UPDATE "user" SET role=$2,modules=$3 WHERE id=$1',[fixture.users.manager.id,original.role,original.modules]);await db.end();
  }
});
