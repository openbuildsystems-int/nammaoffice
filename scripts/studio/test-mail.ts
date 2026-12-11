import "./env";
import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import path from "node:path";
import { randomBytes, randomUUID } from "node:crypto";
import { Pool } from "pg";
// Staff email scenarios against the production-mode verification server (local mail mode).
const config=JSON.parse(await fs.readFile(".local/verification.json","utf8"));const base=config.baseURL;
const verificationURL=new URL(config.databaseURL);if(!["127.0.0.1","localhost"].includes(verificationURL.hostname)||!verificationURL.pathname.startsWith("/nammaoffice_verify_"))throw new Error("Tests require an isolated local verification database.");
const db=new Pool({connectionString:config.databaseURL});let checks=0;
function check(value:unknown,message:string){assert(value,message);checks++;}
function eq(actual:unknown,expected:unknown,message:string){assert.equal(actual,expected,message);checks++;}
class Client{jar=new Map<string,string>();async call(p:string,method="GET",body?:unknown){const r=await fetch(base+p,{method,headers:{cookie:[...this.jar].map(([k,v])=>`${k}=${v}`).join("; "),origin:base,"content-type":"application/json"},body:body===undefined?undefined:JSON.stringify(body),redirect:"manual"});for(const cookie of r.headers.getSetCookie()){const part=cookie.split(";")[0],i=part.indexOf("=");if(/max-age=0/i.test(cookie))this.jar.delete(part.slice(0,i));else this.jar.set(part.slice(0,i),part.slice(i+1));}const text=await r.text();let data;try{data=JSON.parse(text);}catch{data=text;}return{status:r.status,data,headers:r.headers};}
  async signIn(email:string,password:string){return this.call("/api/auth/sign-in/email","POST",{email,password});}}
type Mail={kind:string;to:string;subject:string;url?:string;text:string};
const outboxDir=path.join(config.dataDir,"mail");
const names=async()=>new Set(await fs.readdir(outboxDir).catch(()=>[] as string[]));
// Runs `work` and returns the messages it wrote to the local outbox.
async function sent(work:()=>Promise<unknown>){const before=await names();await work();const after=[...await names()].filter(n=>!before.has(n)).sort();return Promise.all(after.map(async n=>JSON.parse(await fs.readFile(path.join(outboxDir,n),"utf8")) as Mail));}
const tokenOf=(url:string)=>new URL(url).pathname.split("/").pop()!;
const links=async(userId:string)=>(await db.query<{expiresAt:Date}>(`SELECT "expiresAt" FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%'`,[userId])).rows;
const hoursLeft=(d:Date)=>(d.getTime()-Date.now())/3600000;
const statusOf=async(admin:Client,email:string)=>(await admin.call("/api/studio/users")).data.find((u:{email:string})=>u.email===email)?.status;
const resetLimits=()=>db.query(`DELETE FROM studio_limits WHERE key LIKE 'users:%' OR key LIKE 'mail:%' OR key LIKE 'mail-test:%' OR key LIKE 'reset-mail:%'`).then(()=>db.query('DELETE FROM "rateLimit"'));
const forgot=(email:string)=>new Client().call("/api/auth/request-password-reset","POST",{email,redirectTo:"/admin/reset-password"});
try{
  await resetLimits();
  const admin=new Client(),member=new Client();eq((await admin.signIn(config.users.admin.email,config.users.admin.password)).status,200,"Admin signs in");eq((await member.signIn(config.users.member.email,config.users.member.password)).status,200,"Member signs in");
  const status=await admin.call("/api/studio/status");check(status.data.localMail===true&&status.data.mailProblem===null,"Status reports local mail with no configuration problem");
  // Members cannot send staff email of any kind.
  eq((await member.call("/api/studio/users","POST",{name:"Not allowed",email:"not-allowed@studio-test.local",role:"member"})).status,403,"Member cannot invite");
  eq((await member.call("/api/studio/users","PATCH",{id:config.users.member2.id,action:"resend"})).status,403,"Member cannot resend invitations");
  eq((await member.call("/api/studio/users","PATCH",{id:config.users.member2.id,action:"reset"})).status,403,"Member cannot send password links");
  eq((await member.call("/api/studio/mail","POST")).status,403,"Member cannot send a test email");
  // (a) Invitation: 7-day single link, Invited status.
  const emailA=`mail-a-${Date.now()}@studio-test.local`;
  let mails=await sent(async()=>{const r=await admin.call("/api/studio/users","POST",{name:"Asha Mail",email:emailA,role:"member"});eq(r.status,201,"Invitation created");check(r.data.localMail===true&&!r.data.warning,"Invitation delivered to the local outbox");});
  eq(mails.length,1,"One invitation email");eq(mails[0].kind,"invite","Invitation template");eq(mails[0].subject,"You're invited to NammaOffice Studio","Invitation subject");check(mails[0].text.includes("Test admin has invited you")&&mails[0].text.includes("Your role is Staff.")&&mails[0].text.includes("7 days"),"Invitation names the inviter, role and expiry");
  const [userA]=(await db.query<{id:string}>('SELECT id FROM "user" WHERE email=$1',[emailA])).rows;
  let rows=await links(userA.id);eq(rows.length,1,"One outstanding invitation link");check(hoursLeft(rows[0].expiresAt)>167&&hoursLeft(rows[0].expiresAt)<=168,"Invitation link lasts 7 days");
  eq(await statusOf(admin,emailA),"invited","New account shows as Invited");
  const firstInvite=mails[0].url!;
  eq((await admin.call("/api/studio/users","PATCH",{id:userA.id,action:"reset"})).status,409,"Invited account needs Resend invite, not a password link");
  // (b) Resend invitation replaces the previous link.
  mails=await sent(async()=>eq((await admin.call("/api/studio/users","PATCH",{id:userA.id,action:"resend"})).status,200,"Resend invitation"));
  eq(mails[0]?.subject,"Your new NammaOffice Studio invitation","Resent invitation subject");check(mails[0].text.includes("no longer works"),"Resent invitation explains the old link stopped working");
  eq((await links(userA.id)).length,1,"Only the newest invitation link remains");
  eq((await new Client().call("/api/auth/reset-password","POST",{token:tokenOf(firstInvite),newPassword:"Old-invitation-password-2026"})).status,400,"Earlier invitation link no longer works");
  // Inviting the same pending email again sends a fresh invitation instead of failing.
  mails=await sent(async()=>{const r=await admin.call("/api/studio/users","POST",{name:"Asha Mail",email:emailA,role:"member"});eq(r.status,200,"Re-inviting a pending email succeeds");check(r.data.resent===true,"Re-invite reported as resent");});
  eq(mails[0]?.kind,"invite","Re-invite sends an invitation");const invite=mails[0].url!;
  // Accepting: the callback leads to the set-password form; the first password is not a "change".
  const callback=await new Client().call(new URL(invite).pathname+new URL(invite).search);eq(callback.status,302,"Invitation link opens the set-password page");check(String(callback.headers.get("location")).includes("/admin/reset-password?token="),"Callback carries the token to the form");
  mails=await sent(async()=>eq((await new Client().call("/api/auth/reset-password","POST",{token:tokenOf(invite),newPassword:"Asha-first-password-2026"})).status,200,"Invited member sets a password"));
  eq(mails.length,0,"Accepting an invitation sends no password-changed notice");
  eq((await new Client().call("/api/auth/reset-password","POST",{token:tokenOf(invite),newPassword:"Asha-reuse-password-2026"})).status,400,"Used link is rejected");
  eq(await statusOf(admin,emailA),"active","Accepted invitation shows as Active");
  eq((await admin.call("/api/studio/users","POST",{name:"Asha Mail",email:emailA,role:"member"})).status,409,"Inviting an active account is refused");
  eq((await admin.call("/api/studio/users","PATCH",{id:userA.id,action:"resend"})).status,409,"Active account cannot be sent an invitation");
  const asha=new Client();eq((await asha.signIn(emailA,"Asha-first-password-2026")).status,200,"New member signs in");
  // (c) Admin password link: 1 hour, then a password-changed notice and signed-out sessions.
  mails=await sent(async()=>eq((await admin.call("/api/studio/users","PATCH",{id:userA.id,action:"reset"})).status,200,"Admin sends a password link"));
  eq(mails[0]?.kind,"reset-admin","Admin password link template");rows=await links(userA.id);check(rows.length===1&&hoursLeft(rows[0].expiresAt)>0.9&&hoursLeft(rows[0].expiresAt)<=1,"Admin password link lasts 1 hour");
  mails=await sent(async()=>eq((await new Client().call("/api/auth/reset-password","POST",{token:tokenOf(mails[0].url!),newPassword:"Asha-second-password-2026"})).status,200,"Password set from admin link"));
  eq(mails[0]?.kind,"password-changed","Password reset sends a password-changed notice");check(mails[0].text.includes("If this wasn't you, contact your administrator"),"Notice tells staff what to do");
  eq((await asha.call("/api/studio/entries?kind=blog")).status,401,"Reset signs out existing sessions");
  // (d) Self-service forgot password: generic reply, 1 hour, newest link wins.
  await resetLimits();
  const generic=await forgot(emailA);eq(generic.status,200,"Forgot password accepted");
  const unknownMails=await sent(async()=>{const r=await forgot(`nobody-${randomUUID()}@studio-test.local`);eq(r.status,200,"Unknown email gets the same status");eq(JSON.stringify(r.data),JSON.stringify(generic.data),"Unknown email gets the same message");});
  eq(unknownMails.length,0,"Unknown email sends nothing");
  rows=await links(userA.id);check(rows.length===1&&hoursLeft(rows[0].expiresAt)<=1,"Self-service link lasts 1 hour and replaces older links");
  // Over the per-account limit (3 in 15 minutes), extra requests send nothing and keep the delivered link.
  await db.query('DELETE FROM "rateLimit"');
  eq((await sent(async()=>{await forgot(emailA);await forgot(emailA);})).length,2,"Second and third requests are delivered");
  const linkId=async()=>(await db.query<{identifier:string}>(`SELECT identifier FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%'`,[userA.id])).rows.map(r=>r.identifier).join();
  const delivered=await linkId();
  const overLimit=await sent(async()=>{const r=await forgot(emailA);eq(JSON.stringify(r.data),JSON.stringify(generic.data),"Over-limit request gets the generic reply");});
  eq(overLimit.length,0,"Over-limit request sends nothing");
  eq(await linkId(),delivered,"Over-limit request keeps the last delivered link valid");
  const selfLink=(await db.query<{identifier:string}>(`SELECT identifier FROM verification WHERE value=$1 AND identifier LIKE 'reset-password:%'`,[userA.id])).rows[0].identifier.slice("reset-password:".length);
  // (6) Disabling kills links; disabled accounts get nothing and cannot use old links.
  eq((await admin.call("/api/studio/users","PATCH",{id:userA.id,action:"disable"})).status,200,"Disable the member");
  eq((await links(userA.id)).length,0,"Disabling removes outstanding links");
  eq((await new Client().call("/api/auth/reset-password","POST",{token:selfLink,newPassword:"Disabled-password-2026"})).status,400,"Old link fails after disabling");
  await resetLimits();
  const disabledMails=await sent(async()=>{const r=await forgot(emailA);eq(JSON.stringify(r.data),JSON.stringify(generic.data),"Disabled email gets the generic reply");});
  eq(disabledMails.length,0,"Disabled account is sent nothing");eq((await links(userA.id)).length,0,"Disabled account holds no link");
  eq((await admin.call("/api/studio/users","PATCH",{id:userA.id,action:"reset"})).status,409,"No password link for a disabled account");
  eq((await admin.call("/api/studio/users","POST",{name:"Asha Mail",email:emailA,role:"member"})).status,409,"Re-inviting a disabled account is refused");
  const planted=randomBytes(24).toString("base64url");await db.query('INSERT INTO verification(id,identifier,value,"expiresAt","createdAt","updatedAt") VALUES($1,$2,$3,now()+interval \'1 hour\',now(),now())',[randomUUID(),`reset-password:${planted}`,userA.id]);
  eq((await new Client().call("/api/auth/reset-password","POST",{token:planted,newPassword:"Planted-password-2026"})).status,400,"A leftover link cannot reset a disabled account");eq((await links(userA.id)).length,0,"The leftover link is removed");
  eq(await statusOf(admin,emailA),"disabled","Disabled account shows as Disabled");
  // (e) Signed-in password change sends a notice.
  await resetLimits();
  const emailB=`mail-b-${Date.now()}@studio-test.local`;mails=await sent(()=>admin.call("/api/studio/users","POST",{name:"Bala Mail",email:emailB,role:"admin"}));
  check(mails[0]?.text.includes("Your role is Admin."),"Administrator invitation names the role");
  eq((await new Client().call("/api/auth/reset-password","POST",{token:tokenOf(mails[0].url!),newPassword:"Bala-first-password-2026"})).status,200,"Invited administrator sets a password");
  const bala=new Client();eq((await bala.signIn(emailB,"Bala-first-password-2026")).status,200,"Invited administrator signs in");
  mails=await sent(async()=>eq((await bala.call("/api/auth/change-password","POST",{currentPassword:"Bala-first-password-2026",newPassword:"Bala-changed-password-2026",revokeOtherSessions:true})).status,200,"Signed-in password change"));
  check(mails.length===1&&mails[0].kind==="password-changed"&&mails[0].to===emailB,"Password change sends a notice to the owner");
  // Expired links send the visitor to a clear page instead of a form that cannot work.
  const expired=randomBytes(24).toString("base64url");const [userB]=(await db.query<{id:string}>('SELECT id FROM "user" WHERE email=$1',[emailB])).rows;
  await db.query('INSERT INTO verification(id,identifier,value,"expiresAt","createdAt","updatedAt") VALUES($1,$2,$3,now()-interval \'1 minute\',now(),now())',[randomUUID(),`reset-password:${expired}`,userB.id]);
  const late=await new Client().call(`/api/auth/reset-password/${expired}?callbackURL=${encodeURIComponent(base+"/admin/reset-password")}`);eq(late.status,302,"Expired link redirects");check(String(late.headers.get("location")).includes("error=INVALID_TOKEN"),"Expired link lands on the expired-link page");
  eq((await new Client().call("/api/auth/reset-password","POST",{token:expired,newPassword:"Too-late-password-2026"})).status,400,"Expired link cannot set a password");
  // A failed delivery is reported to the administrator and leaves no working link.
  await resetLimits();await fs.chmod(outboxDir,0o500);
  const emailC=`mail-c-${Date.now()}@studio-test.local`;let failed;
  try{failed=await admin.call("/api/studio/users","POST",{name:"Chitra Mail",email:emailC,role:"member"});}finally{await fs.chmod(outboxDir,0o700);}
  eq(failed.status,201,"Account is still created when the invitation cannot be sent");check(/could not be sent/.test(failed.data.warning)&&/Resend invite/.test(failed.data.warning),"Administrator is told the invitation failed and how to retry");
  const [userC]=(await db.query<{id:string}>('SELECT id FROM "user" WHERE email=$1',[emailC])).rows;eq((await links(userC.id)).length,0,"An undelivered invitation leaves no link");eq(await statusOf(admin,emailC),"invited","Undelivered invitation stays Invited");
  mails=await sent(async()=>eq((await admin.call("/api/studio/users","PATCH",{id:userC.id,action:"resend"})).status,200,"Resend works once mail is fixed"));eq(mails[0]?.kind,"invite","Retried invitation delivered");
  // Admin test email to their own address.
  mails=await sent(async()=>{const r=await admin.call("/api/studio/mail","POST");eq(r.status,200,"Test email sent");eq(r.data.to,config.users.admin.email,"Test email goes to the signed-in administrator");});
  check(mails.length===1&&mails[0].kind==="test"&&mails[0].to===config.users.admin.email,"Test email written");
  const audit=(await admin.call("/api/studio/audit")).data as {action:string}[];check(["user.invite","user.invite-resend","user.resend","user.reset"].every(a=>audit.some(r=>r.action===a)),"Invitations and password links are in the activity log");
  // Later suites expect a single active administrator.
  eq((await admin.call("/api/studio/users","PATCH",{id:userB.id,action:"disable"})).status,200,"Extra administrator disabled after the email checks");
  await fs.writeFile(".local/mail-verification.json",JSON.stringify({checks,passed:true,at:new Date().toISOString()},null,2));console.log(`PASS: ${checks} staff email checks.`);
}finally{await db.end();}
