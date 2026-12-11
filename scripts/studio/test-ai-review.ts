/** Local isolated API + durable-worker checks. All AI responses are injected; no external AI requests. */
import './env';
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { PDFDocument } from 'pdf-lib';
import { reviewDocxFixture, reviewWordParts } from '../../tests/fixtures/review-docx';
import type { ReviewBootstrap, ReviewDetail as Detail, ReviewSettings, ReviewProfile } from '../../lib/studio/ai-review-model';
const c=JSON.parse(await fs.readFile('.local/verification.json','utf8'));
if(new URL(c.databaseURL).hostname!=='127.0.0.1'||!new URL(c.databaseURL).pathname.startsWith('/nammaoffice_verify_')||new URL(c.baseURL).hostname!=='127.0.0.1'||!Object.values(c.users).every(u=>(u as {email:string}).email.endsWith('@studio-test.local')))throw new Error('Isolated local fixtures required.');
process.env.DATABASE_URL=c.databaseURL;process.env.CMS_DATA_DIR=c.dataDir;process.env.BETTER_AUTH_URL=c.baseURL;process.env.CMS_MAIL_MODE='local';delete process.env.OPENAI_API_KEY;delete process.env.OPENROUTER_API_KEY;
const {processAIReviews}=await import('../../lib/studio/ai-review-worker');
const {ReviewProviderError,runReviewProvider}=await import('../../lib/studio/ai-review-provider');
const {pool}=await import('../../lib/studio/db');
const db=new Pool({connectionString:c.databaseURL}),api='/api/studio/ai-review';let checks=0;
function eq(a:unknown,b:unknown,label:string){assert.deepEqual(a,b,label);checks++;}
async function status(r:Response,code:number,label:string){assert.equal(r.status,code,`${label}: ${r.status===code?'':(await r.text()).slice(0,600)}`);checks++;return r;}
class Client {
  jar=new Map<string,string>();
  async call(path:string,method='GET',body?:unknown,origin=c.baseURL){const r=await fetch(c.baseURL+path,{method,redirect:'manual',headers:{origin,cookie:[...this.jar].map(([k,v])=>`${k}=${v}`).join('; '),...(body instanceof FormData?{}:{'content-type':'application/json'})},body:body===undefined?undefined:body instanceof FormData?body:JSON.stringify(body)});for(const cookie of r.headers.getSetCookie()){const pair=cookie.split(';')[0],i=pair.indexOf('=');this.jar.set(pair.slice(0,i),pair.slice(i+1));}return r;}
  async json<T>(path:string,code=200,label=path,method='GET',body?:unknown):Promise<T>{return(await status(await this.call(path,method,body),code,label)).json();}
  async login(key:string){await status(await this.call('/api/auth/sign-in/email','POST',c.users[key]),200,`${key} login`);}
}
const owner=new Client(),admin=new Client(),shared=new Client(),outsider=new Client(),anon=new Client();
const prefix=`AI Verify ${randomUUID().slice(0,8)}`,ids:string[]=[],profileId=randomUUID();
const originalUsers=(await db.query('SELECT id,modules,disabled,role FROM "user"')).rows;
const originalSettings=(await db.query('SELECT * FROM studio_review_settings')).rows[0];
const pdf=await PDFDocument.create();pdf.addPage().drawText('This aggreement is with NammaOffice.');const bytes=Buffer.from(await pdf.save());
function input(extra:Record<string,unknown>={}){return {request_id:randomUUID(),title:prefix,profile_id:profileId,expected_facts:'Customer: Example Limited',shared_ids:[c.users.member.id],consent:true,provider:'openai',model:'gpt-4.1',...extra};}
function form(data:unknown,buffer=bytes,name='agreement.pdf'){const f=new FormData();f.set('data',JSON.stringify(data));f.set('file',new Blob([new Uint8Array(buffer)]),name);return f;}
async function read(client:Client,r:Detail){return client.json<Detail>(`${api}/${r.id}`);}
async function action(client:Client,r:Detail,action:string,extra:Record<string,unknown>={},code=200){return client.json<Detail>(`${api}/${r.id}/${action}`,code,action,'POST',{request_id:randomUUID(),revision:r.revision,...(action==='retry'?{consent:true,provider:'openai',model:'gpt-4.1'}:{}),...extra});}
async function create(extra:Record<string,unknown>={}){await db.query("DELETE FROM studio_limits WHERE key LIKE 'ai-review-upload:%'");const r=await owner.json<Detail>(api,201,'Create private AI review','POST',form(input(extra)));ids.push(r.id);return r;}
const good:Parameters<typeof processAIReviews>[0]=async inp=>({result:{summary:'One spelling issue.',coverage:'complete',warnings:[],findings:[{category:'spelling',severity:'minor',quote:'aggreement',explanation:'Correct the spelling.',suggestion:'agreement',page:inp.pages?1:null,location:'Opening paragraph',basis:'document',reference:''}]},responseId:'resp_fixture',usage:{input_tokens:100,output_tokens:50}});
async function settings(change:Record<string,unknown>={}){const current=await admin.json<ReviewSettings>(`${api}/settings`);return admin.json<ReviewSettings>(`${api}/settings`,200,'Save connection','PUT',{...current,...change});}
try {
  await db.query('DELETE FROM "rateLimit"');await db.query('DELETE FROM studio_limits');
  await db.query('UPDATE "user" SET modules=ARRAY[\'ai_review\'] WHERE id=$1',[c.users.sales.id]);
  await Promise.all([owner.login('sales'),admin.login('admin'),shared.login('member'),outsider.login('member2')]);
  await status(await anon.call(api),401,'Anonymous list denied');await status(await owner.call(`${api}/settings`),403,'Settings private to admins');
  const boot=await owner.json<ReviewBootstrap>(`${api}/bootstrap`);eq(boot.admin,false,'Granted staff accesses AI Review without admin settings');eq(boot.ready,false,'Unconfigured service not ready');
  await status(await owner.call(api,'POST',form(input())),503,'No review submitted without enabled AI');
  await status(await admin.call(`${api}/settings`,'PUT',{revision:1,enabled:true,provider:'openai',model:'gpt-4.1',daily_limit:40}),422,'Key required to enable');
  const configured=await settings({enabled:true,key:'sk-fixture-only-never-sent-to-provider-000000',daily_limit:40});eq(configured.ready,true,'Configured service reports ready');eq(configured.key_source,'settings','Encrypted key source');eq('key' in configured,false,'Secret not returned');eq('encrypted_key' in configured,false,'Encrypted secret not returned');
  const raw=(await db.query('SELECT encrypted_key FROM studio_review_settings')).rows[0].encrypted_key;eq(raw.includes('sk-fixture'),false,'Key encrypted at rest');
  await status(await admin.call(`${api}/settings`,'PUT',{...configured,revision:configured.revision-1}),409,'Stale settings blocked');
  const profile:ReviewProfile={id:profileId,revision:0,name:prefix,kind:'agreement',active:true,checks:['spelling','reference_facts'],instructions:'Use Indian English.',reference_text:'Company: NammaOffice',required_sections:''};
  await status(await owner.call(`${api}/profiles/${profileId}`,'PUT',profile),403,'Members cannot edit checklists');
  const p=await admin.json<ReviewProfile>(`${api}/profiles/${profileId}`,200,'Create checklist','PUT',profile);eq(p.revision,1,'Profile versioned');
  await status(await admin.call(`${api}/profiles/${profileId}`,'PUT',profile),409,'Stale profile blocked');
  await status(await owner.call(api,'POST',form(input()),'https://evil.example'),403,'Cross-origin upload blocked');
  await status(await owner.call(api,'POST',form(input({consent:false}))),422,'External processing consent required');
  await status(await owner.call(api,'POST',form(input({shared_ids:['unknown']}))),422,'Unknown colleague rejected');
  await status(await owner.call(api,'POST',form(input(),Buffer.from('not a PDF'))),422,'Fake file rejected');
  const request=input();let r=await owner.json<Detail>(api,201,'Submit review','POST',form(request));ids.push(r.id);
  eq(r.status,'queued','Durably queued');eq(r.manage,true,'Owner can manage');eq(r.profile.revision,1,'Profile snapshot');
  const duplicate=await owner.json<Detail>(api,200,'Retry same upload','POST',form(request));eq(duplicate.id,r.id,'Upload idempotent');
  await status(await owner.call(api,'POST',form({...request,title:'changed'})),409,'Idempotency key binds upload contents');
  eq((await outsider.json<{items:unknown[]}>(api)).items.length,0,'Private list');await status(await outsider.call(`${api}/${r.id}`),404,'Private detail');await status(await outsider.call(`${api}/${r.id}/file`),404,'Private original');await status(await outsider.call(`${api}/${r.id}/report`),404,'Private report');await status(await anon.call(`${api}/${r.id}/file`),401,'Anonymous download');
  const doc=await status(await shared.call(`${api}/${r.id}/file`),200,'Shared colleague downloads');eq(doc.headers.get('cache-control'),'private, no-store','File not cached');eq(doc.headers.get('content-disposition')?.startsWith('attachment;'),true,'File download only');eq(Buffer.from(await doc.arrayBuffer()),bytes,'Original bytes retained');
  const redirect=await status(await anon.call(`/admin/ai-review?review=${r.id}`),307,'Deep link requires login');eq(new URL(redirect.headers.get('location')!,c.baseURL).searchParams.get('returnTo'),`/admin/ai-review?review=${r.id}`,'Deep link survives login');
  eq((await read(shared,r)).manage,false,'Shared colleague cannot manage');await action(shared,r,'cancel',{},403);await action(shared,r,'share',{shared_ids:[]},403);
  await admin.json(`${api}/profiles/${profileId}`,200,'Change future checklist','PUT',{...p,reference_text:'Changed reference',revision:1});eq((await read(owner,r)).profile.reference_text,'Company: NammaOffice','Queued review freezes checklist');
  let calls=0;await Promise.all([processAIReviews(async data=>{calls++;await new Promise(resolve=>setTimeout(resolve,50));return good!(data);}),processAIReviews(async data=>{calls++;return good!(data);})]);eq(calls,1,'Concurrent workers claim once');r=await read(owner,r);eq(r.status,'completed','Worker saves review');eq(r.result?.findings.length,1,'Structured findings stored');eq(r.attempts,1,'One chargeable attempt');
  await action(owner,r,'retry',{},409);await action(owner,r,'cancel',{},409);
  await action(shared,r,'finding',{index:0,state:'dismissed',note:''},422);await action(shared,r,'finding',{index:99,state:'resolved'},422);
  const revision=r.revision,decision={request_id:randomUUID(),revision,index:0,state:'resolved',note:'Fixed in the working document.'};
  r=await shared.json<Detail>(`${api}/${r.id}/finding`,200,'Resolve finding','POST',decision);eq(r.events.at(-1)?.detail.state,'resolved','Decision recorded');
  eq((await shared.json<Detail>(`${api}/${r.id}/finding`,200,'Retry finding decision','POST',decision)).events.length,r.events.length,'Decision idempotent');
  await action(owner,{...r,revision},'finding',{index:0,state:'open'},409);
  r=await action(shared,r,'comment',{note:'Accounts should verify the customer details.'});eq(r.events.at(-1)?.detail.note,'Accounts should verify the customer details.','Comment recorded');
  const report=await status(await shared.call(`${api}/${r.id}/report`),200,'Download review report');const text=await report.text();eq(text.includes('aggreement'),true,'Report contains excerpt');eq(text.includes('Fixed in the working document.'),true,'Report includes decision');eq(text.includes('Accounts should verify'),true,'Report includes discussion');
  r=await action(owner,r,'share',{shared_ids:[]});await status(await shared.call(`${api}/${r.id}`),404,'Revoked sharing applies immediately');await status(await shared.call(`${api}/${r.id}/file`),404,'Revoked private file access');await status(await admin.call(`${api}/${r.id}`),200,'Admin oversight retained');
  let fail=await create();await processAIReviews(async()=>{throw new ReviewProviderError('The AI provider is unavailable.');});fail=await read(owner,fail);eq(fail.status,'failed','Provider failure not successful');eq(fail.result,null,'No invented result');eq(await processAIReviews(good),false,'No automatic paid retry');fail=await action(owner,fail,'retry');eq(fail.status,'queued','Explicit retry');await processAIReviews(good);fail=await read(owner,fail);eq(fail.status,'completed','Manual retry succeeds');eq(fail.attempts,2,'Attempt ledger preserved');
  let cancel=await create();let entered!:()=>void,release!:()=>void;const started=new Promise<void>(r=>{entered=r;}),gate=new Promise<void>(r=>{release=r;});const running=processAIReviews(async data=>{entered();await gate;return good!(data);});await started;cancel=await read(owner,cancel);eq(cancel.status,'processing','Review in progress');cancel=await action(owner,cancel,'cancel');release();await running;cancel=await read(owner,cancel);eq(cancel.status,'cancelled','Late result cannot reverse cancellation');eq(cancel.result,null,'Cancelled result not published');
  let expired=await create();await db.query("UPDATE studio_reviews SET status='processing',started_at=now()-interval '10 minutes',lease_token=$2,attempts=1 WHERE id=$1",[expired.id,randomUUID()]);await processAIReviews(good);expired=await read(owner,expired);eq(expired.status,'failed','Interrupted job fails visibly');eq(expired.failure?.includes('may have incurred'),true,'Possible charge explained');
  const disabled=await create();await db.query('UPDATE "user" SET disabled=true WHERE id=$1',[c.users.sales.id]);calls=0;await processAIReviews(async data=>{calls++;return good!(data);});eq(calls,0,'Disabled uploader not sent to provider');eq((await read(admin,disabled)).status,'cancelled','Disabled user queued work cancelled');await status(await owner.call(api),401,'Disabled account denied');await db.query('UPDATE "user" SET disabled=false WHERE id=$1',[c.users.sales.id]);
  const budget=await create();await settings({daily_limit:1});eq(await processAIReviews(good),false,'Daily budget limits provider calls');eq((await read(owner,budget)).status,'queued','Daily budget preserves queued work');await settings({daily_limit:40,enabled:false});eq(await processAIReviews(good),false,'Disabled engine pauses queue');await settings({enabled:true});await processAIReviews(good);
  const word=await owner.json<Detail>(api,201,'Upload Word document','POST',form(input(),reviewDocxFixture(reviewWordParts),'contract.docx'));ids.push(word.id);eq(word.page_count,null,'Word has paragraph locations');eq(word.upload_warnings.length>0,true,'Word coverage disclosed');await processAIReviews(good);eq((await read(owner,word)).status,'completed','Word review completes');
  const concurrent=await create();const race=await Promise.all([owner.call(`${api}/${concurrent.id}/cancel`,'POST',{request_id:randomUUID(),revision:concurrent.revision}),owner.call(`${api}/${concurrent.id}/cancel`,'POST',{request_id:randomUUID(),revision:concurrent.revision})]);eq(race.map(v=>v.status).sort(),[200,409],'Conflicting decisions serialize');
  const connection=await admin.json<ReviewSettings>(`${api}/settings`);
  await status(await admin.call(`${api}/settings`,'PUT',{...connection,provider:'openrouter',model:'openai/gpt-4.1'}),422,'OpenAI key cannot enable OpenRouter');
  await status(await admin.call(`${api}/settings`,'PUT',{...connection,provider:'openrouter',model:'gpt-4.1',key:'sk-or-v1-fixture-only-never-sent-000000'}),422,'OpenRouter needs a namespaced model');
  await status(await admin.call(`${api}/settings`,'PUT',{...connection,provider:'openrouter',model:'openai/gpt-4.1',key:'sk-fixture-openai-not-router-000000000'}),422,'Wrong provider key rejected');
  let switched=await create();
  const routerKey='sk-or-v1-fixture-only-never-sent-to-provider-000000';
  const router=await settings({provider:'openrouter',model:'openai/gpt-4.1',key:routerKey});
  eq(router.credentials.openai.key_configured,true,'Original OpenAI key retained');eq(router.credentials.openrouter.key_configured,true,'Separate OpenRouter credential saved');
  eq(JSON.stringify(router).includes(routerKey),false,'OpenRouter secret never returned');
  const rawRouter=(await db.query('SELECT encrypted_key,encrypted_openrouter_key FROM studio_review_settings')).rows[0];
  eq(rawRouter.encrypted_key,raw,'Changing provider preserves OpenAI ciphertext');eq(rawRouter.encrypted_openrouter_key.includes(routerKey),false,'OpenRouter key encrypted');
  const routerBoot=await owner.json<ReviewBootstrap>(`${api}/bootstrap`);eq(routerBoot.provider,'openrouter','Staff see processing destination');eq(routerBoot.model,'openai/gpt-4.1','Staff see processing model');
  await status(await owner.call(api,'POST',form(input())),409,'Stale OpenAI upload consent blocked');
  calls=0;await processAIReviews(async data=>{calls++;return good!(data);});eq(calls,0,'Queued OpenAI document never rerouted');
  switched=await read(owner,switched);eq(switched.status,'failed','Provider switch requires explicit retry');eq(switched.attempts,0,'Consent mismatch is not a billable attempt');eq(switched.provider,'openai','Prior consent retained');
  await status(await owner.call(`${api}/${switched.id}/retry`,'POST',{request_id:randomUUID(),revision:switched.revision,provider:'openrouter',model:'openai/gpt-4.1'}),422,'Retry requires new consent');
  await action(owner,switched,'retry',{},409);
  switched=await action(owner,switched,'retry',{provider:'openrouter',model:'openai/gpt-4.1'});
  eq(switched.events.at(-1)?.detail && (switched.events.at(-1)!.detail as Record<string,unknown>).provider,'openrouter','Retry destination recorded');
  await settings({model:'openai/gpt-4.1-mini'});
  await processAIReviews(data=>runReviewProvider(data,async(url,options)=>{
    eq(data.provider,'openrouter','Worker selects submitted provider');eq(data.model,'openai/gpt-4.1','Queued model snapshot survives settings changes');eq(data.key,routerKey,'Worker uses only OpenRouter credential');
    eq(url,'https://openrouter.ai/api/v1/chat/completions','Worker uses OpenRouter endpoint');
    const body=JSON.parse(String(options?.body));eq(body.messages[1].content[1].file.file_data,`data:application/pdf;base64,${bytes.toString('base64')}`,'PDF stays private inline input');
    const generated=await good!(data);return new Response(JSON.stringify({id:'gen_worker_fixture',choices:[{finish_reason:'stop',message:{content:JSON.stringify(generated.result)}}],usage:{prompt_tokens:200,completion_tokens:80}}));
  }));
  switched=await read(owner,switched);eq(switched.status,'completed','OpenRouter adapter completes durable review');eq(switched.model,'openai/gpt-4.1','Completed model attribution preserved');
  const ledger=(await db.query('SELECT provider,model,token_usage FROM studio_review_runs WHERE review_id=$1',[switched.id])).rows[0];
  eq(ledger.provider,'openrouter','Run ledger retains provider');eq(ledger.token_usage.input_tokens,200,'Router usage persisted');
  eq((await (await owner.call(`${api}/${switched.id}/report`)).text()).includes('Provider: OpenRouter'),true,'Report identifies provider');
  const wordRouter=await owner.json<Detail>(api,201,'Upload Word for OpenRouter','POST',form(input({provider:'openrouter',model:'openai/gpt-4.1-mini'}),reviewDocxFixture(reviewWordParts),'contract.docx'));ids.push(wordRouter.id);
  await processAIReviews(data=>runReviewProvider(data,async(_url,options)=>{
    const body=JSON.parse(String(options?.body));eq('plugins' in body,false,'Word has no PDF parser');eq(body.messages[1].content[1].text.includes('aggreement'),true,'Router receives extracted Word paragraphs');
    const generated=await good!(data);return new Response(JSON.stringify({choices:[{finish_reason:'stop',message:{content:JSON.stringify(generated.result)}}]}));
  }));eq((await read(owner,wordRouter)).status,'completed','OpenRouter Word review completes');
  const cleared=await settings({enabled:false,clear_key:true});eq(cleared.credentials.openrouter.key_configured,false,'OpenRouter removal affects its key only');eq(cleared.credentials.openai.key_configured,true,'OpenAI credential preserved after removal');
  const restored=await settings({enabled:true,provider:'openai',model:'gpt-4.1'});eq(restored.ready,true,'Direct OpenAI connection still usable');
  const revoked=await create();
  await db.query('UPDATE "user" SET modules=\'{}\' WHERE id=$1',[c.users.sales.id]);
  eq(await processAIReviews(async()=>{throw new Error('Revoked user must never reach the AI provider');}),false,'Revoked queued review never calls the provider');
  await status(await owner.call(`${api}/${revoked.id}/source`),403,'Revoked uploader cannot download their document');
  eq((await db.query('SELECT count(*)::int AS count FROM studio_review_runs WHERE review_id=$1',[revoked.id])).rows[0].count,0,'Revoked queue creates no billable run');
  await db.query('UPDATE "user" SET modules=ARRAY[\'ai_review\'] WHERE id=$1',[c.users.sales.id]);
  eq((await read(owner,revoked)).status,'cancelled','Revoked queued review is cancelled');
  for(let i=0;i<5;i++)await create();await status(await owner.call(api,'POST',form(input())),429,'Per-user pending limit');
  const settingsAudit=(await db.query("SELECT detail FROM studio_audit WHERE action='ai_review.settings'")).rows;eq(JSON.stringify(settingsAudit).includes('sk-fixture'),false,'Secret absent from audit');
  console.log(`AI Review: ${checks} API, permission, privacy, concurrency and worker checks passed. All provider responses were local fixtures.`);
} finally {
  await db.query('DELETE FROM studio_review_events WHERE review_id=ANY($1::uuid[])',[ids]);await db.query('DELETE FROM studio_review_runs WHERE review_id=ANY($1::uuid[])',[ids]);await db.query('DELETE FROM studio_reviews WHERE id=ANY($1::uuid[])',[ids]);await db.query('DELETE FROM studio_review_profiles WHERE id=$1',[profileId]);
  await db.query('UPDATE studio_review_settings SET enabled=$1,model=$2,daily_limit=$3,encrypted_key=$4,revision=$5,provider=$6,encrypted_openrouter_key=$7',[originalSettings.enabled,originalSettings.model,originalSettings.daily_limit,originalSettings.encrypted_key,originalSettings.revision,originalSettings.provider,originalSettings.encrypted_openrouter_key]);
  for(const u of originalUsers)await db.query('UPDATE "user" SET modules=$2,disabled=$3,role=$4 WHERE id=$1',[u.id,u.modules,u.disabled,u.role]);
  await db.end();await pool.end();
}
