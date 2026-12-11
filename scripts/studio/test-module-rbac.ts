/** Exercises real HTTP authorization using disposable local accounts only. */
import assert from 'node:assert/strict';
import { promises as fs } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Pool } from 'pg';
import { modules } from '../../lib/studio/permissions';
const c = JSON.parse(await fs.readFile('.local/verification.json', 'utf8'));
const url = new URL(c.databaseURL);
if (url.hostname !== '127.0.0.1' || !url.pathname.startsWith('/nammaoffice_verify_') || new URL(c.baseURL).hostname !== '127.0.0.1') throw new Error('Isolated local verification is required.');
const db = new Pool({ connectionString: c.databaseURL });
const original = (await db.query('SELECT id,role,modules,disabled FROM "user"')).rows;
let checks = 0;
async function status(r: Response, expected: number, label: string) {
  assert.equal(r.status, expected, `${label}: ${r.status === expected ? '' : (await r.text()).slice(0, 300)}`); checks++; return r;
}
class Client {
  cookie = '';
  async call(path: string, method = 'GET', data?: unknown) {
    const r = await fetch(c.baseURL + path, { method, redirect: 'manual', headers: { origin: c.baseURL, cookie: this.cookie, 'content-type': 'application/json' }, body: data === undefined ? undefined : JSON.stringify(data) });
    if (r.headers.getSetCookie().length) this.cookie = r.headers.getSetCookie().map(v => v.split(';')[0]).join('; ');
    return r;
  }
  async login(key: string) { await db.query('DELETE FROM "rateLimit"'); await status(await this.call('/api/auth/sign-in/email', 'POST', c.users[key]), 200, `${key} login`); }
}
const root = new Client();
const route = { proposals: 'proposals', reimbursements: 'reimbursements', ai_review: 'ai-review' } as const;
const rid = randomUUID();
async function grant(key: string, values: readonly string[]) {
  await status(await root.call('/api/studio/users', 'PATCH', { id: c.users[key].id, action: 'modules', modules: values }), 200, 'Super admin assigns modules');
}
try {
  await db.query('DELETE FROM "rateLimit"'); await db.query('DELETE FROM studio_limits');
  await root.login('admin');
  await status(await root.call('/api/studio/users'), 200, 'Super admin sees all team accounts');
  for (const [key, role] of [['manager', 'admin'], ['spare', 'member']] as const) {
    await db.query('UPDATE "user" SET role=$2,modules=\'{}\',disabled=false WHERE id=$1', [c.users[key].id, role]);
    const client = new Client(); await client.login(key);
    for (const path of ['/api/studio/users', '/api/studio/mail', '/api/studio/audit', '/api/studio/module-heads/proposals', '/api/studio/amenities', '/api/studio/entries?kind=blog', '/api/studio/media']) await status(await client.call(path), 403, `${role} no implicit privilege: ${path}`);
    for (const method of ['POST', 'PATCH']) await status(await client.call('/api/studio/users', method, { id: c.users.sales.id, action: 'modules', modules: ['reimbursements'], name: 'Forbidden invite', email: 'forbidden@studio-test.local', role: 'member' }), 403, `${role} cannot assign access or invite`);
    for (const [module, path] of Object.entries(route)) {
      for (const suffix of ['', '/bootstrap', '/settings', `/${rid}`]) await status(await client.call(`/api/studio/${path}${suffix}`), 403, `${role} denied ${module} ${suffix}`);
      for (const method of ['POST', 'PUT']) await status(await client.call(`/api/studio/${path}`, method, {}), 403, 'Module guard precedes input parsing');
      await status(await client.call(`/admin/${path}`), 307, `${role} page denied`);
      await grant(key, [module]);
      await status(await client.call(`/api/studio/${path}/bootstrap`), 401, 'Grant invalidates previous session');
      await client.login(key);
      await status(await client.call(`/api/studio/${path}/bootstrap`), 200, `${role} granted module available`);
      await status(await client.call(`/admin/${path}`), 200, `${role} granted page available`);
      if (path !== 'proposals') await status(await client.call(`/api/studio/${path}/settings`), role === 'admin' ? 200 : 403, 'Role controls settings within granted module');
      for (const other of Object.values(route).filter(p => p !== path)) await status(await client.call(`/api/studio/${other}/bootstrap`), 403, 'Grant does not spill into another module');
      await grant(key, []); await client.login(key);
      await status(await client.call(`/api/studio/${path}/bootstrap`), 403, 'Revoked grant stays denied after login');
    }
    await grant(key, modules); await client.login(key);
    await status(await client.call('/api/studio/users'), 403, 'All modules do not grant team administration');
    await status(await client.call('/api/studio/users', 'PATCH', { id: c.users[key].id, action: 'role', role: 'super_admin' }), 403, 'All modules cannot elevate role');
  }
  await status(await root.call('/api/studio/users', 'PATCH', { id: c.users.manager.id, action: 'modules', modules: ['unknown'] }), 422, 'Unknown module rejected');
  await status(await root.call('/api/studio/users', 'PATCH', { id: c.users.admin.id, action: 'disable' }), 409, 'Last super admin cannot be disabled');
  await status(await root.call('/api/studio/users', 'PATCH', { id: c.users.admin.id, action: 'role', role: 'admin' }), 409, 'Last super admin cannot be demoted');
  // Revocation must also protect existing owned evidence, independent of session deletion.
  const owner = new Client(); await grant('sales', ['proposals', 'reimbursements', 'ai_review']); await owner.login('sales');
  const reimbursement = (await db.query('SELECT * FROM studio_reimbursements WHERE created_by=$1 AND status NOT IN (\'draft\',\'withdrawn\') ORDER BY updated_at DESC LIMIT 1', [c.users.sales.id])).rows[0];
  assert(reimbursement, 'Run reimbursement workflow checks first');
  const download = `/api/studio/reimbursements/${reimbursement.id}/files/${reimbursement.invoice_file_id}`;
  await status(await owner.call(download), 200, 'Granted owner downloads evidence');
  const lock = await db.connect(); let pending: Promise<Response> | undefined;
  try {
    await lock.query('BEGIN'); await lock.query('SELECT pg_advisory_xact_lock(934876)');
    pending = owner.call(`/api/studio/reimbursements/${reimbursement.id}/comment`, 'POST', { request_id: randomUUID(), revision: reimbursement.revision, note: 'Must not be written after access is revoked' });
    // Wait until the action is queued on the policy lock, without timing assumptions.
    let waiting = false;
    for (let i=0;i<100;i++) { const r=await db.query("SELECT 1 FROM pg_stat_activity WHERE datname=current_database() AND wait_event='advisory' AND query LIKE '%934876%' LIMIT 1"); if(r.rowCount) { waiting=true;break; } await new Promise(resolve=>setTimeout(resolve,20)); }
    assert(waiting, 'Mutation reached authorization lock');
    await lock.query('UPDATE "user" SET modules=\'{}\' WHERE id=$1', [c.users.sales.id]); await lock.query('COMMIT');
    await status(await pending, 403, 'Queued reimbursement action rechecks module grant');
  } finally { await lock.query('ROLLBACK'); lock.release(); if(pending) await pending; }
  await status(await owner.call(download), 403, 'Existing session cannot download revoked invoice');
  for (const path of Object.values(route)) await status(await owner.call(`/api/studio/${path}/bootstrap`), 403, 'Existing session rechecks access');
  console.log(`PASS: ${checks} explicit module RBAC checks, including concurrent revocation and private files.`);
} finally {
  for (const row of original) await db.query('UPDATE "user" SET role=$2,modules=$3,disabled=$4 WHERE id=$1', [row.id,row.role,row.modules,row.disabled]);
  await db.query('DELETE FROM "rateLimit"'); await db.query('DELETE FROM studio_limits'); await db.end();
}
