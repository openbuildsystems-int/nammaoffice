/** End-to-end reimbursement checks against isolated local accounts and local mail. */
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { promises as fs } from 'node:fs';
import { Pool } from 'pg';
import { PDFDocument } from 'pdf-lib';
import sharp from 'sharp';
import { indiaToday, type ReimbursementDetail as Detail, type ReimbursementSettings as Settings } from '../../lib/studio/reimbursement-model';
type User = { id: string; email: string; password: string };
const config: { databaseURL: string; baseURL: string; dataDir: string; users: Record<string,User> } = JSON.parse(await fs.readFile('.local/verification.json','utf8'));
if (new URL(config.databaseURL).hostname !== '127.0.0.1' || !new URL(config.databaseURL).pathname.startsWith('/nammaoffice_verify_') || new URL(config.baseURL).hostname !== '127.0.0.1' || !Object.values(config.users).every(u => u.email.endsWith('@studio-test.local'))) throw new Error('Local isolated fixtures required.');
const db = new Pool({ connectionString: config.databaseURL }), api = '/api/studio/reimbursements';
let checks = 0;
function eq(actual: unknown, expected: unknown, message: string) { assert.deepEqual(actual, expected, message); checks++; }
async function status(r: Response, expected: number, message: string) { assert.equal(r.status, expected, `${message}: ${r.status === expected ? '' : (await r.text()).slice(0,500)}`); checks++; return r; }
class Client {
  jar = new Map<string,string>();
  async call(url: string, method = 'GET', body?: unknown, origin = config.baseURL) {
    const r = await fetch(config.baseURL + url, { method, redirect: 'manual', headers: { origin, cookie: [...this.jar].map(([k,v]) => `${k}=${v}`).join('; '), ...(body instanceof FormData ? {} : { 'content-type': 'application/json' }) }, body: body === undefined ? undefined : body instanceof FormData ? body : JSON.stringify(body) });
    for (const cookie of r.headers.getSetCookie()) { const pair = cookie.split(';')[0], index = pair.indexOf('='); this.jar.set(pair.slice(0,index),pair.slice(index+1)); }
    return r;
  }
  async json<T>(url: string, expected = 200, label = url, method = 'GET', body?: unknown): Promise<T> { return (await status(await this.call(url,method,body), expected, label)).json(); }
  async login(key: string) { await status(await this.call('/api/auth/sign-in/email','POST',config.users[key]),200,`${key} signs in`); }
}
const admin = new Client(), owner = new Client(), head = new Client(), second = new Client(), finance = new Client(), outsider = new Client(), anon = new Client();
const id = (key: string) => config.users[key].id;
const originalUsers = (await db.query('SELECT id,role,modules,disabled FROM "user"')).rows;
let originalSettings: Settings | undefined;
const doc = await PDFDocument.create(); doc.addPage().drawText('Local verification invoice');
const pdf = Buffer.from(await doc.save());
const png = await sharp({ create: { width: 100, height: 80, channels: 3, background: '#ffffff' } }).png().toBuffer();
const prefix = `Verify-${randomUUID().slice(0,8)}`;
let departmentId = '';
function input(overrides: Record<string,unknown> = {}) { return { request_id: randomUUID(), name: 'Travel reimbursement', description: 'Client site visit', invoice_number: `${prefix}-${randomUUID().slice(0,6)}`, invoice_date: indiaToday(), amount: '1280.10', department_id: departmentId, submit: true, ...overrides }; }
function form(body: unknown, file: Buffer | null = pdf, filename = 'invoice.pdf') { const f = new FormData(); f.set('data',JSON.stringify(body)); if (file) f.set('file', new Blob([new Uint8Array(file)], { type: filename.endsWith('.png') ? 'image/png' : 'application/pdf' }), filename); return f; }
async function read(client: Client, r: Detail) { return client.json<Detail>(`${api}/${r.id}`); }
async function action(client: Client, r: Detail, action: string, extra: Record<string,unknown> = {}, expected = 200) { return client.json<Detail>(`${api}/${r.id}/${action}`, expected, action, 'POST', { request_id: randomUUID(), revision: r.revision, ...extra }); }
async function configure(change: Partial<Settings> = {}) { const current = await admin.json<Settings>(`${api}/settings`); return admin.json<Settings>(`${api}/settings`,200,'Configure departments','PUT', { revision: current.revision, finance_ids: change.finance_ids ?? current.finance_ids, departments: change.departments ?? current.departments }); }
try {
  await db.query('DELETE FROM "rateLimit"'); await db.query('DELETE FROM studio_limits');
  await db.query('UPDATE "user" SET modules=ARRAY[\'reimbursements\'] WHERE id=$1', [id('sales')]);
  await db.query('UPDATE "user" SET role=\'member\',modules=ARRAY[\'reimbursements\'] WHERE id=$1', [id('manager')]);
  await Promise.all([admin.login('admin'),owner.login('sales'),head.login('member'),second.login('member2'),finance.login('spare'),outsider.login('manager')]);
  eq((await admin.json<{localMail:boolean}>('/api/studio/status')).localMail,true,'Never send real email in verification');
  originalSettings = await admin.json<Settings>(`${api}/settings`);
  await status(await owner.call(`${api}/bootstrap`),200,'Explicit module grant allows reimbursement access');
  await status(await anon.call(api),401,'Anonymous access denied');
  await status(await owner.call(`${api}/settings`),403,'Settings are admin only');
  departmentId = randomUUID();
  const departments = [...originalSettings.departments, { id: departmentId, name: prefix, active: true, reviewer_ids: [id('member')], second_ids: [id('member2')] }];
  let settings = await configure({ finance_ids: [id('spare')], departments });
  await status(await admin.call(`${api}/settings`,'PUT',{ revision: settings.revision - 1, finance_ids: settings.finance_ids, departments }),409,'Stale settings rejected');
  await status(await owner.call(`${api}/settings`,'PUT',{ revision: settings.revision, finance_ids: settings.finance_ids, departments }),403,'Member cannot change routing');
  await status(await admin.call(`${api}/settings`,'PUT',{ revision: settings.revision, finance_ids: ['unknown'], departments }),422,'Unknown finance account rejected');
  await status(await admin.call(`${api}/settings`,'PUT',{ revision: settings.revision, finance_ids: settings.finance_ids, departments: departments.map(d => ({...d,second_ids:d.reviewer_ids})) }),422,'One person cannot cover both approval stages');
  await status(await owner.call(api,'POST',form(input(),null)),422,'Invoice required');
  for (const amount of ['0','-10','1.005','1e3','Infinity']) await status(await owner.call(api,'POST',form(input({ amount }))),422,`Invalid amount ${amount}`);
  for (const invoice_date of ['2099-01-01','2026-02-30']) await status(await owner.call(api,'POST',form(input({ invoice_date }))),422,'Invalid date');
  await status(await owner.call(api,'POST',form(input(),Buffer.from('<html>not a PDF</html>'))),422,'Fake PDF rejected');
  const activePdf = await PDFDocument.create(); activePdf.addPage(); activePdf.addJavaScript('attack','app.alert(1)');
  await status(await owner.call(api,'POST',form(input(),Buffer.from(await activePdf.save()))),422,'PDF scripts rejected');
  const attachedPdf = await PDFDocument.create(); attachedPdf.addPage(); await attachedPdf.attach(png, 'embedded.png', { mimeType: 'image/png' });
  await status(await owner.call(api,'POST',form(input(),Buffer.from(await attachedPdf.save()))),422,'Embedded PDF attachments rejected');
  await status(await owner.call(api,'POST',form(input(),Buffer.alloc(10*1024*1024+1))),413,'Oversized file rejected');
  await status(await owner.call(api,'POST',form(input()),'https://evil.example'),403,'Cross-site creation rejected');
  const body = input();
  let r = await owner.json<Detail>(api,201,'Create submitted claim','POST',form(body));
  eq(r.status,'pending_department','First stage'); eq(r.amount_paise,128010,'Exact paise');
  const duplicate = await owner.json<Detail>(api,200,'Retry creation safely','POST',form(body)); eq(duplicate.id,r.id,'Create retry keeps same request');
  await status(await owner.call(api,'POST',form({...body,request_id:randomUUID()})),409,'Duplicate invoice prevented');
  eq((await outsider.json<{items:unknown[]}>(api+'?view=all')).items.length,0,'Unrelated staff list remains private');
  await status(await outsider.call(`${api}/${r.id}`),404,'Unrelated record denied');
  await status(await outsider.call(`${api}/${r.id}/files/${r.invoice_file_id}`),404,'Unrelated invoice denied');
  await status(await anon.call(`${api}/${r.id}/files/${r.invoice_file_id}`),401,'Anonymous invoice denied');
  const file = await status(await head.call(`${api}/${r.id}/files/${r.invoice_file_id}`),200,'Assigned reviewer downloads invoice');
  eq(file.headers.get('cache-control'),'private, no-store','No public invoice caching'); eq(file.headers.get('content-disposition')?.startsWith('attachment;'),true,'Documents download as attachments'); eq(Buffer.from(await file.arrayBuffer()),pdf,'Original evidence preserved');
  const redirect = await status(await anon.call(`/admin/reimbursements?request=${r.id}`),307,'Email link requires login');
  eq(new URL(redirect.headers.get('location')!,config.baseURL).searchParams.get('returnTo'),`/admin/reimbursements?request=${r.id}`,'Exact request retained after login');
  await action(owner,r,'approve',{},403); await action(admin,r,'approve',{},403); await action(finance,r,'approve',{},403);
  const oldFile = r.invoice_file_id, oldRevision = r.revision;
  const edit = {...body,request_id:randomUUID(),revision:r.revision,description:'Updated before approval',submit:false};
  await status(await head.call(`${api}/${r.id}`,'PUT',form(edit,null)),403,'Reviewers cannot edit invoice facts');
  r = await owner.json<Detail>(`${api}/${r.id}`,200,'Owner edits pending claim','PUT',form(edit,png,'replacement.png'));
  eq(r.status,'pending_department','Pending edit remains in review'); eq(r.revision,oldRevision+1,'Edit changes revision'); eq(r.files.length,2,'Original invoice retained in history');
  await status(await owner.call(`${api}/${r.id}`,'PUT',form({...edit,request_id:randomUUID()},null)),409,'Stale edit rejected');
  await action(head,{...r,revision:oldRevision},'approve',{},409);
  const comment = { request_id:randomUUID(),revision:r.revision,note:'Please check <invoice> & amount.' };
  r = await head.json<Detail>(`${api}/${r.id}/comment`,200,'Comment on current claim','POST',comment);
  const events = r.events.length;
  r = await head.json<Detail>(`${api}/${r.id}/comment`,200,'Retry comment','POST',comment); eq(r.events.length,events,'Comment retry is idempotent');
  await status(await head.call(`${api}/${r.id}/comment`,'POST',{...comment,note:'Different'}),409,'Idempotency key cannot change content');
  await action(head,r,'reject',{note:''},422);
  r = await action(head,r,'reject',{note:'Please explain the expense.'}); eq(r.status,'rejected','Department rejection');
  r = await owner.json<Detail>(`${api}/${r.id}`,200,'Correct and resubmit','PUT',form({...edit,request_id:randomUUID(),revision:r.revision,submit:true,description:'Travel for the customer meeting.'},null));
  const approvals = await Promise.all([head.call(`${api}/${r.id}/approve`,'POST',{request_id:randomUUID(),revision:r.revision}),head.call(`${api}/${r.id}/approve`,'POST',{request_id:randomUUID(),revision:r.revision})]);
  eq(approvals.map(a=>a.status).sort(),[200,409],'Concurrent approvals commit exactly one decision'); r = await read(owner,r);
  eq(r.status,'pending_second','Advances to second approval'); eq(r.permissions.edit,false,'Owner editing locked');
  await status(await owner.call(`${api}/${r.id}`,'PUT',form({...edit,request_id:randomUUID(),revision:r.revision},null)),403,'Approved details cannot be changed');
  await action(head,r,'approve',{},403);
  await status(await finance.call(`${api}/${r.id}/pay`,'POST',form({request_id:randomUUID(),revision:r.revision,amount:'1280.10',payment_date:indiaToday(),payment_reference:'TOO-EARLY'},png,'receipt.png')),403,'Finance cannot skip second approval');
  r = await action(second,r,'reject',{note:'Correct the description before final approval.'});
  eq(r.permissions.edit,false,'Response permissions reflect reviewing user');
  r = await read(owner,r); eq(r.permissions.edit,true,'Second rejection reopens correction');
  r = await action(owner,r,'submit'); eq(r.department_approved_by,null,'Resubmission invalidates prior approval');
  r = await action(head,r,'approve'); r = await action(second,r,'approve'); eq(r.status,'ready_for_payment','Both approvals required for finance');
  const payment = {request_id:randomUUID(),revision:r.revision,amount:'1280.10',payment_date:indiaToday(),payment_reference:`BANK-${prefix}`};
  await status(await finance.call(`${api}/${r.id}/pay`,'POST',form(payment,null)),422,'Transfer receipt is mandatory');
  await status(await finance.call(`${api}/${r.id}/pay`,'POST',form({...payment,amount:'1280.11'},png,'receipt.png')),422,'Transferred amount must match approval');
  await status(await owner.call(`${api}/${r.id}/pay`,'POST',form(payment,png,'receipt.png')),403,'Creator cannot mark payment');
  r = await finance.json<Detail>(`${api}/${r.id}/pay`,200,'Finance records payment','POST',form(payment,png,'receipt.png'));
  eq(r.status,'paid','Paid state'); const receipt = r.receipt_file_id;
  r = await finance.json<Detail>(`${api}/${r.id}/pay`,200,'Retry successful payment','POST',form(payment,png,'receipt.png')); eq(r.receipt_file_id,receipt,'No duplicate payment receipt');
  await status(await finance.call(`${api}/${r.id}/pay`,'POST',form({...payment,request_id:randomUUID()},png,'receipt.png')),409,'Second payment blocked');
  await status(await owner.call(`${api}/${r.id}/files/${receipt}`),200,'Requester sees transfer receipt');
  await status(await owner.call(`${api}/${r.id}/files/${oldFile}`),200,'Original invoice remains available');
  await status(await outsider.call(`${api}/${r.id}/files/${receipt}`),404,'Payment receipt stays private');
  await action(owner,r,'withdraw',{},403);
  const history = await read(owner,r); eq(history.events.filter(e=>e.kind==='paid').length,1,'One payment event'); eq(history.events.some(e=>e.kind==='second_approved'),true,'Approval audit retained');
  const notices = (await db.query('SELECT email,required_status,payload FROM studio_reimbursement_notifications WHERE reimbursement_id=$1',[r.id])).rows;
  eq(notices.some(n=>n.email===config.users.member.email && n.required_status==='pending_department'),true,'Department mail queued');
  eq(notices.some(n=>n.email===config.users.member2.email && n.required_status==='pending_second'),true,'Second reviewer mail queued');
  eq(notices.some(n=>n.email===config.users.spare.email && n.required_status==='ready_for_payment'),true,'Finance mail queued');
  eq(notices.some(n=>n.email===config.users.sales.email && n.payload.message.subject.startsWith('Reimbursement paid')),true,'Requester payment mail queued');
  eq(notices.every(n=>!n.payload.message.html.includes('<invoice>')),true,'Comment email HTML escaped');
  // Existing assignments are frozen; explicit admin reassignment is auditable.
  await db.query('DELETE FROM studio_limits');
  let pending = await owner.json<Detail>(api,201,'Create reassignment fixture','POST',form(input()));
  settings = await configure({departments:departments.map(d=>d.id===departmentId?{...d,reviewer_ids:[id('admin')]}:d)});
  eq((await read(head,pending)).permissions.review,true,'Settings do not silently reassign pending claims');
  pending = await action(admin,pending,'reroute',{note:'Department lead changed.'});
  await action(head,pending,'approve',{},404); eq((await read(admin,pending)).permissions.review,true,'Explicit reassignment activates new reviewer');
  await db.query('UPDATE "user" SET disabled=true WHERE id=$1',[id('member2')]);
  await action(admin,pending,'approve',{},403); // Cannot leave a missing second reviewer.
  await db.query('UPDATE "user" SET disabled=false WHERE id=$1',[id('member2')]);
  pending = await action(owner,pending,'withdraw'); eq(pending.status,'withdrawn','Owner can withdraw before approval');
  await action(owner,pending,'submit',{},403);
  // A reviewer creating a claim cannot be the only configured first reviewer.
  await configure({departments});
  await status(await head.call(api,'POST',form(input())),409,'No self-review escape for a department head');
  let draft = await owner.json<Detail>(api,201,'Save private draft','POST',form(input({submit:false})));
  eq(draft.status,'draft','Draft state'); await status(await head.call(`${api}/${draft.id}`),404,'Draft private to owner and admins');
  draft = await action(owner,draft,'submit'); eq(draft.status,'pending_department','Draft submission');
  await db.query('UPDATE "user" SET disabled=true WHERE id=$1',[id('member')]);
  await action(head,draft,'approve',{},401); await db.query('UPDATE "user" SET disabled=false WHERE id=$1',[id('member')]);
  // Wait only for the local outbox, not a real email provider.
  for (let i=0;i<120;i++) { const {rows:[n]}=await db.query("SELECT count(*)::int AS n FROM studio_reimbursement_notifications WHERE reimbursement_id=$1 AND status='sent'",[r.id]); if(n.n)break; await new Promise(resolve=>setTimeout(resolve,250)); }
  eq((await db.query("SELECT count(*)::int AS n FROM studio_reimbursement_notifications WHERE reimbursement_id=$1 AND status='sent'",[r.id])).rows[0].n > 0,true,'Worker delivers to local outbox');

  // Exercise the chart's five routes, including shorter routes with no L1.
  await db.query('DELETE FROM studio_limits');
  const chart = [
    ['Infra', [1,2,3], ['Akilan','Pavish','Harishankher Selvaraj (VP)']],
    ['Operations - Kongu', [1,2,3], ['Keerthi','Ops head','Harishankher Selvaraj (VP)']],
    ['Operations - Delta', [1,2,3], ['Pradeep','Ops head','Harishankher Selvaraj (VP)']],
    ['Sales', [2,3], ['Department review','Pramod','Harishankher Selvaraj (VP)']],
    ['Common Reimbursement', [3], ['Department review','Second approval','Harishankher Selvaraj (VP)']],
  ] as const;
  const chartIds = new Set(chart.map(([name]) => originalSettings!.departments.find(d => d.name === name)!.id));
  for (const [name, levels, names] of chart) {
    const seed = originalSettings.departments.find(d => d.name === name)!;
    eq(seed.approval_levels,levels,`${name}: levels from chart`); eq(seed.level_labels,names,`${name}: head names from chart`);
    eq(seed.active,false,`${name}: no guessed staff grants`);
  }
  const chartDepartments = originalSettings.departments.map(d => chartIds.has(d.id) ? {...d,active:true,reviewer_ids:[id('member')],second_ids:[id('member2')],third_ids:[id('admin')]} : d);
  const chartConfig = [...chartDepartments, departments.find(d=>d.id===departmentId)!];
  settings = await configure({finance_ids:[id('spare')],departments:chartConfig});
  const invalidDepartment = chartDepartments.find(d=>d.name==='Infra')!;
  for (const invalid of [
    {...invalidDepartment,approval_levels:[3,1]},
    {...invalidDepartment,approval_levels:[1,1,3]},
    {...invalidDepartment,third_ids:['missing-user']},
    {...invalidDepartment,reviewer_ids:[id('member'),id('member2')],second_ids:[id('member'),id('member2')],third_ids:[id('member'),id('member2')],approval_levels:[1,2,3]},
  ]) await status(await admin.call(`${api}/settings`,'PUT',{revision:settings.revision,finance_ids:[id('spare')],departments:chartConfig.map(d=>d.id===invalid.id?invalid:d)}),422,'Invalid or non-independent L3 setup blocked');
  for (const [name, levels] of chart) {
    const d = chartDepartments.find(d=>d.name===name)!;
    const firstStatus = levels[0] === 1 ? 'pending_department' : levels[0] === 2 ? 'pending_second' : 'pending_third';
    const claimInput = input({department_id:d.id});
    let claim = await owner.json<Detail>(api,201,`${name}: submit`,'POST',form(claimInput));
    eq(claim.status,firstStatus,`${name}: first required stage`);
    eq(claim.permissions.edit,true,`${name}: requester may edit until first approval`);
    if (!(levels as readonly number[]).includes(1)) await status(await head.call(`${api}/${claim.id}`),404,`${name}: skipped L1 has no document access`);
    if (!(levels as readonly number[]).includes(2)) await status(await second.call(`${api}/${claim.id}`),404,`${name}: skipped L2 has no document access`);
    if (name==='Infra') {
      // A later settings change cannot reduce the submitted approval obligations.
      settings = await configure({departments:chartConfig.map(item=>item.id===d.id?{...item,approval_levels:[3],level_labels:['Changed L1','Changed L2','Changed VP']}:item)});
    }
    claim = await owner.json<Detail>(`${api}/${claim.id}`,200,`${name}: edit pending first level`,'PUT',form({...claimInput,request_id:randomUUID(),revision:claim.revision,submit:false,description:'Updated chart route claim'},null));
    eq(claim.status,firstStatus,`${name}: edit keeps stage`); eq(claim.approval_levels,levels,`${name}: submitted route remains frozen`);
    if (name==='Infra') {
      claim=await action(admin,claim,'reroute',{note:'Confirm current staff assignments without skipping submitted levels.'});
      eq(claim.approval_levels,[1,2,3],'Reassign cannot delete required levels'); eq(claim.level_labels,d.level_labels,'Reassign keeps submitted head names');
      settings=await configure({departments:chartConfig.map(item=>item.id===d.id?{...item,active:false}:item)});
      claim=await owner.json<Detail>(`${api}/${claim.id}`,200,'Deactivating a department does not stop pending invoice corrections','PUT',form({...claimInput,request_id:randomUUID(),revision:claim.revision,submit:false},null));
      claim=await action(admin,claim,'reroute',{note:'Replace pending staff even after department deactivation.'});
      eq(claim.approval_levels,[1,2,3],'Deactivated department retains its submitted workflow');
      await status(await owner.call(api,'POST',form(input({department_id:d.id}))),422,'Inactive department rejects new claims');
      settings=await configure({departments:chartConfig});
    }
    for (const level of levels) {
      const reviewer = level===1?head:level===2?second:admin;
      if(level!==3) await action(admin,claim,'approve',{},403);
      const vpQueue=await admin.json<{items:{id:string}[]}>(api+'?view=review');
      eq(vpQueue.items.some(item=>item.id===claim.id),level===3,`${name}: VP queue only at L3`);
      await status(await finance.call(`${api}/${claim.id}/pay`,'POST',form({request_id:randomUUID(),revision:claim.revision,amount:'1280.10',payment_date:indiaToday(),payment_reference:'EARLY'},png,'receipt.png')),403,`${name}: finance cannot skip L${level}`);
      if (level===3 && name==='Infra') {
        claim=await action(admin,claim,'reject',{note:'VP requests a corrected expense description.'});
        claim=await action(owner,claim,'submit');
        eq(claim.status,'pending_department','VP rejection restarts all levels');
        eq([claim.department_approved_by,claim.second_approved_by,claim.third_approved_by],[null,null,null],'Resubmission clears every approval');
        claim=await action(head,claim,'approve'); claim=await action(second,claim,'approve');
        await db.query('UPDATE "user" SET disabled=true WHERE id=$1',[id('admin')]);
        await action(admin,claim,'approve',{},401);
        await db.query('UPDATE "user" SET disabled=false WHERE id=$1',[id('admin')]);
      }
      if(level===3) {
        const results=await Promise.all([reviewer.call(`${api}/${claim.id}/approve`,'POST',{request_id:randomUUID(),revision:claim.revision}),reviewer.call(`${api}/${claim.id}/approve`,'POST',{request_id:randomUUID(),revision:claim.revision})]);
        eq(results.map(result=>result.status).sort(),[200,409],`${name}: concurrent L3 decisions serialize`);
        claim=await read(owner,claim);
      } else claim=await action(reviewer,claim,'approve');
      eq((await read(owner,claim)).permissions.edit,false,`${name}: editing locks after first required approval`);
    }
    eq(claim.status,'ready_for_payment',`${name}: finance after all configured levels`);
    const routeNotices=(await db.query('SELECT email,required_status FROM studio_reimbursement_notifications WHERE reimbursement_id=$1',[claim.id])).rows;
    eq(routeNotices.some(n=>n.email===config.users.admin.email&&n.required_status==='pending_third'),true,`${name}: VP notified`);
    eq(routeNotices.some(n=>n.email===config.users.spare.email&&n.required_status==='ready_for_payment'),true,`${name}: finance notified`);
    const pay={request_id:randomUUID(),revision:claim.revision,amount:'1280.10',payment_date:indiaToday(),payment_reference:`CHART-${name}`};
    claim=await finance.json<Detail>(`${api}/${claim.id}/pay`,200,`${name}: final approval date supports receipt recording`,'POST',form(pay,png,'receipt.png'));
    eq(claim.status,'paid',`${name}: paid`); eq(claim.events.filter(e=>e.kind==='third_approved').length,1,`${name}: exactly one L3 decision`);
    await status(await owner.call(`${api}/${claim.id}/files/${claim.receipt_file_id}`),200,`${name}: requester downloads receipt`);
  }
  // Self-review at the VP-only route is blocked, without an automatic stage skip.
  const common=chartDepartments.find(d=>d.name==='Common Reimbursement')!;
  await status(await admin.call(api,'POST',form(input({department_id:common.id}))),409,'VP cannot approve own Common claim without an alternate');
  console.log(`PASS ${checks} reimbursement workflow, permissions, document, payment and notification checks.`);
} finally {
  for (const user of originalUsers) await db.query('UPDATE "user" SET role=$2,modules=$3,disabled=$4 WHERE id=$1',[user.id,user.role,user.modules,user.disabled]);
  // Fixture data remains isolated for browser inspection; restore shared assignments.
  if (originalSettings) {
    await db.query('UPDATE studio_reimbursement_settings SET finance_ids=$1,revision=revision+1 WHERE singleton',[originalSettings.finance_ids]);
    await db.query('UPDATE studio_reimbursement_departments SET active=false WHERE id=$1',[departmentId]);
    for (const d of originalSettings.departments) await db.query('UPDATE studio_reimbursement_departments SET active=$2,reviewer_ids=$3,second_ids=$4,third_ids=$5,approval_levels=$6,level_labels=$7 WHERE id=$1',[d.id,d.active,d.reviewer_ids,d.second_ids,d.third_ids??[],d.approval_levels??[1,2],d.level_labels]);
  }
  await db.end();
}
