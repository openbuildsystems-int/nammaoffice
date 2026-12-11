# Local CMS audit fixes and Docker review

This pass addresses the reproducible findings in [the audit](local-cms-audit-2026-09-20.md). All work is local. Nothing was committed, pushed, or deployed remotely.

## Changes

- CMS links and sign-out wait for pending draft saves. Save failures keep the editor open. Per-tab session storage recovers unsaved text after a reload; version conflicts require an explicit decision before discarding it. Browser-back exits attempt a final save and preserve the recovery copy on failure.
- Franchise enquiries are written to PostgreSQL before email delivery. Provider failures return errors, with retained enquiries visible only to administrators at `/admin/enquiries`. Repeated requests with the same submission ID do not resend successful messages. The same ID cannot be reused with different content. Text is escaped before rendering the email.
- Resend requests have a 15-second deadline and a stable idempotency key. Uncertain requests older than 23 hours require staff follow-up instead of blindly retrying outside the provider's [24-hour deduplication window](https://resend.com/changelog/idempotency-keys). “Accepted by email provider” does not claim inbox delivery.
- All public form routes enforce bounded request bodies, same-origin browser requests, PostgreSQL-backed rate limits and attachment validation. Selected attachments that fail to upload now fail the submission instead of disappearing silently. Zoho calls have a 15-second deadline per request. Configure the provided Caddy proxy before enabling trust in `X-Real-IP`.
- Compose now passes every Zoho URL and the notification recipient to the web container. `PUBLIC_FORMS_MODE=local` captures Zoho test records privately; `CMS_MAIL_MODE=local` captures mail. No real delivery occurs in the local Docker configuration.
- Resources availability refreshes on route changes and return to the browser tab, without polling or Blob requests. Empty sections and the fully empty Resources menu remain hidden.
- Mobile navigation has dialog semantics, contained keyboard focus, inert background, Escape dismissal and focus restoration. The rich-text editor has an accessible name. Audited text contrasts and existing accessibility lint warnings were corrected.
- Backup and restore checksum files as streams, including large database dumps. The administrator overview warns about low media-volume disk space and enquiries needing follow-up.

## Local Docker operation

Private configuration: `.local/docker-check.env`. Review project: `nammaoffice-local-check`. The public port binds only to loopback, at **http://127.0.0.1:3014**. PostgreSQL and media use persistent named volumes. The production Next.js server and background worker run in separate containers.

```sh
docker compose --env-file .local/docker-check.env -p nammaoffice-local-check up --build -d
docker compose --env-file .local/docker-check.env -p nammaoffice-local-check ps
docker compose --env-file .local/docker-check.env -p nammaoffice-local-check logs --tail=100 web worker
```

Administrator credentials are generated inside `/data/initial-admin.json`; a private local copy is kept at `.local/docker-admin.json`. Do not publish either file. The local fixture URLs and test accounts are not production configuration. Never use `down --volumes` unless intentionally deleting this review environment.

## Retention and server acceptance

Revisions and original media are retained deliberately. Do not automatically delete files still referenced by publication history. Review disk usage weekly, increase disk capacity before reaching 85%, and approve a revision-retention policy before implementing destructive cleanup. The dashboard covers the media filesystem; also monitor Docker's host disk and PostgreSQL's volume externally.

Backups need temporary room for the dump, copied media, a tar archive and the encrypted output: budget at least **three times the uncompressed database-plus-media size**, with additional operating headroom. Store the encryption key separately and replicate encrypted backups off-server. A reasonable starting policy is seven daily and four weekly verified snapshots; delete an older backup only after confirming a newer off-server copy and a successful restore. Nothing in this pass purges existing data or backups. Local form-outbox fixtures can be removed after testing; they are not live Zoho records.

Actual Google OAuth, approved staff addresses/domain, verified sender credentials, real Zoho record/attachment delivery, VPS TLS/DNS, off-server backups and physical-device acceptance still require their real configuration and an authorized staging review. Password login remains invitation-only. Local fixture checks cannot certify these external services or guarantee a bug-free application.

## Verification

- Final production Docker build and TypeScript checks passed. ESLint: zero errors and zero warnings. Existing unit suite: 41 passed; four optional legacy Redis tests skipped.
- 112 CMS HTTP checks, 11 locally signed Google-policy checks, 43 location/SEO checks and 41 public-form checks passed. Provider failures, timeouts, injection, idempotency, limits and selected-attachment failures were simulated without outbound submissions.
- All 26 browser scenarios passed, including immediate navigation, edits during an in-flight save, failed-save recovery, browser Back, publication visibility, mobile focus containment, role restrictions, image cropping and poster expiry.
- Final Docker Chromium scan: 62 page/viewport combinations, zero reported WCAG A/AA violations, JavaScript errors, broken loaded images or document overflow. This is automated coverage of the scanned states, not a guarantee for every interaction or physical device. Desktop and mobile hero screenshots were visually inspected. The date-picker validation focus and error announcement were checked separately after its final accessibility change.
- 11 Linux container checks passed, including worker-stop/upload/restart recovery and public content/media persistence after restarting the web container. SVG text rasterization passed with installed fallback fonts and a writable font cache.
- Actual Docker HTTP submissions verified local franchise enquiry retention, duplicate suppression, multipart user registration, the administrator enquiries page and worker/storage status. Local delivery captured the requests without contacting providers.
- Native encrypted backup/restore verified 50 entries, 114 revisions, 10 media records, seven users, three enquiries and all 30 media files. A separate Linux Docker restore verified 116 entries, 228 revisions, 59 media records, eight users, one enquiry and all 177 media files. Recovery databases were separate from the active applications; the Docker recovery database and scratch files were removed after verification.

Private evidence is under `.local/fixes-*.log`, `.local/fixes-browser.json`, `.local/fixes-forms-browser.json`, `.local/fixes-recovery.json`, `.local/fixes-docker-recovery.json`, `.local/verification-result.json` and `.local/container-verification.json`.

The Docker review includes repository logos/locations plus clearly marked fictional demo blogs, client stories, news, testimonials and hero posters in different workflow states. Admin/editor/author, disabled and invited sample accounts are recorded privately in `.local/docker-demo-accounts.json`. A deliberately failed demo media item is available to exercise Retry; it is labeled as a simulation. Generated solid-color persistence-test logos were archived after verification. Existing local project content was preserved.
