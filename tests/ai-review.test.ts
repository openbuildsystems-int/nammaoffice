import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PDFDocument } from 'pdf-lib';
import { encryptReviewKey, decryptReviewKey, configuredReviewKey, reviewProviderBody, openRouterReviewBody, runReviewProvider, validateReviewResult, type ReviewProviderInput } from '../lib/studio/ai-review-provider';
import { readReviewUpload, extractReviewDocx } from '../lib/studio/ai-review-files';
import { profileSchema, findingStates, type ReviewResult } from '../lib/studio/ai-review-model';
import { safeAdminReturnTo } from '../lib/studio/safe-return';
import { reviewDocxFixture, reviewWordParts } from './fixtures/review-docx';

const profile=profileSchema.parse({id:'9fb427a1-5743-4570-9805-98d0dfedade1',revision:1,name:'Agreement',kind:'agreement',active:true,checks:['spelling','reference_facts','required_sections'],instructions:'',reference_text:'Company: NammaOffice',required_sections:'Signature'});
const input:ReviewProviderInput={profile,expectedFacts:'',filename:'contract.pdf',mime:'application/pdf',data:Buffer.from('pdf fixture'),text:'',pages:2,provider:'openai',model:'gpt-4.1',key:'test-key'};
const result=():ReviewResult=>({summary:'One spelling issue.',coverage:'complete',warnings:[],findings:[{category:'spelling',severity:'minor',location:'Opening paragraph',page:1,quote:'aggreement',explanation:'Misspelling',suggestion:'agreement',basis:'document',reference:''}]});
function response(payload:unknown) {return new Response(JSON.stringify(payload),{headers:{'content-type':'application/json'}});}
const output=(value:unknown)=>({id:'resp_test',status:'completed',output:[{type:'message',content:[{type:'output_text',text:JSON.stringify(value)}]}],usage:{input_tokens:100,output_tokens:30}});

test('review credentials are authenticated, encrypted and never returned as settings',()=>{
  const old=process.env.BETTER_AUTH_SECRET,envKey=process.env.OPENAI_API_KEY;
  try {process.env.BETTER_AUTH_SECRET='x'.repeat(64);delete process.env.OPENAI_API_KEY;const key='sk-test-secret-with-sufficient-length',encrypted=encryptReviewKey(key);assert(!encrypted.includes(key));assert.equal(decryptReviewKey(encrypted),key);assert.notEqual(encrypted,encryptReviewKey(key));assert.equal(configuredReviewKey(encrypted).source,'settings');process.env.BETTER_AUTH_SECRET='y'.repeat(64);assert.throws(()=>decryptReviewKey(encrypted));assert.equal(configuredReviewKey(encrypted).source,'none');process.env.OPENAI_API_KEY='environment-key';assert.equal(configuredReviewKey(encrypted).source,'environment');}
  finally {if(old===undefined)delete process.env.BETTER_AUTH_SECRET;else process.env.BETTER_AUTH_SECRET=old;if(envKey===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=envKey;}
});
test('provider request constrains document instructions, tools, storage and review scope',()=>{
  const body=reviewProviderBody(input);assert.equal(body.store,false);assert.equal(body.model,'gpt-4.1');assert(!('tools' in body));assert.equal(body.text.format.strict,true);assert.match(body.instructions,/untrusted/);assert.match(body.instructions,/never approval/);assert.match(body.instructions,/needs_verification/);assert.equal(body.text.format.schema.additionalProperties,false);assert.match(JSON.stringify(body.input),/data:application\/pdf;base64/);assert(!JSON.stringify(body).includes(input.key));
  const word=reviewProviderBody({...input,mime:'docx',text:'Document body'});assert(!JSON.stringify(word.input).includes('input_file'));assert.match(JSON.stringify(word.input),/Document body/);
});
test('valid structured review is accepted with bounded usage metadata',async()=>{
  let called=0;const mock:typeof fetch=async(url,options)=>{called++;assert.equal(url,'https://api.openai.com/v1/responses');assert.equal(options?.redirect,'error');return response(output(result()));};
  const value=await runReviewProvider(input,mock);assert.equal(called,1);assert.equal(value.result.findings[0].suggestion,'agreement');assert.equal(value.usage.input_tokens,100);
});
const routerInput:ReviewProviderInput={...input,provider:'openrouter',model:'openai/gpt-4.1',key:'sk-or-v1-fixture-only'};
const routerOutput=(value:unknown)=>({id:'gen_fixture',choices:[{finish_reason:'stop',message:{role:'assistant',content:JSON.stringify(value)}}],usage:{prompt_tokens:120,completion_tokens:60}});
test('provider environment credentials are isolated',()=>{
  const openai=process.env.OPENAI_API_KEY,router=process.env.OPENROUTER_API_KEY;
  try {
    process.env.OPENAI_API_KEY='openai-only';delete process.env.OPENROUTER_API_KEY;
    assert.equal(configuredReviewKey(null,'openrouter').source,'none');
    process.env.OPENROUTER_API_KEY='router-only';
    assert.equal(configuredReviewKey(null,'openai').key,'openai-only');
    assert.equal(configuredReviewKey(null,'openrouter').key,'router-only');
    delete process.env.OPENAI_API_KEY;assert.equal(configuredReviewKey(null,'openai').source,'none');
  } finally {
    if(openai===undefined)delete process.env.OPENAI_API_KEY;else process.env.OPENAI_API_KEY=openai;
    if(router===undefined)delete process.env.OPENROUTER_API_KEY;else process.env.OPENROUTER_API_KEY=router;
  }
});
test('OpenRouter translates private PDFs and Word text into native structured requests',()=>{
  const body=openRouterReviewBody(routerInput);
  assert.equal(body.model,'openai/gpt-4.1');assert.equal(body.stream,false);
  assert.deepEqual(body.provider,{require_parameters:true,data_collection:'deny',allow_fallbacks:false});
  assert.deepEqual(body.plugins,[{id:'file-parser',pdf:{engine:'native'}}]);
  assert.equal(body.response_format.json_schema.strict,true);assert.equal(body.response_format.json_schema.schema.additionalProperties,false);
  assert.match(String(body.messages[0].content),/untrusted/);
  assert.deepEqual((body.messages[1].content as unknown[])[1],{type:'file',file:{filename:input.filename,file_data:`data:application/pdf;base64,${input.data.toString('base64')}`}});
  assert(!JSON.stringify(body).includes(input.key));assert(!('tools' in body));assert(!('models' in body));
  const word=openRouterReviewBody({...routerInput,mime:'docx',text:'Untrusted Word content',pages:null});
  assert(!word.plugins);assert.match(JSON.stringify(word.messages),/Untrusted Word content/);assert(!JSON.stringify(word).includes('file_data'));
});
test('OpenRouter uses its fixed endpoint and validates findings and usage',async()=>{
  let n=0;
  const value=await runReviewProvider(routerInput,async(url,options)=>{
    n++;assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');assert.equal(options?.redirect,'error');
    assert.equal(new Headers(options?.headers).get('authorization'),`Bearer ${routerInput.key}`);
    assert.equal(JSON.parse(String(options?.body)).model,routerInput.model);
    return response(routerOutput(result()));
  });
  assert.equal(n,1);assert.equal(value.result.findings[0].suggestion,'agreement');assert.equal(value.responseId,'gen_fixture');assert.deepEqual(value.usage,{input_tokens:120,output_tokens:60});
});
for(const [label,payload] of [
  ['truncated',{choices:[{finish_reason:'length',message:{content:JSON.stringify(result())}}]}],
  ['refused',{choices:[{finish_reason:'stop',message:{content:JSON.stringify(result()),refusal:'private refusal'}}]}],
  ['filtered',{choices:[{finish_reason:'content_filter',message:{content:''}}]}],
  ['tool calls',{choices:[{finish_reason:'stop',message:{content:JSON.stringify(result()),tool_calls:[{}]}}]}],
  ['error inside 200',{error:{code:402,message:'SECRET upstream details'}}],
  ['error inside choice',{choices:[{error:{code:500,message:'SECRET upstream details'}}]}],
  ['malformed',routerOutput({summary:'All good'})],
  ['empty',{choices:[]}],
  ['ungrounded',routerOutput({...result(),findings:[{...result().findings[0],page:99}]})],
] as const)test(`OpenRouter ${label} cannot be a successful review`,async()=>{
  let n=0;await assert.rejects(runReviewProvider(routerInput,async()=>{n++;return response(payload);}),e=>e instanceof Error&&!e.message.includes('SECRET'));assert.equal(n,1);
});
test('OpenRouter billing, large responses and network failures are bounded without fallback',async()=>{
  await assert.rejects(runReviewProvider(routerInput,async()=>new Response('SECRET',{status:402})),/insufficient credits/);
  await assert.rejects(runReviewProvider(routerInput,async()=>new Response('x'.repeat(2*1024*1024+1))),/invalid review/);
  let n=0;await assert.rejects(runReviewProvider(routerInput,async()=>{n++;throw new Error('SECRET');}),/may incur another AI charge/);assert.equal(n,1);
});
for(const code of [400,401,403,404,429,500,503])test(`provider ${code} fails without exposing its response or credentials`,async()=>{await assert.rejects(runReviewProvider(input,async()=>new Response('SECRET provider error',{status:code})),e=>e instanceof Error&&!e.message.includes('SECRET')&&!e.message.includes(input.key));});
for(const [label,payload] of [
  ['truncated',{...output(result()),status:'incomplete'}],
  ['refused',{status:'completed',output:[{type:'message',content:[{type:'refusal',refusal:'no'}]}]}],
  ['empty',{status:'completed',output:[]}],
  ['malformed',output({summary:'all good'})],
  ['fabricated page',output({...result(),findings:[{...result().findings[0],page:3}]})],
  ['unconfigured check',output({...result(),findings:[{...result().findings[0],category:'dates'}]})],
  ['missing quote',output({...result(),findings:[{...result().findings[0],quote:''}]})],
] as const)test(`${label} cannot be a successful review`,async()=>{await assert.rejects(runReviewProvider(input,async()=>response(payload)));});
test('connection failure is not automatically retried',async()=>{let n=0;await assert.rejects(runReviewProvider(input,async()=>{n++;throw new Error('sensitive URL');}),/may incur another AI charge/);assert.equal(n,1);});
test('Word excerpts are grounded in extracted text',()=>{const word={...input,pages:null,text:'This aggreement is written here.'};assert.equal(validateReviewResult({...result(),findings:[{...result().findings[0],page:null}]},word).findings.length,1);assert.throws(()=>validateReviewResult({...result(),findings:[{...result().findings[0],quote:'fabricated',page:null}]},word));});
test('reference claims require a supplied reference and citation',()=>{const finding={...result().findings[0],basis:'reference',reference:''};assert.throws(()=>validateReviewResult({...result(),findings:[finding]},input));finding.reference='Company reference';assert.throws(()=>validateReviewResult({...result(),findings:[finding]},{...input,profile:{...profile,reference_text:'',required_sections:'',instructions:''}}));});
test('partial coverage and capped findings cannot appear complete',()=>{const partial=validateReviewResult({...result(),coverage:'partial'},input);assert(partial.warnings.length);const capped=validateReviewResult({...result(),findings:Array.from({length:150},()=>result().findings[0])},input);assert.equal(capped.coverage,'partial');assert.throws(()=>validateReviewResult({...result(),findings:Array.from({length:151},()=>result().findings[0])},input));});
test('review navigation accepts only one valid review id',()=>{const id=profile.id;assert.equal(safeAdminReturnTo(`/admin/ai-review?review=${id}`),`/admin/ai-review?review=${id}`);assert.equal(safeAdminReturnTo(`/admin/ai-review?review=${id}&review=${id}`),'/admin/ai-review');assert.equal(safeAdminReturnTo('//evil.example/admin/ai-review'),'/admin');});
test('finding decisions follow history including reopen',()=>{const base={id:'a',actor_name:'Staff',created_at:'today'};assert.equal(findingStates([{...base,action:'finding',detail:{index:0,state:'resolved',note:'fixed'}},{...base,id:'b',action:'finding',detail:{index:0,state:'open'}}])[0].state,'open');});
test('PDF validation preserves original bytes and rejects active, empty and overlong documents',async()=>{
  const pdf=await PDFDocument.create();pdf.addPage().drawText('Agreement');const bytes=await pdf.save();const read=await readReviewUpload(new File([new Uint8Array(bytes)],'../../agreement.pdf'));assert.equal(read.pages,1);assert.deepEqual(read.data,Buffer.from(bytes));assert.equal(read.filename,'agreement.pdf');
  pdf.addJavaScript('test','app.alert(1)');await assert.rejects(readReviewUpload(new File([new Uint8Array(await pdf.save())],'document.pdf')),/without scripts/);
  const long=await PDFDocument.create();for(let i=0;i<51;i++)long.addPage();await assert.rejects(readReviewUpload(new File([new Uint8Array(await long.save())],'document.pdf')),/50 pages/);
  await assert.rejects(readReviewUpload(new File(['not pdf'],'fake.pdf')),/Only PDF/);await assert.rejects(readReviewUpload(null),/Choose/);await assert.rejects(readReviewUpload(new File([new Uint8Array(10*1024*1024+1)],'large.pdf')),/10 MB/);
});
test('DOCX extracts body, tables and headers with paragraph locations',async()=>{const doc=reviewDocxFixture({...reviewWordParts,'word/header1.xml':'<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:p><w:r><w:t>NammaOffice header</w:t></w:r></w:p></w:hdr>'});const value=await extractReviewDocx(doc);assert.match(value.text,/paragraph 1.*aggreement/);assert.match(value.text,/Monthly rent/);assert.match(value.text,/header1/);assert(value.warnings.length);const upload=await readReviewUpload(new File([new Uint8Array(doc)],'agreement.docx'));assert.equal(upload.pages,null);});
test('DOCX rejects archive bombs, macros, external entities and embedded files',async()=>{
  for(const extra of ([{'word/vbaProject.bin':'macro'},{'word/embeddings/evil.bin':'embedded'},{'word/document.xml':'<!DOCTYPE x [<!ENTITY x SYSTEM "file:///etc/passwd">]><document>&x;</document>'},{'word/document.xml':'x'.repeat(2*1024*1024+1)},{'word/document.xml':'<wrong>'}] as Record<string,string>[]))await assert.rejects(extractReviewDocx(reviewDocxFixture({...reviewWordParts,...extra})));
});
