import { promises as fs } from "node:fs";
import assert from "node:assert/strict";
import { Pool } from "pg";
import { randomUUID } from "node:crypto";
const config=JSON.parse(await fs.readFile(".local/verification.json","utf8"));
const url=new URL(config.databaseURL);
if(!["127.0.0.1","localhost"].includes(url.hostname)||!url.pathname.startsWith("/nammaoffice_verify_"))throw new Error("Isolated local database required.");
const db=new Pool({connectionString:config.databaseURL});let checks=0;
function eq(a:unknown,b:unknown,label:string){assert.deepEqual(a,b,label);checks++;}
class Client {
  cookie="";
  async call(path:string,method="GET",data?:unknown,origin=config.baseURL){
    const r=await fetch(config.baseURL+path,{method,redirect:"manual",headers:{origin,cookie:this.cookie,"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});
    if(r.headers.getSetCookie().length)this.cookie=r.headers.getSetCookie().map(c=>c.split(";")[0]).join("; ");
    return r;
  }
  async login(key:string){eq((await this.call("/api/auth/sign-in/email","POST",config.users[key])).status,200,`${key} login`);}
}
const superAdmin=new Client(),admin=new Client(),sales=new Client(),staff=new Client(),anon=new Client();
const api="/api/studio/proposals";
const originalGrants=(await db.query('SELECT id,modules FROM "user"')).rows;
let originalHeads:{head_user_ids:string[];additional_emails:string[]}|undefined;
async function expectStatus(r:Response,status:number,label:string){const text=await r.text();assert.equal(r.status,status,`${label}: ${text.slice(0,350)}`);checks++;return text?JSON.parse(text):null;}
try {
  await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM studio_limits');
  await Promise.all([superAdmin.login("admin"),admin.login("manager"),sales.login("sales"),staff.login("member2")]);
  eq((await expectStatus(await superAdmin.call("/api/studio/status"),200,"Verification server status")).localMail,true,"Proposal tests require local-only mail");
  const heads=await expectStatus(await superAdmin.call("/api/studio/module-heads/proposals"),200,"Read proposal heads");originalHeads=heads;
  await expectStatus(await superAdmin.call("/api/studio/module-heads/proposals","PUT",{revision:heads.revision,head_user_ids:[config.users.admin.id,config.users.manager.id],additional_emails:[]}),200,"Assign both test administrators as proposal heads");
  const boot=await expectStatus(await sales.call(`${api}/bootstrap`),200,"Granted staff can bootstrap");
  eq(boot.me.is_admin,false,"Staff is not approver");eq(boot.locations.length>0,true,"Source location seeded");eq(boot.settings.has_logo,true,"Source brand artwork seeded");
  for(const path of [api,`${api}/bootstrap`,`${api}/locations`,`${api}/settings/logo`]){
    eq((await anon.call(path)).status,401,`Anonymous blocked: ${path}`);
    eq((await staff.call(path)).status,403,`Ungranted staff blocked: ${path}`);
  }
  for(const path of ["/admin/blogs","/admin/media","/admin/locations","/admin/users","/admin/audit","/admin/enquiries"]){eq((await sales.call(path)).status,307,`Proposal-only staff blocked: ${path}`);}
  for(const path of ["/api/studio/entries?kind=blog","/api/studio/media","/api/studio/users","/api/studio/audit","/api/studio/mail"]){eq((await sales.call(path)).status,403,`Proposal-only API blocked: ${path}`);}
  eq((await staff.call("/admin/proposals")).status,307,"Proposal page checks grants");
  eq((await admin.call("/admin/proposals")).status,200,"Admin proposal page allowed");
  eq((await superAdmin.call("/admin/users")).status,200,"Super admin team page allowed");
  eq((await admin.call("/api/studio/users")).status,403,"Only super admin can list team accounts");
  for(const target of [config.users.admin.id,config.users.manager.id])for(const action of ["role","modules","disable","enable","revoke","reset","resend"]){
    eq((await admin.call("/api/studio/users","PATCH",{id:target,action,role:"member",modules:["proposals"]})).status,403,`Admin cannot ${action} administrator`);
  }
  for(const role of ["admin","super_admin"])eq((await admin.call("/api/studio/users","POST",{name:"Escalation",email:`escape-${role}@studio-test.local`,role})).status,403,"Cannot invite elevated role");
  eq((await superAdmin.call("/api/studio/users","PATCH",{id:config.users.admin.id,action:"role",role:"admin"})).status,409,"Protect last super admin");
  eq((await superAdmin.call("/api/studio/users","PATCH",{id:config.users.admin.id,action:"disable"})).status,409,"Protect last super admin from disable");
  // Exact server-side role decisions, including requests with forged client role fields.
  eq((await staff.call(api,"POST",{role:"super_admin"})).status,403,"Forged role cannot grant access");
  eq((await sales.call(`${api}/settings`,"PUT",{})).status,403,"Staff cannot edit company settings");
  eq((await sales.call(`${api}/settings/amenities`,"POST",{label:"Staff shared amenity"})).status,200,"Staff can add shared amenities");
  eq((await sales.call(`${api}/locations`,"POST",{})).status,403,"Staff cannot edit locations");
  eq((await sales.call(`${api}/settings/logo`,"DELETE")).status,403,"Staff cannot delete logo");
  eq((await sales.call(`${api}/locations/${boot.locations[0].id}/map`,"DELETE")).status,403,"Staff cannot delete maps");
  const modules=await superAdmin.call("/api/studio/users","PATCH",{id:config.users.member2.id,action:"modules",modules:["proposals"]});eq(modules.status,200,"Super admin grants proposal module");
  eq((await staff.call(`${api}/bootstrap`)).status,401,"Grant revokes old session");await staff.login("member2");eq((await staff.call(`${api}/bootstrap`)).status,200,"Fresh session uses grant");
  eq((await superAdmin.call("/api/studio/users","PATCH",{id:config.users.member2.id,action:"modules",modules:["unknown"]})).status,422,"Unknown permission refused");
  // Local outbox must not be an elevation path through privileged reset tokens.
  await superAdmin.call("/api/studio/users","PATCH",{id:config.users.admin.id,action:"reset"});
  eq((await admin.call("/api/studio/mail")).status,403,"Local password links are private to super admin");
  const inputs={client_name:`Access verification ${randomUUID().slice(0,8)}`,client_descriptor:"Test client",seat_count:10,price_per_seat:9500,configuration_type:"Managed office",workstation_size:"4 ft × 2 ft",operations:null,amenities:null,terms:boot.settings.terms,requirements:[{requirement:"Workstations",proposed:"10 workstations",seat_equivalent:10}],proposal_date:"2026-10-01",validity_days:30};
  // Test the seeded reference layout explicitly; newly imported locations may
  // have longer amenity notes and legitimately paginate onto extra pages.
  const sourceLocation=boot.locations.find((l:{key:string})=>l.key==="trichy-pla");
  assert.ok(sourceLocation,"Reference location must be seeded.");
  const body={location_id:sourceLocation.id,inputs};
  eq((await sales.call(api,"POST",body,"https://evil.example")).status,403,"Cross-site generation rejected");
  eq((await sales.call(api,"POST",{...body,inputs:{...inputs,seat_count:11}})).status,422,"Seat count must match annexure");
  eq((await sales.call(api,"POST",{...body,inputs:{...inputs,role:"admin"}})).status,422,"Unexpected document fields rejected");
  const p=await expectStatus(await sales.call(api,"POST",body),201,"Generate original five-page proposal");
  eq(p.current_version,1,"First version");eq(p.status,"pending_approval","Awaiting approval");eq(p.versions[0].page_count,5,"Original five-page layout");eq(p.permissions.can_decide,false,"Creator cannot approve");
  const draft=await sales.call(`${api}/${p.id}/versions/1/preview.pdf`);eq(draft.status,200,"Draft preview allowed");eq(draft.headers.get("cache-control"),"private, no-store","PDF private cache policy");
  const draftBytes=Buffer.from(await draft.arrayBuffer());eq(draftBytes.subarray(0,5).toString(),"%PDF-","Real draft PDF");await fs.writeFile(".local/proposal-draft-verification.pdf",draftBytes);
  for(const suffix of ["view.pdf","download.pdf"])eq((await sales.call(`${api}/${p.id}/versions/1/${suffix}`)).status,409,"Clean PDF gated before approval");
  eq((await staff.call(`${api}/${p.id}`)).status,404,"Other staff cannot inspect proposal");
  eq((await staff.call(`${api}/${p.id}/versions/1/preview.pdf`)).status,404,"Other staff cannot preview proposal");
  eq((await staff.call(`${api}/${p.id}/versions`,"POST",{...body,expected_version:1})).status,404,"Other staff cannot regenerate proposal");
  eq((await staff.call(`${api}/${p.id}/archive`,"POST",{version:1})).status,404,"Other staff cannot archive proposal");
  eq((await sales.call(`${api}/${p.id}/approve`,"POST",{version:1})).status,403,"Staff cannot self-approve");
  eq((await admin.call(`${api}/${p.id}/reject`,"POST",{version:1,note:""})).status,422,"Rejection requires a note");
  eq((await admin.call(`${api}/${p.id}/approve`,"POST",{})).status,422,"Decision must specify viewed version");
  const decisions=await Promise.all([admin.call(`${api}/${p.id}/approve`,"POST",{version:1}),superAdmin.call(`${api}/${p.id}/reject`,"POST",{version:1,note:"Concurrent decision"})]);
  eq(decisions.map(r=>r.status).sort(),[200,409],"Only one concurrent decision wins");
  // Generate v2 regardless of which decision won, then approve that exact version.
  const v2=await expectStatus(await sales.call(`${api}/${p.id}/versions`,"POST",{...body,expected_version:1}),201,"Regenerate keeps reference and supersedes approval");
  eq(v2.ref_no,p.ref_no,"Reference unchanged");eq(v2.current_version,2,"Version increments");eq(v2.versions[1].status,"superseded","Old version superseded");
  eq((await admin.call(`${api}/${p.id}/approve`,"POST",{version:1})).status,409,"Stale approver cannot approve replacement version");
  eq((await sales.call(`${api}/${p.id}/versions`,"POST",{...body,expected_version:1})).status,409,"Stale regeneration refused");
  eq((await admin.call(`${api}/${p.id}/approve`,"POST",{version:2})).status,200,"Admin approves current version");
  eq((await admin.call(`${api}/${p.id}/approve`,"POST",{version:2})).status,409,"Duplicate approval refused");
  const final=await sales.call(`${api}/${p.id}/versions/2/download.pdf`);eq(final.status,200,"Creator downloads approved PDF");eq(final.headers.get("content-disposition")?.startsWith("attachment"),true,"Final download disposition");await fs.writeFile(".local/proposal-final-verification.pdf",Buffer.from(await final.arrayBuffer()));
  eq((await staff.call(`${api}/${p.id}/versions/2/download.pdf`)).status,404,"Other staff cannot download approved PDF");
  eq((await sales.call(`${api}/${p.id}/versions/1/download.pdf`)).status,409,"Superseded version cannot be downloaded");
  const viewed=await expectStatus(await sales.call(`${api}/${p.id}`),200,"Read history");eq(viewed.events.some((e:{action:string})=>e.action==="downloaded"),true,"Download is audited");
  eq((await sales.call(`${api}/${p.id}/archive`,"POST",{version:2})).status,200,"Creator archives proposal");
  eq((await sales.call(`${api}/${p.id}/versions`,"POST",{...body,expected_version:2})).status,409,"Archived proposal immutable");
  eq((await sales.call(`${api}/${p.id}/versions/2/download.pdf`)).status,200,"Archived approved PDF retained");
  const listed=await expectStatus(await staff.call(`${api}?include_archived=true`),200,"Staff list");eq(listed.some((row:{id:string})=>row.id===p.id),false,"List filtered by owner");
  const oldSettings=await expectStatus(await admin.call(`${api}/bootstrap`),200,"Settings for conflict check");
  const settingsBody={company:oldSettings.settings.company,terms:oldSettings.settings.terms,amenities:oldSettings.settings.amenities,revision:oldSettings.settings.revision};
  eq((await admin.call(`${api}/settings`,"PUT",settingsBody)).status,200,"Save settings");
  eq((await admin.call(`${api}/settings`,"PUT",settingsBody)).status,409,"Stale settings rejected");
  eq((await superAdmin.call("/api/studio/users","PATCH",{id:config.users.sales.id,action:"modules",modules:[]})).status,200,"Revoke generator access");
  eq((await sales.call(`${api}/${p.id}/versions/2/download.pdf`)).status,401,"Revocation immediately invalidates PDF access");
  await sales.login("sales");eq((await sales.call(`${api}/${p.id}/versions/2/download.pdf`)).status,403,"New session cannot recover revoked access");
  eq((await sales.call("/admin/proposals")).status,307,"Revoked page denied");
  await fs.writeFile(".local/proposals-verification.json",JSON.stringify({passed:true,checks,at:new Date().toISOString(),proposal:p.id},null,2));
  console.log(`PASS: ${checks} proposal and three-level RBAC checks.`);
} finally {
  if(originalHeads?.head_user_ids.length){const current=await expectStatus(await superAdmin.call("/api/studio/module-heads/proposals"),200,"Read final head revision");await expectStatus(await superAdmin.call("/api/studio/module-heads/proposals","PUT",{revision:current.revision,head_user_ids:originalHeads.head_user_ids,additional_emails:originalHeads.additional_emails}),200,"Restore original proposal heads");}
  else if(originalHeads){
    // A legacy isolated fixture may predate reviewer seeding. Production APIs
    // correctly disallow clearing every head, so restore that fixture directly.
    await db.query("DELETE FROM studio_module_heads WHERE module='proposals'");
    await db.query("UPDATE studio_module_settings SET additional_emails=$1,revision=revision+1 WHERE module='proposals'",[originalHeads.additional_emails]);
  }
  for(const row of originalGrants) await db.query('UPDATE "user" SET modules=$2::text[] WHERE id=$1',[row.id,row.modules]);
  await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM studio_limits');await db.end();
}
