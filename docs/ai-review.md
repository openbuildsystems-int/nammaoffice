# AI Review

AI Review is available at `/admin/ai-review` to every active staff member. Uploaders and administrators can manage a review. Explicitly selected colleagues can read the original, download the report, comment, and record decisions on findings. All file and report downloads require a current authenticated account and review access. Revoking sharing removes access immediately for subsequent requests.

## Enable the service

An administrator opens **Review settings → Configure AI connection**, selects **OpenAI** or **OpenRouter**, supplies that provider’s company API key, selects a compatible model, and enables reviews.

- **OpenAI:** initial model `gpt-4.1`; native PDF input through the Responses API and strict JSON structured outputs.
- **OpenRouter:** initial model `openai/gpt-4.1`; accepts a `provider/model` identifier. The selected model must support native PDF input and JSON structured outputs. Requests use Chat Completions with the native PDF parser, `require_parameters: true`, `data_collection: "deny"`, and provider fallbacks disabled. Unsupported models fail visibly; there is no automatic OCR service or model fallback.

Keys are encrypted separately with AES-256-GCM using a key derived from `BETTER_AUTH_SECRET`; the API never returns them. Switching providers preserves the other provider’s saved credential. `OPENAI_API_KEY` overrides only the OpenAI key, and `OPENROUTER_API_KEY` overrides only the OpenRouter key. Environment credentials must be changed on the server; Compose passes both variables to web and worker. Set a separate billing/credit limit with the selected provider.

No credential is seeded. Until configured and enabled, the interface shows setup guidance and rejects document submissions. Saving a key confirms configuration, not that the provider has accepted the credential, model, or billing account. Authentication, quota and provider errors appear on the review without creating a successful result.

Back up the database and `BETTER_AUTH_SECRET` together. Rotating that secret requires re-entering the stored AI key. Secrets must not be placed in browser code, Git, logs, review instructions, or shared reports.

## Maintain review patterns

The initial Agreement review and Proposal review checklists enable spelling, grammar, internal consistency, numerical calculations, dates, required sections and reference comparisons. They do **not** invent contractual requirements or company-specific facts. Admins supply those in each checklist:

- Review instructions, such as language conventions and terminology.
- Required sections or clauses.
- Approved template wording and reference facts, pasted as text. Label placeholders and exceptions clearly.

An uploader can add document-specific expected facts, such as customer legal name, location, agreed rate, deposit and dates. Every review freezes the selected checklist version and these facts when submitted. Changing or deactivating a checklist affects new submissions only. A submission also freezes its provider and model. A failed review retry retains its original document and criteria; the confirmation names the current provider and model and records fresh consent to use them. If the connection changes after the form or retry confirmation was opened, submission is rejected until the user reloads and confirms the new destination. Upload a revised document as a new review.

## Review documents

PDF and DOCX uploads are limited to 10 MB. PDFs are limited to 50 pages and must be unencrypted, without scripts or embedded attachments. PDFs go to the selected AI connection as private base64 inline file input, allowing text and page-image review, including readable scanned pages. A DOCX archive is validated and its body, table, header, footer, footnote and endnote text is extracted into labeled paragraphs. DOCX images, visual formatting and image text are outside coverage; upload a PDF to include them. Tracked insertions are included and tracked deletions excluded, with a warning. Macros, embedded files, malformed archives, oversized expansion and documents over 100,000 extracted characters are rejected. Files remain private database records and never enter public media storage.

The uploader explicitly acknowledges sending the document and criteria to OpenAI, or through OpenRouter to the selected model provider, using the displayed model. Both adapters require structured output, expose no tools, retrieve no links, and use fixed HTTPS endpoints without redirects. Direct OpenAI requests use `store: false`. OpenRouter routes only to endpoints matching its data-collection policy filter. These controls are not a claim of zero retention; the organization’s OpenRouter and downstream provider data settings still apply. See [OpenRouter PDF inputs](https://openrouter.ai/docs/guides/overview/multimodal/pdfs), [OpenRouter structured outputs](https://openrouter.ai/docs/guides/features/structured-outputs), [OpenRouter provider routing](https://openrouter.ai/docs/guides/routing/provider-selection), [OpenAI file inputs](https://developers.openai.com/api/docs/guides/file-inputs), [structured outputs](https://developers.openai.com/api/docs/guides/structured-outputs), and [data controls](https://developers.openai.com/api/docs/guides/your-data).

Each finding includes category, severity, original excerpt, page/paragraph location, explanation, suggested correction and its factual basis. Real-world factual concerns without supporting reference are labeled for verification. Word excerpts are checked against extracted text; PDF excerpts/page text are identified by the model and require human verification. Partial coverage and the 150-finding cap are visible. Refusals, truncated output, invalid schemas and invalid locations cannot become successful reviews. AI can still miss or misidentify issues; this module provides review comments, not a factual guarantee or legal/business approval.

Staff can mark findings addressed, dismiss them with a reason, reopen them and discuss the review. These actions retain history and never modify the original file. A downloadable text report includes findings, decisions, discussion and the frozen review criteria. Sharing a downloaded report is the downloader's responsibility; app sharing controls only authenticated access within the site. There are no public document links or automatic review emails.

## Queue and reliability

The existing worker claims queued records using database locks. Each review has an immutable original, revision checks and idempotent upload/action requests. Concurrent claims do not run the same attempt twice. Every started attempt has a durable run ledger with provider, model, outcome and provider token usage where returned. Default allowance: 40 attempts per rolling 24 hours across the workspace; admins can set 1–500. A person can have at most five pending reviews. Quota exhaustion or disabling the connection pauses queued work, which resumes automatically when available. Disabling the connection does not recall a request already sent to the provider. Changing provider makes waiting reviews visibly failed on the next worker tick without sending them or creating a billable run; an uploader/admin must explicitly confirm the new destination to retry. Changing only the model leaves queued reviews using their submitted model. In-flight and completed reviews keep their original attribution.

Provider requests time out after three minutes. A processing lease older than five minutes becomes visibly failed after an interruption. Failed reviews never retry automatically, avoiding silent duplicate charges; an uploader/admin may explicitly retry, up to five total attempts per review. A cancellation cannot guarantee the provider stopped billing. Late results cannot overwrite cancellation or a newer attempt. Disabling an uploader cancels their queued work before an AI call. Existing proposal/reimbursement approvals remain independent of AI findings.

## Verification

`npm test` includes upload, credential isolation/encryption, native OpenRouter file formatting, output validation, refusal, billing errors, bounded responses, timeout and prompt-boundary checks. `scripts/studio/test-ai-review.ts` exercises authenticated HTTP endpoints and the durable worker against isolated local accounts with injected provider responses. Run it against a local standalone app **without the production worker**, so test credentials cannot trigger external calls. `tests/browser/ai-review.spec.ts` tests setup, checklists, uploads, decisions, comments, sharing, report download, unsaved form protection and responsive layouts using an explicitly seeded local review result. These tests do not measure a real model's proofreading accuracy. A real review must be verified after supplying a company API key.
