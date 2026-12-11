import { contentModules } from "../../lib/studio/permissions";
import { promises as fs } from "node:fs";
import assert from "node:assert/strict";
import { Pool } from "pg";
const config=JSON.parse(await fs.readFile(".local/verification.json","utf8"));
const url=new URL(config.databaseURL);if(!["127.0.0.1","localhost"].includes(url.hostname)||!url.pathname.startsWith("/nammaoffice_verify_"))throw new Error("Isolated local database required.");
const db=new Pool({connectionString:config.databaseURL});let checks=0;
function eq(actual:unknown,expected:unknown,label:string){assert.equal(actual,expected,label);checks++;}
class Client{cookie="";async call(path:string,method="GET",data?:unknown){const r=await fetch(config.baseURL+path,{method,redirect:"manual",headers:{origin:config.baseURL,cookie:this.cookie,"content-type":"application/json"},body:data===undefined?undefined:JSON.stringify(data)});const cookies=r.headers.getSetCookie();if(cookies.length)this.cookie=cookies.map(v=>v.split(";")[0]).join("; ");return r;}async login(role:string){eq((await this.call("/api/auth/sign-in/email","POST",config.users[role])).status,200,`${role} login`);}}
const pages:Record<string,string[]>={admin:["","blogs","news","case-studies","media","security","locations","logos","testimonials","promotions","users","audit","enquiries"],member:["","blogs","news","case-studies","media","security","locations","logos","testimonials","promotions"]};
const admin=new Client();
const originalMember=(await db.query('SELECT modules FROM "user" WHERE id=$1',[config.users.member.id])).rows[0];
try{
 await db.query('DELETE FROM "rateLimit"');await admin.login("admin");
 for(const role of ["admin","member"]){const client=role==="admin"?admin:new Client();if(role!=="admin")await client.login(role);
  for(const path of pages.admin){const r=await client.call(`/admin${path?"/"+path:""}`);eq(r.status,path&&pages[role].includes(path)?200:307,`${role} page ${path||"workspace landing"}`);if(r.status===307)eq(r.headers.get("location"),path?"/admin":role==="admin"?"/admin/proposals":"/admin/locations",`${role} page redirects safely`);}
  for(const path of ["users","audit","mail"]){eq((await client.call(`/api/studio/${path}`)).status,role==="admin"?200:403,`${role} ${path} API`);}
  for(const kind of ["location","logo","promotion","testimonial","blog","news","case-study"]){eq((await client.call(`/api/studio/entries?kind=${kind}`)).status,200,`${role} ${kind} API`);}
  if(role!=="admin"){
   for(const action of ["role","disable","enable","revoke","reset"]){eq((await client.call("/api/studio/users","PATCH",{id:config.users.member2.id,action,role:"admin"})).status,403,`${role} cannot ${action} users`);}
   eq((await client.call("/api/studio/users","POST",{name:"Not allowed",email:"member-invite@studio-test.local",role:"member"})).status,403,`${role} cannot invite staff`);
  }
 }
 // A retired role left in the database grants no Studio access.
 const other=new Client();await other.login("other");
 for(const path of pages.admin)eq((await other.call(`/admin${path?"/"+path:""}`)).headers.get("location"),"/admin/login",`Retired role page: ${path||"workspace landing"}`);
 for(const path of ["session","users","media","entries?kind=blog","status"]){eq((await other.call(`/api/studio/${path}`)).status,401,`Retired role API: ${path}`);}
 for(const role of ["editor","author"]){eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"role",role})).status,422,`Retired role ${role} cannot be assigned`);}
 const member=new Client();await member.login("member");
 eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"role",role:"admin"})).status,200,"Promote member to administrator");
 for(const path of ["session","users","media","entries?kind=blog","status"]){eq((await member.call(`/api/studio/${path}`)).status,401,`Promotion revokes old session: ${path}`);}
 await member.login("member");eq((await member.call("/api/studio/users")).status,403,"Admin promotion does not grant team administration");
 eq((await member.call("/api/studio/entries?kind=logo")).status,403,"Admin promotion still needs an explicit module grant");
 eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"role",role:"member"})).status,200,"Demote administrator to member");
 for(const path of ["session","users","media","entries?kind=blog","status"]){eq((await member.call(`/api/studio/${path}`)).status,401,`Demotion revokes old session: ${path}`);}
 await member.login("member");eq((await member.call("/api/studio/users")).status,403,"New login uses member rights");eq((await member.call("/api/studio/entries?kind=logo")).status,403,"Demotion does not silently grant modules");
 eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"modules",modules:[...contentModules]})).status,200,"Explicitly restore content access");await member.login("member");
 eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"disable"})).status,200,"Disable account");
 for(const path of pages.admin)eq((await member.call(`/admin${path?"/"+path:""}`)).headers.get("location"),"/admin/login",`Disabled page: ${path}`);
 eq((await member.call("/api/auth/sign-in/email","POST",config.users.member)).status,403,"Disabled login rejected");
 eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"enable"})).status,200,"Re-enable account");
 eq((await member.call("/api/studio/session")).status,401,"Re-enabling cannot revive old sessions");
 await member.login("member");eq((await admin.call("/api/studio/users","PATCH",{id:config.users.member.id,action:"revoke"})).status,200,"Revoke all sessions");eq((await member.call("/api/studio/session")).status,401,"Revocation takes effect");
 eq((await admin.call("/api/studio/users","PATCH",{id:config.users.admin.id,action:"role",role:"member"})).status,409,"Last administrator cannot be demoted");
 console.log(`PASS: ${checks} cross-page and API access checks.`);
 await fs.writeFile(".local/access-verification.json",JSON.stringify({passed:true,checks,at:new Date().toISOString()},null,2));
}finally{await db.query('UPDATE "user" SET role=\'member\',modules=$2::text[],disabled=false WHERE id=$1',[config.users.member.id,originalMember.modules]);await db.query('DELETE FROM "session" WHERE "userId"=$1',[config.users.member.id]);await db.query('DELETE FROM "rateLimit"');await db.end();}
