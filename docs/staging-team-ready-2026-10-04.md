# Staging team reset and SEO — 4 October 2026

> Policy update: the historical independent-review requirements below are superseded for admin and super admin authors/generators. They can now explicitly approve their own proposals; employee self-review remains prohibited. See the [current proposal workflow](./proposal-approval-workflow.md).

Release `20261004-team-ready` is deployed at https://staging.nammaoffice.com. Production has not been changed.

## Account cleanup and retained content

The staging authentication database now contains one account: `praveen@openbuildsystems.com`, an active super administrator. Fifteen other accounts and their credentials, sessions and account-bound invitation/reset tokens were removed. Praveen's authentication records were compared inside the cleanup transaction and remained unchanged.

All existing proposals, logos, locations and uploaded media were retained:

| Retained data | Count |
| --- | ---: |
| Proposals, including samples and the archived verification proposal | 11 |
| Proposal versions | 15 |
| Stored proposal PDF files | 30 |
| Proposal events / comments | 27 / 9 |
| Logo records, including the existing trashed logo | 38 |
| Published location records | 10 |
| Uploaded media records / physical files | 39 / 117 |

The inventory contained no dummy blog, news, testimonial or case-study entries. The user-uploaded homepage poster titled **test** remains in place pending the owner's answer about removing that artwork. All logos retain their existing publication/trash state. Proposal samples remain intentionally available.

Migration `017-content-actors.sql` separates historical identity labels from login accounts. Six identity records remain necessary for existing authorship and audit history; these grant no login, role or module access. Existing ownership and proposal data were not reassigned. Historical names remain visible in audit and revision views.

The cleanup first ran against staging with a full rollback. The committed transaction verified SHA-256 fingerprints of every row in 19 protected tables, including all PDF bytes, CMS records, discussion, revisions, audit and configuration. Every protected table was unchanged. A separate read-only check confirmed the final account and content counts. All 117 uploaded files also match the pre-cleanup backup byte for byte.

The database/media backup and previous container images are retained on the server at `/srv/nammaoffice-backups/20261004-before-team-ready`. Recovery was separately rehearsed against an isolated local database: all 39 tables and 15 local fixture media files matched, and all three restore safety guards passed.

## Homepage and SEO

The hero and poster use the same 1280-pixel maximum container and responsive horizontal padding as the navigation. The background carousel, complete poster fitting, controls and short-landscape spacing remain available. Local and live visual checks passed for desktop, tablet, phone and landscape layouts. Live content edges match the menu at 1920, 1440, 1024, 768, 390, 320 and 844-pixel widths. All 92 page images decoded at every size; carousel transitions worked and no horizontal overflow, page errors or HTTP errors were detected.

The technical SEO audit corrected runtime indexing controls, canonical/social metadata, image alternatives, published location counts and business schema, current sitemap content and dates, operational-form indexing, and links to empty resource sections. Staging remains noindex. See [the SEO audit](seo-audit-2026-10-04.md) for findings, official references and production handoff requirements.

## Verification

| Check | Result |
| --- | --- |
| Production Next.js and Docker builds | Passed |
| Full TypeScript, ESLint and whitespace checks | Passed |
| Unit regression suite | 84 passed; no skips |
| Historical identity/account deletion checks | 27 passed |
| Guarded account-cleanup rehearsal assertions | 11 passed |
| CMS HTTP checks | 125 passed |
| Location / granular access / authentication HTTP checks | 42 / 953 / 65 passed |
| Proposal / approval / notification HTTP checks | 115 / 141 / 100 passed |
| Local hero/image/carousel browser scenarios | 10 passed |
| Final employee approval workflow and admin performance browser scenarios | 7 passed |
| Local rendered SEO crawl | 607 passed across 35 pages |
| Live staging rendered SEO crawl | 574 passed across 31 pages; 24 sitemap URLs |
| Live hero alignment, poster fit, images and carousel | All seven viewport sizes passed |
| Live account/content checks, media fingerprints, health, homepage and login | Passed |

The final seven browser scenarios include employee creation, administrator rejection, corrected regeneration, approval, PDF download, multiple module heads, notification-copy tags, comment retry, version-bound decisions and prevention of self-approval. Tests use isolated local users and captured email; no real emails or public forms were submitted.

The broader HTTP suites ran before the final two changes that preserve historical names in audit/revision joins. Those final joins passed the 27 dedicated history checks and the final production build/browser run. An optional repeat of the initial CMS suite stopped at a previously disabled fixture account; that suite intentionally leaves this account disabled and is not repeatable on the same fixture without resetting it. This does not replace its completed 125-check run.

The first live layout probe timed out while intercepting every browser request. Its tiny asset responses clustered after roughly 32 seconds. Three fresh contexts without this broad interception loaded working controls in 4.09–5.88 seconds, with valid HTTP/2 JavaScript responses and no browser errors. The complete seven-size run then passed, with external control-readiness timings ranging from 3.51–11.73 seconds. The same JavaScript asset responded from the server in 0.022 seconds and from the testing machine in 0.240 seconds, with transfer times of 0.028 and 2.051 seconds respectively. These observations show variable network transfer and do not establish a fast-load or Core Web Vitals guarantee. The initial timeout and all measurements are retained in the evidence rather than counted as successful tests.

## Team setup and production handoff

Invite the real team through Users and configure module access. Praveen remains the sole proposal head. New proposals require an independent eligible reviewer, so add another head before Praveen generates proposals. Once employees are invited, their proposals can route to Praveen for review.

Resend remains configured on staging, with an empty proposal notification queue and a current worker heartbeat. This release does not claim live inbox delivery testing. Search Console submission, Business Profile ownership and production indexing checks remain tasks for production cutover; technical changes cannot guarantee search rankings.

Private evidence is retained under `.local/team-ready/`, `.local/fresh-start/`, `.local/hero-nav-alignment/` and `.local/seo-audit/`.
