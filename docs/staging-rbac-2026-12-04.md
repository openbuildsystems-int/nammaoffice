# Explicit module access and staging cleanup — 4 December 2026

Deployed at https://staging.nammaoffice.com. Release: `/srv/nammaoffice-releases/20261204-explicit-rbac`. Previous release: `/srv/nammaoffice-releases/20261021-workflows`. The separate production website/container was not changed.

## Access policy

Only a super admin has automatic access to every module and can invite/manage users, change roles and grant/revoke modules. In **Settings → Team & access → Edit access**, the super admin can assign Proposal generator, Reimbursements, AI Review and the existing website modules to an admin or staff account. Admins can manage settings inside their granted modules; an admin role alone no longer grants access. Account security remains available without module grants.

Existing explicit grants, all six staff accounts, passwords and roles were preserved. The four existing admin accounts currently have no explicit grants and therefore land on Account security until the super admin selects their modules. The existing staff Proposal generator grant was retained. Migration `024-explicit-module-access.sql` revoked non-super-admin sessions so the policy applies immediately.

Approval and finance responsibilities are separate from module access. Reviewer/sharing lists require active accounts with the corresponding grant. Page, API and private document checks enforce the same policy. Mutations recheck permissions under a lock, including actions queued before revocation. Queued AI work is cancelled before a provider call when its uploader loses access; notifications exclude ineligible reimbursement recipients. Last-super-admin protections remain in place.

## Data cleanup

A full database/media backup and previous images were retained at `/srv/nammaoffice-backups/20261204-before-explicit-rbac`; a second database dump captured the stopped state at cutover. Cleanup was rehearsed on a restored staging database and verified by row fingerprints across 34 protected tables before being applied live.

Removed exactly 12 identified dummy proposals: ten `SAMPLE-2026-*` records, the archived `STAGING VERIFICATION — RBAC release` record and `test company`. Their 19 versions, 38 PDF files, 34 proposal events, 9 comments and 7 notification rows were removed. The operation has a separate audit entry; general audit history remains intact. Reference counters were not reset.

Preserved all three real proposals (Mighty Scale and the two B&C records), all six accounts, all nine location records and all 68 premium addons, including their settings and prices. The additional active SS Tower record created after the original import was retained along with its inactive imported preset. There were no reimbursement claims or AI review records on staging to remove. No demonstration seed was run.

## Verification

- Workspace unit tests: 189 passed; four unrelated external-service cases skipped. The isolated staging source passed its 185 unit tests.
- TypeScript and affected-file ESLint passed. Local standalone and Linux Docker builds passed.
- Proposal HTTP/RBAC: 113 checks; approval/version/discussion: 264; durable notifications: 161.
- Reimbursement workflow, privacy, files and payment: 319 checks; notification recovery: 27.
- AI Review: 184 checks with injected provider responses, including no provider call after revocation.
- Explicit module RBAC: 147 checks, including grant isolation, admin restrictions, private evidence and a queued mutation racing access revocation.
- Additional cross-page/API access: 122 checks; authentication/session edge cases: 65.
- 21 selected browser scenarios passed, including module grants at 320/390/1440px, both reimbursement routes, addon price inheritance, immutable cloning and navigation. Mobile screenshots were reviewed.
- Live accounts: 103 checks for all six existing accounts, repeated through the public HTTPS hostname. Ten additional anonymous HTTPS checks passed. Temporary verification sessions were deleted; no temporary staff accounts were created.
- Web health, worker heartbeat and post-release logs passed; no runtime errors were observed. The restored rehearsal database was removed.

Early harness issues were corrected: the isolated build needed its own Next.js tracing root, the mail test needed a running local worker and a realistic polling window, and a browser test wrote evidence into a pre-existing folder. These were verification setup issues; the final checks passed. AI responses and all test emails remained local. Staging verification did not submit claims, create proposals, call an LLM or send test email.

## Configuration for real use

Reimbursement departments remain inactive until the super admin grants module access and the confirmed department heads/finance users are assigned. The existing AI provider setting is disabled; enabling it requires the intended provider credentials. No staff assignments or provider keys were guessed.

This initial release included the staging baseline plus RBAC, but omitted the local SheRise, iShoot, Opportunities and Explore-menu changes. The user clarified that these belonged in the deployment. The subsequent [complete site release](staging-full-site-2026-12-04.md) includes them and preserves this RBAC policy and cleanup. The Opportunities migration's grant constraint was made compatible with the new grants. The initial source manifest, build logs, rehearsal, cleanup and live-check evidence remain with the private backup and in `.local/staging-rbac-2026-12-04/`.

Prefer repairing forward for recovery. Returning to the previous application would restore its broad implicit admin access and default staff access, even though the database still supports the new grants. Do not restore an old database over subsequent business activity.
