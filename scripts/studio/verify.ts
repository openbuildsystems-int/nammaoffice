import "./env";
import { spawn, type ChildProcess } from "node:child_process";
import { promises as fs } from "node:fs";
const db=new URL(process.env.DATABASE_URL!);
if(!["127.0.0.1","localhost"].includes(db.hostname))throw new Error("Verification requires local PostgreSQL.");
function run(args:string[],env:NodeJS.ProcessEnv=process.env){return new Promise<void>((resolve,reject)=>{const child=spawn(process.execPath,args,{stdio:"inherit",env});child.on("error",reject);child.on("exit",code=>code===0?resolve():reject(new Error(`Verification command failed (${code}): ${args.join(" ")}`)));});}
let server:ChildProcess|undefined;
try {
  await fs.rm(".local/verification-result.json",{force:true});
  if(!process.argv.includes("--skip-build"))await run(["--import","tsx","scripts/studio/build-local.ts"]);
  await run(["--import","tsx","scripts/studio/verification-setup.ts"]);
  server=spawn(process.execPath,["--import","tsx","scripts/studio/verification-server.ts"],{stdio:"inherit",env:process.env});
  let ready=false;
  for(let i=0;i<120;i++){
    if(server.exitCode!==null)throw new Error("Verification server stopped unexpectedly.");
    try{const response=await fetch("http://127.0.0.1:3012/api/health",{signal:AbortSignal.timeout(1000)});if(response.ok){ready=true;break;}}catch{}
    await new Promise(resolve=>setTimeout(resolve,500));
  }
  if(!ready)throw new Error("Verification server did not become ready.");
  await run(["--import","tsx","scripts/studio/test-http.ts"]);
  await run(["--import","tsx","scripts/studio/test-mail.ts"]);
  await run(["--import","tsx","scripts/studio/test-google.ts"]);
  await run(["--import","tsx","scripts/studio/test-locations.ts"]);
  await run(["--import","tsx","scripts/studio/test-forms.ts"]);
  await run(["--import","tsx","scripts/studio/test-access.ts"]);
  await run(["--import","tsx","scripts/studio/test-proposals.ts"]);
  await run(["--import","tsx","scripts/studio/test-proposal-workflow.ts"]);
  await run(["--import","tsx","scripts/studio/test-proposal-notifications.ts"]);
  await run(["--import","tsx","scripts/studio/test-granular-access.ts"]);
  await run(["--import","tsx","scripts/studio/test-auth-security.ts"]);
  await run(["--import","tsx","scripts/studio/test-promotion-selection.ts"]);
  await run(["--import","tsx","scripts/studio/test-simple-poster.ts"]);
  await run(["node_modules/@playwright/test/cli.js","test","--reporter=list,json"],{...process.env,STUDIO_VERIFY_WITH_POSTER:"1",STUDIO_VERIFY_NO_POSTERS:"0",PLAYWRIGHT_JSON_OUTPUT_FILE:".local/browser-verification.json"});
  const browser=JSON.parse(await fs.readFile(".local/browser-verification.json","utf8")).stats;
  await fs.writeFile(".local/verification-result.json",JSON.stringify({passed:true,at:new Date().toISOString(),http:JSON.parse(await fs.readFile(".local/http-verification.json","utf8")),mail:JSON.parse(await fs.readFile(".local/mail-verification.json","utf8")),proposals:JSON.parse(await fs.readFile(".local/proposals-verification.json","utf8")),granularAccess:JSON.parse(await fs.readFile(".local/granular-access-verification.json","utf8")),promotionSelection:JSON.parse(await fs.readFile(".local/promotion-selection-verification.json","utf8")),simplePoster:JSON.parse(await fs.readFile(".local/simple-poster-verification.json","utf8")),proposalWorkflow:JSON.parse(await fs.readFile(".local/proposal-workflow/http-result.json","utf8")),proposalNotifications:JSON.parse(await fs.readFile(".local/resend-only/queue-result.json","utf8")),authSecurity:JSON.parse(await fs.readFile(".local/auth-security-verification.json","utf8")),browserScenarios:browser.expected,browser},null,2));
  console.log("Production-mode HTTP and browser verification passed in the separate test database.");
}finally{
  if(server&&server.exitCode===null){server.kill("SIGTERM");await new Promise(resolve=>server!.once("exit",resolve));}
}
