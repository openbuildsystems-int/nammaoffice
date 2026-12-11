# Release readiness audit — 4 October 2026

> Policy update: the historical independent-review requirements below are superseded for admin and super admin authors/generators. They can now explicitly approve their own proposals; employee self-review remains prohibited. See the [current proposal workflow](./proposal-approval-workflow.md).

Scope: employee proposal creation, independent administrator review, account and module permissions, email queue reliability, PDF generation, content management, public pages, forms, image loading and recovery. The production domain has not been changed.

## Current status

The automated application checks pass after five fixes, now deployed to staging as `20261004-release-audit`. Production sign-off remains pending the real account configuration, inbox delivery and hosted-form acceptance checks below.

## Test environments

- A newly created local PostgreSQL verification database and production-mode Next server, with fictional super-admin, admin and employee accounts and local mail.
- Separate Linux containers on the staging host, with dedicated database/media volumes, fictional credentials, local mail, an isolated network and private SSH tunnels. Existing staging data and accounts are not used for workflow mutations.
- Read-only checks against the public staging site and current server configuration.
- Browser automation used Chrome with desktop, tablet and phone viewport sizes. This audit does not claim Safari/Firefox or physical-device coverage.

## Completed checks

| Area | Evidence |
| --- | --- |
| Build/static analysis | Production build, ESLint, TypeScript and whitespace checks passed. Production dependency audit reported zero known vulnerabilities. |
| Browser journeys | Final full run: 76 passed, zero failures or skips. Three additional no-poster image failure/retry scenarios passed. |
| Unit tests | 78 passed, including the four Redis tests with a disposable local Redis container; no skips. |
| Content/media HTTP behavior | 125 checks passed. |
| Locations and SEO | 42 checks passed. |
| Public form handlers | 34 checks passed against mocked external endpoints, including validation and delivery failures. |
| Cross-page and account access | 119 checks passed. |
| Granular module permissions | 953 checks passed, including concurrent revocation. |
| Invitations/password/account mail | 80 local-outbox checks passed. |
| Auth/session edge cases | 65 checks passed: expired/tampered sessions, logout/revocation, CSRF, callback restrictions and escalation attempts. |
| Google account policy | 11 signed-token fixture checks passed. Real Google OAuth is not configured on staging. |
| Proposal permissions | 115 checks passed locally and in Linux. |
| Proposal workflow | 141 checks passed locally and in Linux, including employee submission, administrator rejection, correction, approval and PDF download. |
| Durable notifications | 100 checks passed with local outbox and a loopback Resend fixture. |
| PDF renderer | 42 renderer tests passed. Linux generated real five-page draft and approved PDFs; visual inspection checked fonts, symbols, tables, logo/map and watermark behavior. |
| Linux worker recovery | 15 checks passed: pending notifications survive worker downtime, deliver once after restart and remain delivered after another restart. |
| Poster publication | 19 selection and 43 simplified-poster HTTP checks passed. |
| Public staging | 45 desktop/mobile page visits, no broken main-page images, uncaught page errors or horizontal overflow. All five hosted forms loaded. |
| Backup recovery | Encrypted backup restored into a separate empty database: all 38 database tables and all 15 media files matched; active-database, wrong-key and nonempty-target guards passed. |

## Confirmed issues and fixes

- An unexpected Resend success response without a valid message ID could mark a notification as sent. It now requires review and cannot silently retry or report delivery. Regression checks cover both the adapter and durable queue.
- Hosted forms accepted resize messages without verifying the sending origin, iframe window or exact form ID. Those checks are now required; genuine fractional Zoho heights still work.
- Duplicate wrapper padding made hosted forms unnecessarily narrow on phones. Hosted forms use the available card width; native forms keep their padding.
- A disconnected image request can leave the installed Next image optimizer waiting forever for the same image variant. The audit reproduced the stream issue in both macOS and Linux and backported the [upstream response-socket fix](https://github.com/vercel/next.js/commit/dcbfff7789b84f39388228e6dab11456c446e269). Four regressions failed before and pass after: disconnected request, mid-transfer abort, HEAD request and concurrent/later cache consumers. The guarded install script patches both Next distributions for locked version 16.3.8; Docker applies it during dependency installation. Review and remove the backport when upgrading to a release containing the upstream fix.

- The local development outbox sorted filenames before limiting its results, so older proposal messages could hide fresh invitations. It now orders by creation time and applies recipient permissions before the 20-message limit. Both regression cases failed before and passed after; invitation acceptance and first staff login passed against the rebuilt app. This affects the local test outbox, not Resend delivery.

Several test fixtures also required maintenance: PostgreSQL count values are numeric, staff pages now expose more than one status region, initial verification accounts need configured independent heads, poster sizing uses viewport bounds, and repeat runs need unique test location URLs. These are recorded separately from application defects.

## Production gates requiring real configuration

- Staging currently has one active super admin and one eligible proposal head, with no active admin/employee accounts. Invite and activate the real employees. Configure another independent head if the super admin will create proposals.
- Resend is configured with `notify.nammaoffice.com`; its key is restricted from reading domain-management data. No real employee or approver inbox has yet been supplied for an actual submission/decision email test. Provider simulation and local outbox success do not prove inbox delivery.
- Public forms currently use hosted Zoho mode. Their pages/fields were checked without submission. Actual Zoho submission and downstream handling need controlled acceptance entries; do not switch to the dormant native forms without a separate integration check.
- Production cutover must use the production origin, correct sender, domain/proxy settings and backup/monitoring configuration. Staging deliberately sends `noindex, nofollow` and uses staging URLs.

## Final browser and staging results

The final complete browser run passed all 76 scenarios in 4.5 minutes. This includes employee generation, administrator rejection, corrected-version resubmission, approval and PDF download; comments; multiple heads; email tags; access revocation; content editing; invitation acceptance; and mobile poster/carousel behavior.

The final deployable Linux web image also passed all four image-cache regressions and rendered its login page. Earlier isolated Linux database-backed approval/PDF and worker-restart checks passed on the same workflow code. A final image-only probe deliberately had no database; its health endpoint correctly returned 503 and is not counted as database-health verification.

Staging is running release `20261004-release-audit`. The database-backed health endpoint, homepage and login return HTTP 200. Web and worker use the tested image IDs, Resend configuration remains valid, the removed provider is absent, and all 16 pre-existing account-access records are unchanged. The source manifest matches the release files. The previous release and a fresh database backup are retained for rollback.

After deployment, both desktop and phone hero images decoded, the full poster stayed within the viewport, and all five real hosted forms resized correctly, rejected unrelated messages and used 348 px at a 390 px viewport. The mobile menu opened, closed with Escape, and navigated to the actual About anchor while closing its overlay. There were no page errors or horizontal overflow. The worker heartbeat was one second old in the final configuration check.

The temporary local database/media and isolated Linux containers, volumes, network, tunnels and fictional credentials have been removed. The previous local verification configuration has been restored.

Private evidence is under `.local/release-audit/`; proposal-specific evidence is also under `.local/release-proposals/`.

## Existing sample proposal evidence

The ten sample variations were verified on 1 October: 14 versions, 28 five-page PDFs and 50 passing staging checks, including PDF downloads and approval gating. Today's 42 renderer checks and actual employee/admin workflows supplement that earlier evidence; this audit did not regenerate the sample collection.
