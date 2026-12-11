import { randomUUID } from 'node:crypto';
import { transaction } from './db';
import { allowedStaffEmail } from './identity';
import { hasModule, roles } from './permissions';
import { reviewSettings, reviewSettingsKey } from './ai-reviews';
import { runReviewProvider, ReviewProviderError, type ReviewProviderInput } from './ai-review-provider';

/** One durable claim per invocation. Expired claims fail visibly; never silently re-bill. */
export async function processAIReviews(provider:typeof runReviewProvider=runReviewProvider) {
  const job=await transaction(async db=>{
    await db.query('SELECT pg_advisory_xact_lock(934876)');
    const expired=(await db.query("UPDATE studio_reviews SET status='failed',failure='The review worker was interrupted. Retry manually; the previous attempt may have incurred an AI charge.',revision=revision+1,updated_at=now(),finished_at=now(),lease_token=NULL WHERE status='processing' AND started_at<now()-interval '5 minutes' RETURNING id")).rows;
    if (expired.length) await db.query("UPDATE studio_review_runs SET status='failed',finished_at=now(),failure='Worker lease expired' WHERE status='processing' AND review_id=ANY($1::uuid[])",[expired.map(r=>r.id)]);
    const settings=await reviewSettings(db), key=reviewSettingsKey(settings);
    // Provider consent belongs to each submission, including work that waited for quota.
    await db.query("UPDATE studio_reviews SET status='failed',failure='The AI provider changed while this review was waiting. Retry to confirm the current provider. This queued attempt was not sent or charged.',revision=revision+1,updated_at=now(),finished_at=now() WHERE status='queued' AND provider<>$1",[settings.provider]);
    if (!settings.enabled || !key.key) return null;
    const [{count}]=(await db.query("SELECT count(*)::int AS count FROM studio_review_runs WHERE created_at>now()-interval '24 hours'")).rows;
    // Paused queue resumes automatically as rolling budget becomes available.
    if (count>=settings.daily_limit) return null;
    const {rows:[r]}=await db.query(`SELECT r.*,u.disabled,u.role,u.email,u.modules FROM studio_reviews r JOIN "user" u ON u.id=r.owner_id WHERE r.status='queued' ORDER BY r.created_at,r.id FOR UPDATE OF r SKIP LOCKED LIMIT 1`);
    if (!r) return null;
    if (r.disabled || !roles.includes(r.role) || !allowedStaffEmail(r.email) || !hasModule(r,'ai_review')) { await db.query("UPDATE studio_reviews SET status='cancelled',failure='The uploader no longer has access.',finished_at=now(),revision=revision+1,updated_at=now() WHERE id=$1",[r.id]); return null; }
    const lease=randomUUID();
    await db.query("UPDATE studio_reviews SET status='processing',started_at=now(),lease_token=$2,attempts=attempts+1,revision=revision+1,updated_at=now() WHERE id=$1",[r.id,lease]);
    await db.query("INSERT INTO studio_review_runs(id,review_id,provider,model,status) VALUES($1,$2,$3,$4,'processing')",[lease,r.id,r.provider,r.model]);
    return {id:r.id,lease,input:{profile:r.profile,expectedFacts:r.expected_facts,filename:r.filename,mime:r.mime,data:r.file_data,text:r.document_text,pages:r.page_count,provider:r.provider,model:r.model,key:key.key} as ReviewProviderInput};
  });
  if (!job) return false;
  try {
    const result=await provider(job.input);
    await transaction(async db=>{
      const done=await db.query("UPDATE studio_reviews SET status='completed',result=$3,provider_response_id=$4,token_usage=$5,lease_token=NULL,finished_at=now(),updated_at=now(),revision=revision+1 WHERE id=$1 AND lease_token=$2 AND status='processing' RETURNING id",[job.id,job.lease,result.result,result.responseId,result.usage]);
      // Even a cancelled paid request retains provider usage in the private run ledger.
      await db.query("UPDATE studio_review_runs SET status=CASE WHEN status='processing' THEN $2 ELSE status END,finished_at=now(),provider_response_id=$3,token_usage=$4 WHERE id=$1",[job.lease,done.rowCount?'completed':'cancelled',result.responseId,result.usage]);
    });
  } catch (error) {
    const message=error instanceof ReviewProviderError ? error.message : 'The review could not be completed. Retry manually; the previous attempt may have incurred an AI charge.';
    await transaction(async db=>{
      await db.query("UPDATE studio_reviews SET status='failed',failure=$3,lease_token=NULL,finished_at=now(),updated_at=now(),revision=revision+1 WHERE id=$1 AND lease_token=$2 AND status='processing'",[job.id,job.lease,message]);
      await db.query("UPDATE studio_review_runs SET status='failed',finished_at=now(),failure=$2 WHERE id=$1 AND status='processing'",[job.lease,message]);
    });
  }
  return true;
}
