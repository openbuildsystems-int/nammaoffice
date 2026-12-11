import { z } from 'zod';

export const reviewProviders = ['openai', 'openrouter'] as const;
export const reviewProviderSchema = z.enum(reviewProviders);
export type ReviewProvider = z.infer<typeof reviewProviderSchema>;
export const reviewProviderLabels: Record<ReviewProvider,string> = {openai:'OpenAI',openrouter:'OpenRouter'};
export const reviewDefaultModels: Record<ReviewProvider,string> = {openai:'gpt-4.1',openrouter:'openai/gpt-4.1'};
export function reviewDestination(provider:ReviewProvider) { return provider==='openrouter' ? 'OpenRouter and the selected model provider' : 'OpenAI'; }
export type ReviewCredentialStatus = {key_configured:boolean;key_source:'environment'|'settings'|'none'};
export const reviewChecks = ['spelling','grammar','consistency','numbers','dates','required_sections','reference_facts'] as const;
export const checkLabels: Record<typeof reviewChecks[number], string> = { spelling: 'Spelling & typos', grammar: 'Grammar & clarity', consistency: 'Names & internal consistency', numbers: 'Amounts & calculations', dates: 'Dates & periods', required_sections: 'Required sections', reference_facts: 'Compare reference facts' };
export const profileSchema = z.object({
  id: z.uuid(), revision: z.number().int().min(0), name: z.string().trim().min(2).max(100),
  kind: z.enum(['agreement','proposal','other']), active: z.boolean(),
  checks: z.array(z.enum(reviewChecks)).min(1).max(reviewChecks.length).refine(v => new Set(v).size === v.length, 'Choose each check once.'),
  instructions: z.string().trim().max(8000), reference_text: z.string().trim().max(30000), required_sections: z.string().trim().max(5000),
});
export type ReviewProfile = z.infer<typeof profileSchema>;
export const findingSchema = z.object({
  category: z.enum(reviewChecks), severity: z.enum(['minor','major','critical']),
  location: z.string().min(1).max(300), page: z.number().int().positive().nullable(),
  quote: z.string().max(1500), explanation: z.string().min(1).max(2000), suggestion: z.string().max(2000),
  basis: z.enum(['document','reference','needs_verification']), reference: z.string().max(1500),
});
export const reviewResultSchema = z.object({
  summary: z.string().min(1).max(3000), coverage: z.enum(['complete','partial']),
  warnings: z.array(z.string().max(1000)).max(20), findings: z.array(findingSchema).max(150),
});
export type ReviewResult = z.infer<typeof reviewResultSchema>;
export type ReviewPerson = { id: string; name: string; email: string };
export type ReviewSettings = ReviewCredentialStatus & { revision: number; enabled: boolean; provider:ReviewProvider; model: string; daily_limit: number; credentials:Record<ReviewProvider,ReviewCredentialStatus>; ready: boolean };
export type ReviewSummary = { id: string; title: string; owner_id: string; owner_name: string; status: 'queued'|'processing'|'completed'|'failed'|'cancelled'; revision: number; created_at: string; updated_at: string; profile: ReviewProfile; filename: string; attempts: number };
export type ReviewEvent = { id: string; action: string; actor_name: string; created_at: string; detail: { note?: string; index?: number; state?: 'open'|'resolved'|'dismissed'; shared_ids?: string[] } };
export type ReviewDetail = ReviewSummary & { expected_facts: string; shared_ids: string[]; mime: string; page_count: number | null; upload_warnings: string[]; finished_at: string | null; result: ReviewResult | null; failure: string | null; provider:ReviewProvider; model: string | null; file_hash: string; events: ReviewEvent[]; manage: boolean };
export type ReviewBootstrap = { profiles: ReviewProfile[]; people: ReviewPerson[]; provider:ReviewProvider; model:string; ready: boolean; admin: boolean };
export function findingStates(events: ReviewEvent[]) {
  const states: Record<number,{ state: 'open'|'resolved'|'dismissed'; note: string }> = {};
  for (const e of events) if (e.action === 'finding' && e.detail.index !== undefined && e.detail.state) states[e.detail.index] = { state: e.detail.state, note: e.detail.note ?? '' };
  return states;
}
export function reviewReport(r: ReviewDetail) {
  const states = findingStates(r.events);
  return [r.title, `Document: ${r.filename}`, `Uploaded by: ${r.owner_name}`, `Review status: ${r.status}`, `Profile: ${r.profile.name} (version ${r.profile.revision})`, `Provider: ${reviewProviderLabels[r.provider]}`, `Model: ${r.model ?? 'Not run'}`, `Completed: ${r.finished_at ?? 'Not completed'}`, `Document SHA-256: ${r.file_hash}`, '',
    'AI suggestions require human verification. The original document has not been changed. Resolved means marked as addressed by a person; it does not confirm that the file was edited. This review is not business approval.', '',
    r.result?.summary ?? r.failure ?? 'Review pending.', ...(r.upload_warnings ?? []), ...(r.result?.warnings ?? []),
    r.result ? `Coverage: ${r.result.coverage}` : '', '',
    ...(r.result?.findings ?? []).flatMap((f,i) => [`${i+1}. ${checkLabels[f.category]} — ${f.severity} — ${states[i]?.state ?? 'open'}`, `Location: ${f.location}${f.page ? ` (page ${f.page})` : ''}`, `Excerpt: ${f.quote || '(missing section)'}`, `Comment: ${f.explanation}`, `Suggested correction: ${f.suggestion || 'Verify with the document owner.'}`, `Basis: ${f.basis}${f.reference ? ` — ${f.reference}` : ''}`, `Reviewer note: ${states[i]?.note ?? ''}`, '']),
    'Discussion', ...r.events.filter(e=>e.action==='comment').map(e=>`${e.created_at} — ${e.actor_name}: ${e.detail.note}`), '', 'Review configuration', `Checks: ${r.profile.checks.map(c=>checkLabels[c]).join(', ')}`, `Instructions: ${r.profile.instructions}`, `Required sections: ${r.profile.required_sections}`, `Approved reference: ${r.profile.reference_text}`, `Document-specific expected facts: ${r.expected_facts}`,
  ].join('\n');
}
