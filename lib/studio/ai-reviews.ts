import { createHash, randomUUID } from 'node:crypto';
import type { PoolClient } from 'pg';
import { z } from 'zod';
import { StudioError, lockActor, requireModule, jsonBody, multipartBody, response, throttle, type Actor } from './access';
import { query, transaction } from './db';
import { hasModule, isAdmin, roles } from './permissions';
import { allowedStaffEmail } from './identity';
import { profileSchema, reviewReport, reviewProviderSchema, reviewProviderLabels, type ReviewProvider, type ReviewProfile, type ReviewDetail, type ReviewSettings } from './ai-review-model';
import { readReviewUpload, reviewFileLimit } from './ai-review-files';
import { configuredReviewKey, encryptReviewKey } from './ai-review-provider';

export type ReviewSettingsRow = { revision: number; enabled: boolean; provider:ReviewProvider; model: string; daily_limit: number; encrypted_key: string | null; encrypted_openrouter_key:string|null };
const uuid = z.uuid();
const sharedIds = z.array(z.string().min(1).max(100)).max(30).refine(v=>new Set(v).size===v.length,'Choose each colleague once.');
const actionSchema = z.object({ request_id:uuid, revision:z.number().int().positive(), note:z.string().trim().max(4000).default(''), index:z.number().int().min(0).max(149).optional(), state:z.enum(['open','resolved','dismissed']).optional(), shared_ids:sharedIds.optional(), consent:z.literal(true).optional(), provider:reviewProviderSchema.optional(), model:z.string().max(160).optional() });
const select = `r.id,r.owner_id,u.name AS owner_name,r.title,r.profile,r.status,r.revision,r.created_at,r.updated_at,r.filename,r.attempts`;
const canRead = `(r.owner_id=$1 OR $2::boolean OR $1=ANY(r.shared_ids))`;
const hash = (value:unknown)=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
function admin(actor:Actor) { if (!isAdmin(actor)) throw new StudioError('Administrator access is required.',403); }
async function lockedActor(db:PoolClient,actor:Actor) { await db.query('SELECT pg_advisory_xact_lock(934876)'); const current=await lockActor(db,actor); requireModule(current,'ai_review'); return current; }
async function audit(db:PoolClient,actor:Actor,action:string,id:string,detail:unknown={}) { await db.query('INSERT INTO studio_audit(actor_id,action,entity_id,detail) VALUES($1,$2,$3,$4)',[actor.id,`ai_review.${action}`,id,detail]); }
export async function reviewSettings(db:PoolClient):Promise<ReviewSettingsRow> { return (await db.query('SELECT * FROM studio_review_settings WHERE id=true')).rows[0]; }
export function reviewSettingsKey(s:ReviewSettingsRow,provider:ReviewProvider=s.provider) { return configuredReviewKey(provider==='openrouter'?s.encrypted_openrouter_key:s.encrypted_key,provider); }
export function publicReviewSettings(s:ReviewSettingsRow):ReviewSettings {
  const key = reviewSettingsKey(s);
  const status=(provider:ReviewProvider)=>{const k=reviewSettingsKey(s,provider);return {key_configured:!!k.key,key_source:k.source};};
  return {revision:s.revision,enabled:s.enabled,provider:s.provider,model:s.model,daily_limit:s.daily_limit,key_configured:!!key.key,key_source:key.source,credentials:{openai:status('openai'),openrouter:status('openrouter')},ready:s.enabled && !!key.key};
}
function checkReviewConnection(input:{provider?:ReviewProvider;model?:string;consent?:boolean},s:ReviewSettingsRow) {
  if (!input.consent) throw new StudioError('Confirm sending this document to the selected AI provider.',422);
  if (input.provider!==s.provider || input.model!==s.model) throw new StudioError('The AI provider or model changed. Reload this page and confirm the current connection before submitting.',409);
}
async function people(db:PoolClient) {
  return (await db.query('SELECT id,name,email,role,modules,disabled,"activatedAt" FROM "user" ORDER BY lower(name),id')).rows.filter(p=>!p.disabled && p.activatedAt && roles.includes(p.role) && allowedStaffEmail(p.email) && hasModule(p,'ai_review')).map(({id,name,email})=>({id,name,email}));
}
async function checkSharing(db:PoolClient,ids:string[]) {
  const active = new Set((await people(db)).map(p=>p.id));
  if (ids.some(id=>!active.has(id))) throw new StudioError('Choose active staff members for sharing.',422);
}
async function readDetail(db:PoolClient,actor:Actor,id:string):Promise<ReviewDetail> {
  const { rows:[r] } = await db.query(`SELECT ${select},r.expected_facts,r.shared_ids,r.mime,r.page_count,r.upload_warnings,r.finished_at,r.result,r.failure,r.provider,r.model,r.file_hash FROM studio_reviews r JOIN "user" u ON u.id=r.owner_id WHERE ${canRead} AND r.id=$3`,[actor.id,isAdmin(actor),id]);
  if (!r) throw new StudioError('Review not found.',404);
  const events = (await db.query('SELECT e.id,e.action,e.detail,e.created_at,u.name AS actor_name FROM studio_review_events e JOIN "user" u ON u.id=e.actor_id WHERE e.review_id=$1 ORDER BY e.created_at,e.id',[id])).rows;
  return { ...r, events, manage:actor.id===r.owner_id || isAdmin(actor) };
}
function download(data:Uint8Array|string,mime:string,name:string) {
  return new Response(typeof data==='string' ? data : new Uint8Array(data),{headers:{'content-type':mime,'content-disposition':`attachment; filename="${name.replace(/[^a-zA-Z0-9._-]/g,'_')}"; filename*=UTF-8''${encodeURIComponent(name).replace(/'/g,'%27')}`,'cache-control':'private, no-store','x-content-type-options':'nosniff','content-security-policy':"default-src 'none'; sandbox"}});
}
export async function aiReviewsRequest(request:Request,actor:Actor,path:string[]) {
  // Reload the account even for callers outside the route handler. Downloads
  // and shared records must lose access as soon as the module is revoked.
  actor = await transaction(async db => { const current=await lockActor(db,actor); requireModule(current,'ai_review'); return current; });
  const [id,action] = path;
  if (path.length > 2) throw new StudioError('Not found.',404);
  if (request.method==='GET' && !id) {
    const params=new URL(request.url).searchParams;
    const offset=z.coerce.number().int().min(0).max(100000).parse(params.get('offset')??0);
    const search=(params.get('q')??'').trim().slice(0,100);
    const status=z.enum(['all','queued','processing','completed','failed','cancelled']).parse(params.get('status')??'all');
    const values=[actor.id,isAdmin(actor),`%${search.replace(/[\\%_]/g,'\\$&')}%`,status];
    const where=`${canRead} AND (r.title ILIKE $3 OR r.filename ILIKE $3) AND ($4='all' OR r.status=$4)`;
    const items=await query(`SELECT ${select} FROM studio_reviews r JOIN "user" u ON u.id=r.owner_id WHERE ${where} ORDER BY r.created_at DESC,r.id LIMIT 30 OFFSET $5`,[...values,offset]);
    const [{count}]=await query(`SELECT count(*)::int AS count FROM studio_reviews r WHERE ${where}`,values);
    return response({items,total:count});
  }
  if (id==='bootstrap' && !action && request.method==='GET') return transaction(async db=>{
    const settings=publicReviewSettings(await reviewSettings(db));
    return response({profiles:(await db.query('SELECT * FROM studio_review_profiles WHERE active OR $1 ORDER BY name',[isAdmin(actor)])).rows,people:await people(db),ready:settings.ready,provider:settings.provider,model:settings.model,admin:isAdmin(actor)});
  });
  if (id==='settings' && !action) {
    admin(actor);
    if (request.method==='GET') return transaction(async db=>response(publicReviewSettings(await reviewSettings(db))));
    if (request.method==='PUT') {
      const input=z.object({revision:z.number().int().positive(),enabled:z.boolean(),provider:reviewProviderSchema,model:z.string().trim().min(1).max(160),daily_limit:z.number().int().min(1).max(500),key:z.string().trim().max(512).default(''),clear_key:z.boolean().default(false)}).parse(await jsonBody(request));
      const router=input.provider==='openrouter';
      if (!(router?/^[a-zA-Z0-9][a-zA-Z0-9._-]*\/[a-zA-Z0-9][a-zA-Z0-9._:-]*$/:/^gpt-[a-zA-Z0-9.-]{1,80}$/).test(input.model)) throw new StudioError(router?'Enter a model ID such as openai/gpt-4.1, with native PDF and structured output support.':'Use an OpenAI GPT model with PDF input and structured output support.',422);
      if (input.key && (!(router?/^sk-or-v1-[A-Za-z0-9_-]{20,500}$/:/^sk-[A-Za-z0-9_-]{20,500}$/).test(input.key) || (!router && input.key.startsWith('sk-or-')))) throw new StudioError(`Enter a valid ${reviewProviderLabels[input.provider]} API key.`,422);
      if (input.key && input.clear_key) throw new StudioError('Choose either a new key or removal.',422);
      return transaction(async db=>{
        actor=await lockedActor(db,actor); admin(actor); const old=await reviewSettings(db);
        if (old.revision!==input.revision) throw new StudioError('Settings changed. Reload before saving.',409);
        if (reviewSettingsKey(old,input.provider).source==='environment' && (input.key || input.clear_key)) throw new StudioError('The server environment supplies this provider’s API key. Update it on the server.',422);
        const stored=router?old.encrypted_openrouter_key:old.encrypted_key;
        const encrypted=input.key ? encryptReviewKey(input.key) : input.clear_key ? null : stored;
        if (input.enabled && !configuredReviewKey(encrypted,input.provider).key) throw new StudioError(`Add an ${reviewProviderLabels[input.provider]} API key before enabling AI reviews.`,422);
        await db.query("UPDATE studio_review_settings SET revision=revision+1,enabled=$1,model=$2,daily_limit=$3,encrypted_key=CASE WHEN $5='openai' THEN $4 ELSE encrypted_key END,encrypted_openrouter_key=CASE WHEN $5='openrouter' THEN $4 ELSE encrypted_openrouter_key END,provider=$5,updated_at=now() WHERE id=true",[input.enabled,input.model,input.daily_limit,encrypted,input.provider]);
        await audit(db,actor,'settings','settings',{enabled:input.enabled,provider:input.provider,model:input.model,key_changed:!!input.key||input.clear_key});
        return response(publicReviewSettings(await reviewSettings(db)));
      });
    }
  }
  if (id==='profiles' && action && request.method==='PUT') {
    admin(actor); const input=profileSchema.parse(await jsonBody(request));
    if (input.id!==action) throw new StudioError('Profile does not match this request.',422);
    return transaction(async db=>{
      actor=await lockedActor(db,actor); admin(actor);
      const old=(await db.query('SELECT revision FROM studio_review_profiles WHERE id=$1',[input.id])).rows[0];
      if ((old?.revision??0)!==input.revision) throw new StudioError('This checklist changed. Reload before saving.',409);
      if (!old && (await db.query('SELECT count(*)::int AS n FROM studio_review_profiles')).rows[0].n>=50) throw new StudioError('There are already 50 checklists. Update an existing checklist.',422);
      await db.query(`INSERT INTO studio_review_profiles(id,revision,name,kind,active,checks,instructions,reference_text,required_sections) VALUES($1,1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT(id) DO UPDATE SET revision=studio_review_profiles.revision+1,name=$2,kind=$3,active=$4,checks=$5,instructions=$6,reference_text=$7,required_sections=$8,updated_at=now()`,[input.id,input.name,input.kind,input.active,JSON.stringify(input.checks),input.instructions,input.reference_text,input.required_sections]);
      await audit(db,actor,'profile',input.id,{revision:input.revision+1});
      return response((await db.query('SELECT * FROM studio_review_profiles WHERE id=$1',[input.id])).rows[0]);
    });
  }
  if (request.method==='POST' && !id) {
    await throttle(`ai-review-upload:${actor.id}`,15,60);
    const form=await multipartBody(request,reviewFileLimit+65536);
    let body:unknown; try { body=JSON.parse(String(form.get('data'))); } catch { throw new StudioError('Invalid upload details.',422); }
    const input=z.object({request_id:uuid,title:z.string().trim().min(2).max(200),profile_id:uuid,expected_facts:z.string().trim().max(10000),shared_ids:sharedIds,consent:z.literal(true),provider:reviewProviderSchema,model:z.string().max(160)}).parse(body);
    const file=await readReviewUpload(form.get('file')), fingerprint=hash({...input,file_hash:file.hash,filename:file.filename});
    return transaction(async db=>{
      actor=await lockedActor(db,actor);
      const old=(await db.query('SELECT id,fingerprint FROM studio_reviews WHERE owner_id=$1 AND request_id=$2',[actor.id,input.request_id])).rows[0];
      if (old) { if (old.fingerprint!==fingerprint) throw new StudioError('This upload request has already been used. Start a new review.',409); return response(await readDetail(db,actor,old.id)); }
      const settings=await reviewSettings(db);
      if (!publicReviewSettings(settings).ready) throw new StudioError('AI Review is not enabled yet. Ask an admin to configure the AI connection.',503);
      checkReviewConnection(input,settings);
      const profile=(await db.query<ReviewProfile>('SELECT * FROM studio_review_profiles WHERE id=$1 AND active',[input.profile_id])).rows[0];
      if (!profile) throw new StudioError('Choose an active review checklist.',422);
      const [{n}]=(await db.query("SELECT count(*)::int AS n FROM studio_reviews WHERE owner_id=$1 AND status IN ('queued','processing')",[actor.id])).rows;
      if (n>=5) throw new StudioError('You already have five reviews waiting. Let them finish before adding more.',429);
      await checkSharing(db,input.shared_ids);
      const newId=randomUUID();
      await db.query(`INSERT INTO studio_reviews(id,owner_id,request_id,fingerprint,title,profile,expected_facts,shared_ids,filename,mime,file_data,file_hash,document_text,page_count,upload_warnings,provider,model) VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17)`,[newId,actor.id,input.request_id,fingerprint,input.title,profile,input.expected_facts,input.shared_ids.filter(v=>v!==actor.id),file.filename,file.mime,file.data,file.hash,file.text,file.pages,JSON.stringify(file.warnings),settings.provider,settings.model]);
      await audit(db,actor,'uploaded',newId,{filename:file.filename,profile_id:profile.id,profile_revision:profile.revision,consent:true,provider:settings.provider,model:settings.model});
      return response(await readDetail(db,actor,newId),201);
    });
  }
  uuid.parse(id);
  if (request.method==='GET') return transaction(async db=>{
    const r=await readDetail(db,actor,id);
    if (!action) return response(r);
    if (action==='file') { const row=(await db.query('SELECT file_data FROM studio_reviews WHERE id=$1',[id])).rows[0]; return download(row.file_data,r.mime,r.filename); }
    if (action==='report') return download(reviewReport(r),'text/plain; charset=utf-8',`${r.title.slice(0,100)}-review.txt`);
    throw new StudioError('Not found.',404);
  });
  if (request.method==='POST' && ['comment','finding','share','retry','cancel'].includes(action)) {
    await throttle(`ai-review-action:${actor.id}`,60,60);
    const input=actionSchema.parse(await jsonBody(request)), fingerprint=hash({action,...input});
    return transaction(async db=>{
      actor=await lockedActor(db,actor);
      await db.query('SELECT id FROM studio_reviews WHERE id=$1 FOR UPDATE',[id]);
      const r=await readDetail(db,actor,id);
      const previous=(await db.query('SELECT fingerprint FROM studio_review_events WHERE review_id=$1 AND actor_id=$2 AND request_id=$3',[id,actor.id,input.request_id])).rows[0];
      if (previous) { if (previous.fingerprint!==fingerprint) throw new StudioError('This action request was already used with different details.',409); return response(r); }
      if (r.revision!==input.revision) throw new StudioError('This review changed. Reload it before saving your action.',409);
      if (['share','retry','cancel'].includes(action) && !r.manage) throw new StudioError('Only the uploader or an admin can manage this review.',403);
      let detail:Record<string,unknown>={};
      if (action==='comment') { if (!input.note) throw new StudioError('Enter a comment.',422); detail={note:input.note}; }
      if (action==='finding') {
        if (!r.result || r.status!=='completed' || input.index===undefined || !r.result.findings[input.index] || !input.state) throw new StudioError('Choose a finding from the completed review.',422);
        if (input.state==='dismissed' && !input.note) throw new StudioError('Explain why this finding is dismissed.',422);
        detail={index:input.index,state:input.state,note:input.note};
      }
      if (action==='share') {
        if (!input.shared_ids) throw new StudioError('Choose who can see this review.',422);
        await checkSharing(db,input.shared_ids);
        detail={shared_ids:input.shared_ids.filter(v=>v!==r.owner_id)};
        await db.query('UPDATE studio_reviews SET shared_ids=$2 WHERE id=$1',[id,detail.shared_ids]);
      }
      if (action==='retry') {
        if (r.status!=='failed') throw new StudioError('Only failed reviews can be retried. Upload a new document to start another review.',409);
        if (r.attempts>=5) throw new StudioError('This review reached five attempts. Check the AI configuration before starting a new review.',422);
        const settings=await reviewSettings(db);
        if (!publicReviewSettings(settings).ready) throw new StudioError('Ask an admin to enable the AI connection before retrying.',503);
        checkReviewConnection(input,settings);
        detail={consent:true,provider:settings.provider,model:settings.model};
        await db.query("UPDATE studio_reviews SET status='queued',failure=NULL,started_at=NULL,finished_at=NULL,lease_token=NULL,provider=$2,model=$3 WHERE id=$1",[id,settings.provider,settings.model]);
      }
      if (action==='cancel') {
        if (!['queued','processing'].includes(r.status)) throw new StudioError('This review is no longer waiting or processing.',409);
        await db.query("UPDATE studio_review_runs SET status='cancelled',finished_at=now() WHERE review_id=$1 AND status='processing'",[id]);
        await db.query("UPDATE studio_reviews SET status='cancelled',lease_token=NULL,finished_at=now() WHERE id=$1",[id]);
      }
      await db.query('UPDATE studio_reviews SET revision=revision+1,updated_at=now() WHERE id=$1',[id]);
      await db.query('INSERT INTO studio_review_events(id,review_id,actor_id,request_id,fingerprint,action,detail) VALUES($1,$2,$3,$4,$5,$6,$7)',[randomUUID(),id,actor.id,input.request_id,fingerprint,action,detail]);
      await audit(db,actor,action,id);
      return response(await readDetail(db,actor,id));
    });
  }
  throw new StudioError('Not found.',404);
}
