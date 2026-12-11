/** Durable delivery checks in a private local schema; no external mail. */
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import type { Reimbursement } from '../../lib/studio/reimbursement-model';
const config = JSON.parse(await fs.readFile('.local/verification.json','utf8'));
const database = new URL(config.databaseURL);
if (database.hostname !== '127.0.0.1' || !database.pathname.startsWith('/nammaoffice_verify_')) throw new Error('Isolated local database required.');
const schema = `reim_mail_${randomUUID().replaceAll('-','')}`, directory = await fs.mkdtemp(path.join(os.tmpdir(),'namma-reim-mail-'));
const control = new Pool({connectionString:database.href});
let ownPool: Pool | undefined, checks = 0;
function eq(actual: unknown, expected: unknown, label: string) { assert.deepEqual(actual,expected,label); checks++; }
try {
  await control.query(`CREATE SCHEMA "${schema}"`);
  for (const table of ['user','studio_reimbursements','studio_reimbursement_notifications']) await control.query(`CREATE TABLE "${schema}"."${table}" (LIKE public."${table}" INCLUDING ALL)`);
  await control.query(`INSERT INTO "${schema}"."user" SELECT * FROM public."user"`);
  database.searchParams.set('options',`-c search_path=${schema},public`);
  process.env.DATABASE_URL=database.href; process.env.BETTER_AUTH_URL=config.baseURL; process.env.CMS_MAIL_MODE='local';process.env.CMS_DATA_DIR=directory;
  delete process.env.CMS_ALLOWED_EMAILS;delete process.env.CMS_GOOGLE_WORKSPACE_DOMAIN;
  const {pool,transaction}=await import('../../lib/studio/db');ownPool=pool;
  const {enqueueReimbursementNotification:enqueue,processReimbursementNotifications:processMail,retryReimbursementNotifications:retry}=await import('../../lib/studio/reimbursement-notifications');
  const {mailDeliveryPolicy}=await import('../../lib/studio/mail-policy');
  const env: NodeJS.ProcessEnv={NODE_ENV:'test',CMS_MAIL_MODE:'local',CMS_DATA_DIR:directory};
  eq((await pool.query('SELECT current_schema() AS name')).rows[0].name,schema,'Private schema selected');
  const ids=(key:string)=>config.users[key].id;
  const actor={...config.users.sales,name:'Local requester',role:'member' as const};
  const base=(await control.query('SELECT * FROM studio_reimbursements ORDER BY created_at LIMIT 1')).rows[0];
  assert(base,'Run the reimbursement HTTP suite first.');
  async function fixture() {
    const r={...base,id:randomUUID(),ref_no:randomUUID(),revision:1,status:'pending_department',created_by:ids('sales'),reviewer_ids:[ids('member')],second_ids:[ids('member2')],finance_ids:[ids('spare')],department_approved_by:null,department_approved_at:null,second_approved_by:null,second_approved_at:null,receipt_file_id:null,payment_reference:null,payment_date:null,paid_by:null,paid_at:null,invoice_number:randomUUID(),invoice_key:randomUUID()} as Reimbursement;
    await pool.query('INSERT INTO studio_reimbursements SELECT (jsonb_populate_record(NULL::studio_reimbursements,$1::jsonb)).*',[JSON.stringify(r)]);
    const eventId=randomUUID();await transaction(db=>enqueue(db,r,actor,eventId,'submitted',''));
    const notice=(await pool.query('SELECT * FROM studio_reimbursement_notifications WHERE reimbursement_id=$1',[r.id])).rows[0];
    return {r,eventId,notice};
  }
  async function row(id:string) {return (await pool.query('SELECT * FROM studio_reimbursement_notifications WHERE id=$1',[id])).rows[0];}
  const one=await fixture();await transaction(db=>enqueue(db,one.r,actor,one.eventId,'submitted',''));
  eq((await pool.query('SELECT count(*)::int AS n FROM studio_reimbursement_notifications')).rows[0].n,1,'Repeated enqueue deduplicates recipients');
  const results=await Promise.all([processMail({limit:10,env}),processMail({limit:10,env})]);eq(results.reduce((sum,r)=>sum+r.processed,0),1,'Concurrent workers send once');
  eq((await row(one.notice.id)).status,'sent','Delivery recorded');eq((await fs.readdir(path.join(directory,'mail'))).length,1,'One local message');
  const stale=await fixture();await pool.query('UPDATE studio_reimbursements SET revision=revision+1 WHERE id=$1',[stale.r.id]);await processMail({env});eq((await row(stale.notice.id)).status,'cancelled','Edited revision cancels old approval email');
  const disabled=await fixture();await pool.query('UPDATE "user" SET disabled=true WHERE id=$1',[ids('member')]);await processMail({env});eq((await row(disabled.notice.id)).status,'cancelled','Disabled reviewer is not emailed');await pool.query('UPDATE "user" SET disabled=false WHERE id=$1',[ids('member')]);
  const reassigned=await fixture();await pool.query('UPDATE studio_reimbursements SET reviewer_ids=ARRAY[$2] WHERE id=$1',[reassigned.r.id,ids('admin')]);await processMail({env});eq((await row(reassigned.notice.id)).status,'cancelled','Removed reviewer is not emailed');
  const passed=await fixture();await pool.query("UPDATE studio_reimbursements SET status='pending_second',department_approved_by=$2,department_approved_at=now() WHERE id=$1",[passed.r.id,ids('member')]);await processMail({env});eq((await row(passed.notice.id)).status,'cancelled','Completed stage cancels its pending review mail');
  const changed=await fixture();await pool.query('UPDATE "user" SET email=$2 WHERE id=$1',[ids('member'),'changed@studio-test.local']);await processMail({env});eq((await row(changed.notice.id)).status,'cancelled','Changed email cannot receive an old addressed message');await pool.query('UPDATE "user" SET email=$2 WHERE id=$1',[ids('member'),config.users.member.email]);
  const recovered=await fixture();await pool.query("UPDATE studio_reimbursement_notifications SET status='sending',lease_until=now()-interval '1 minute' WHERE id=$1",[recovered.notice.id]);await processMail({env});eq((await row(recovered.notice.id)).status,'sent','Expired worker lease recovered');
  const old=await fixture();const policy=mailDeliveryPolicy(env);await pool.query("UPDATE studio_reimbursement_notifications SET first_attempt_at=now()-interval '2 days',retry_until=now()-interval '1 day',delivery_provider='local',delivery_transport=$2 WHERE id=$1",[old.notice.id,policy.transport]);await processMail({env});eq((await row(old.notice.id)).retry_blocked,true,'Expired provider idempotency window blocks retries');
  await assert.rejects(transaction(db=>retry(db,old.r.id,env)),/too old to retry safely/);checks++;
  const changedTransport=await fixture();await pool.query("UPDATE studio_reimbursement_notifications SET first_attempt_at=now(),retry_until=now()+interval '1 hour',delivery_provider='local',delivery_transport='different' WHERE id=$1",[changedTransport.notice.id]);await processMail({env});eq((await row(changedTransport.notice.id)).retry_blocked,true,'Changing provider configuration cannot resend unsafely');
  const exhausted=await fixture();await pool.query('UPDATE studio_reimbursement_notifications SET attempts=8 WHERE id=$1',[exhausted.notice.id]);await processMail({env});eq((await row(exhausted.notice.id)).status,'failed','Retry budget is bounded');await transaction(db=>retry(db,exhausted.r.id,env));await processMail({env});eq((await row(exhausted.notice.id)).status,'sent','Admin can safely retry an unattempted failed delivery');
  const broken=await fixture(), blockedPath=path.join(directory,'blocked');await fs.writeFile(blockedPath,'local filesystem failure');
  const brokenEnv={...env,CMS_DATA_DIR:blockedPath};await processMail({env:brokenEnv});const failed=await row(broken.notice.id);eq(failed.status,'queued','Transient failure stays queued');eq(failed.attempts,1,'Attempt counted');eq(failed.next_attempt_at.getTime()>Date.now(),true,'Backoff scheduled');
  await fs.unlink(blockedPath);await pool.query('UPDATE studio_reimbursement_notifications SET next_attempt_at=now() WHERE id=$1',[broken.notice.id]);await processMail({env:brokenEnv});eq((await row(broken.notice.id)).status,'sent','Transport recovers without changing idempotency identity');
  const missing=await fixture();await processMail({env:{NODE_ENV:'test',CMS_MAIL_MODE:'resend'}});eq((await row(missing.notice.id)).attempts,0,'Missing provider settings do not burn attempts');
  async function vpFixture() {
    const {r}=await fixture();
    await pool.query("UPDATE studio_reimbursements SET approval_levels='{1,2,3}',third_ids=ARRAY[$2],status='pending_third',department_approved_by=$3,department_approved_at=now(),second_approved_by=$4,second_approved_at=now() WHERE id=$1",[r.id,ids('admin'),ids('member'),ids('member2')]);
    const current=(await pool.query('SELECT * FROM studio_reimbursements WHERE id=$1',[r.id])).rows[0];
    const reviewer={...actor,id:ids('member2')};
    await transaction(db=>enqueue(db,current,reviewer,randomUUID(),'second_approved',''));
    const notice=(await pool.query("SELECT * FROM studio_reimbursement_notifications WHERE reimbursement_id=$1 AND required_status='pending_third'",[r.id])).rows[0];
    eq(notice.recipient_user_id,ids('admin'),'L3 review is addressed to the VP account');
    return {r:current,notice};
  }
  const vp=await vpFixture();await processMail({limit:100,env});eq((await row(vp.notice.id)).status,'sent','VP notification is delivered');
  const disabledVp=await vpFixture();await pool.query('UPDATE "user" SET disabled=true WHERE id=$1',[ids('admin')]);await processMail({limit:100,env});eq((await row(disabledVp.notice.id)).status,'cancelled','Disabled VP cannot receive an actionable email');await pool.query('UPDATE "user" SET disabled=false WHERE id=$1',[ids('admin')]);
  const passedVp=await vpFixture();await pool.query("UPDATE studio_reimbursements SET status='ready_for_payment',third_approved_by=$2,third_approved_at=now() WHERE id=$1",[passedVp.r.id,ids('admin')]);await processMail({limit:100,env});eq((await row(passedVp.notice.id)).status,'cancelled','Completed VP stage cancels its old review email');
  console.log(`PASS ${checks} reimbursement notification delivery and recovery checks.`);
} finally {
  await ownPool?.end();await control.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`);await control.end();await fs.rm(directory,{recursive:true,force:true});
}
