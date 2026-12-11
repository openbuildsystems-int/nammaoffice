import { expectStudioReady } from "./studio-navigation";
import { test, expect, type Page } from "./dialog-fixture";
import { confirmDialog } from "./dialog-fixture";
import fs from "node:fs";
import { Pool } from "pg";
const config=JSON.parse(fs.readFileSync(".local/verification.json","utf8"));
let previousHeads:{head_user_ids:string[];additional_emails:string[]}|undefined;
test.beforeEach(async({request})=>{
 const url=new URL(config.databaseURL);
 if(!["127.0.0.1","localhost"].includes(url.hostname)||!url.pathname.startsWith("/nammaoffice_verify_"))throw new Error("Isolated fixtures required.");
 const db=new Pool({connectionString:config.databaseURL});await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM studio_limits');await db.end();
 expect((await request.post("/api/auth/sign-in/email",{headers:{origin:config.baseURL},data:config.users.admin})).status()).toBe(200);
 expect((await(await request.get("/api/studio/status")).json()).localMail).toBe(true);
 const heads=await(await request.get("/api/studio/module-heads/proposals")).json();previousHeads=heads;
 expect((await request.put("/api/studio/module-heads/proposals",{headers:{origin:config.baseURL},data:{revision:heads.revision,head_user_ids:[config.users.admin.id,config.users.manager.id],additional_emails:[]}})).status()).toBe(200);
});
test.afterEach(async({request})=>{if(previousHeads){const heads=await(await request.get("/api/studio/module-heads/proposals")).json();expect((await request.put("/api/studio/module-heads/proposals",{headers:{origin:config.baseURL},data:{revision:heads.revision,head_user_ids:previousHeads.head_user_ids,additional_emails:previousHeads.additional_emails}})).status()).toBe(200);previousHeads=undefined;}});
async function login(page:Page,role:string){
 await page.goto("/admin/login");await page.getByLabel("Email address").fill(config.users[role].email);await page.getByLabel("Password",{exact:true}).fill(config.users[role].password);await page.getByRole("button",{name:"Sign in",exact:true}).click();await expectStudioReady(page);
}
test("staff can generate and an assigned admin head can approve the exact PDF",async({page,browser,guardNativeDialogs})=>{
 test.setTimeout(120000);
 await login(page,"sales");
 await expect(page.getByRole("navigation",{name:"Studio navigation"}).getByRole("link",{name:"Proposal generator"})).toBeVisible();
 await expect(page.getByRole("navigation",{name:"Studio navigation"}).getByRole("link",{name:"Blogs",exact:true})).toHaveCount(0);
 await page.goto("/admin/proposals");
 await page.getByRole("button",{name:"New proposal",exact:true}).first().click();
 const name=`Browser proposal ${Date.now()}`;
 await page.getByLabel("Client name",{exact:true}).fill(name);
 await page.getByLabel("Seat count",{exact:true}).fill("10");
 await page.getByLabel("Monthly cost per seat (₹)",{exact:true}).fill("9500");
 await page.getByRole("button",{name:"Generate & send for approval",exact:true}).click();
 await expect(page.getByRole("heading",{name,exact:true})).toBeVisible({timeout:60000});
 await expect(page.getByText("Pending approval",{exact:true}).first()).toBeVisible();
 await expect(page.getByRole("button",{name:"Approve",exact:true})).toHaveCount(0);
 const frame=page.locator('iframe[title^="Proposal"]');await expect(frame).toHaveAttribute("src",/preview\.pdf$/);
 const src=await frame.getAttribute("src");const id=src!.split("/")[4];
 const manager=await browser.newContext({baseURL:config.baseURL});const review=await manager.newPage();guardNativeDialogs(review);
 try{
  await login(review,"manager");await review.goto(`/admin/proposals?proposal=${id}`);
  await expect(review.getByRole("heading",{name,exact:true})).toBeVisible();
  await review.getByRole("button",{name:"Approve",exact:true}).click();
  await confirmDialog(review,"Approve proposal?","Approve proposal");
  await expect(review.getByText("Approved",{exact:true}).first()).toBeVisible();
  await page.reload();await page.goto(`/admin/proposals?proposal=${id}`);
  await expect(page.getByRole("button",{name:"Download PDF",exact:true})).toBeVisible();
  await expect(page.locator('iframe[title^="Proposal"]')).toHaveAttribute("src",/view\.pdf$/);
  const downloadPromise=page.waitForEvent("download");await page.getByRole("button",{name:"Download PDF",exact:true}).click();const download=await downloadPromise;expect(download.suggestedFilename()).toMatch(/\.pdf$/);await download.saveAs(".local/proposal-browser-download.pdf");
  await page.screenshot({path:".local/proposal-browser-desktop.png",fullPage:true});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:".local/proposal-browser-mobile.png",fullPage:true});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 }finally{await manager.close();}
});
test("super admin grants proposal access through Team and access",async({page,browser,guardNativeDialogs})=>{
 await login(page,"admin");await page.goto("/admin/users");
 const priorUsers=await (await page.request.get("/api/studio/users")).json();
 const priorGrants=priorUsers.find((u:{id:string})=>u.id===config.users.member2.id).modules;
 const row=page.getByRole("row").filter({hasText:config.users.member2.email});
 await expect(row.getByRole("combobox")).toHaveValue("member");
 await expect(row.getByRole("combobox").locator("option")).toHaveCount(3);
 await expect(page.getByRole("row").filter({hasText:config.users.admin.email})).toHaveCount(1);
 const staff=await browser.newContext({baseURL:config.baseURL}),member=await staff.newPage();guardNativeDialogs(member);
 try{
  await login(member,"member2");await member.goto("/admin/proposals");await expect(member).toHaveURL(/\/admin\/locations$/);
  await row.getByRole("button",{name:"Edit access",exact:true}).click();
  await page.getByRole("dialog").getByRole("checkbox",{name:/Proposal generator/}).check();
  await confirmDialog(page,/Edit access for/,"Save access");await expect(page.locator('.studio-alert.success[role="status"]')).toContainText("Account updated");
  await row.getByRole("button",{name:"Edit access",exact:true}).click();await expect(page.getByRole("dialog").getByRole("checkbox",{name:/Proposal generator/})).toBeChecked();await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
  await member.evaluate(()=>window.dispatchEvent(new Event("focus")));await expect(member).toHaveURL(/\/admin\/login$/);
  await login(member,"member2");await member.goto("/admin/proposals");await expect(member.getByRole("heading",{name:"Proposals",exact:true})).toBeVisible();
  await row.getByRole("button",{name:"Edit access",exact:true}).click();
  await page.getByRole("dialog").getByRole("checkbox",{name:/Proposal generator/}).uncheck();
  await confirmDialog(page,/Edit access for/,"Save access");await expect(page.locator('.studio-alert.success[role="status"]')).toContainText("Account updated");
  await row.getByRole("button",{name:"Edit access",exact:true}).click();await expect(page.getByRole("dialog").getByRole("checkbox",{name:/Proposal generator/})).not.toBeChecked();await page.getByRole("dialog").getByRole("button",{name:"Cancel",exact:true}).click();
  await member.evaluate(()=>window.dispatchEvent(new Event("focus")));await expect(member).toHaveURL(/\/admin\/login$/);
 }finally{
  await page.request.patch("/api/studio/users",{headers:{origin:config.baseURL},data:{id:config.users.member2.id,action:"modules",modules:priorGrants}});await staff.close();
 }
});

test("proposal data stays private when switching accounts in the same tab",async({page})=>{
 test.setTimeout(120000);
 await login(page,"admin");
 await page.getByRole("navigation",{name:"Studio navigation"}).getByRole("link",{name:"Proposal generator"}).click();
 await page.getByRole("button",{name:"New proposal",exact:true}).first().click();
 const privateName=`Private admin proposal ${Date.now()}`;
 await page.getByLabel("Client name",{exact:true}).fill(privateName);
 await page.getByLabel("Seat count",{exact:true}).fill("8");
 await page.getByLabel("Monthly cost per seat (₹)",{exact:true}).fill("7200");
 await page.getByRole("button",{name:"Generate draft",exact:true}).click();
 await expect(page.getByRole("heading",{name:privateName,exact:true})).toBeVisible({timeout:60000});
 await page.getByRole("button",{name:"All proposals",exact:true}).first().click();
 await expect(page.getByRole("button",{name:privateName,exact:true})).toBeVisible();
 await page.getByRole("button",{name:privateName,exact:true}).click();
 await expect(page.getByRole("heading",{name:privateName,exact:true})).toBeVisible();
 await page.goBack();
 await expect(page.getByRole("heading",{name:"Proposals",exact:true})).toBeVisible();
 await page.goForward();
 await expect(page.getByRole("heading",{name:privateName,exact:true})).toBeVisible();
 await page.getByRole("button",{name:"Sign out",exact:true}).click();
 await expect(page).toHaveURL(/\/admin\/login$/);
 await page.getByLabel("Email address").fill(config.users.sales.email);
 await page.getByLabel("Password",{exact:true}).fill(config.users.sales.password);
 await page.getByRole("button",{name:"Sign in",exact:true}).click();
 await expectStudioReady(page);
 await page.evaluate((name)=>{
  document.documentElement.dataset.proposalPrivacyLeak="false";
  new MutationObserver(()=>{
   if(document.querySelector(".proposal-workspace")?.textContent?.includes(name))document.documentElement.dataset.proposalPrivacyLeak="true";
  }).observe(document.body,{childList:true,subtree:true,characterData:true});
 },privateName);
 await page.getByRole("navigation",{name:"Studio navigation"}).getByRole("link",{name:"Proposal generator"}).click();
 await expect(page.getByRole("heading",{name:"Proposals",exact:true})).toBeVisible();
 await expect(page.getByRole("button",{name:"New proposal",exact:true}).first()).toBeVisible();
 await expect(page.getByText("Loading proposals…",{exact:true})).toHaveCount(0);
 await expect(page.getByRole("button",{name:privateName,exact:true})).toHaveCount(0);
 await expect(page.locator(".proposal-workspace").getByRole("button",{name:"Settings",exact:true})).toHaveCount(0);
 expect(await page.evaluate(()=>document.documentElement.dataset.proposalPrivacyLeak)).toBe("false");
});
