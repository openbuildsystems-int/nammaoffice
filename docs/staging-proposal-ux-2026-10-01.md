# Staging proposal UI and performance update — 1 October 2026

Deployed to https://staging.nammaoffice.com/admin/proposals.

## Changes

The proposal generator now uses the admin's existing navigation, a searchable proposal table with status filters and commercial values, a grouped form with a live price summary, and a document review screen with versions, decisions and history. Optional defaults are collapsed. Desktop and mobile layouts were inspected.

Login retains visible progress until navigation finishes and no longer sends a second router refresh. The overview and content lists receive their initial data with the server response. The content editor loads only when opened. Proposal requests run concurrently, form/detail/settings code loads on demand, mutations reuse their response, and searches are debounced. Content searches cancel older requests to prevent stale results replacing newer results. Sidebar navigation shows immediate feedback.

Proposal caches are scoped to each account, preventing data from one account appearing after another account signs in in the same tab. Server authorization, session revocation, proposal ownership, approval and private PDF checks remain enforced. PostgreSQL rate-limit timestamps are parsed as safe integers so retry headers use arithmetic rather than string concatenation; larger integers retain their exact values.

## Measurements

One Chrome browser run before and after deployment, from the same local machine to staging:

| Interaction | Before | After |
| --- | ---: | ---: |
| Sign-in click to overview heading | 9,377 ms | 820 ms |
| Sign-in click to overview data check | 9,682 ms | 1,130 ms |
| Proposal navigation to heading | 1,817 ms | 300 ms |
| Sign-in API response | 216 ms | 191 ms |

These are observed browser runs, not a latency guarantee. External asset transfer varied substantially; the VPS and PostgreSQL were lightly loaded.

| Initial route JavaScript, gzip | Before | After |
| --- | ---: | ---: |
| Overview | 393,058 B | 159,674 B |
| Content lists | 391,916 B | 161,007 B |
| Proposals | 224,275 B | 192,111 B |

Content-list baseline is the intermediate build before lazy-loading the editor. The overview and content-list payload reductions are approximately 59%.

## Samples

Added ten clearly labeled fictional proposals, all visible in the active list: five pending approval, four approved and one rejected. They span 5–120 seats, different rates, terms, deposits, amenities, requirements and dates. Revision scenarios produce 14 versions and 28 five-page PDF files. Every PDF header was verified on staging, and the live checks exercised draft previews, approved documents and denial of unapproved clean PDFs.

The idempotent seed skips existing deterministic sample IDs and preserves edited samples and real proposals. It does not change commercial settings, real numbering or send mail. See [sample instructions](./proposal-samples.md).

## Validation

- Production build, TypeScript and focused ESLint passed.
- 51 unit tests passed; 4 legacy Redis tests were skipped.
- 123 CMS HTTP checks, 119 access checks and 111 proposal/RBAC checks passed.
- 13 browser scenarios passed across the proposal workflow, account cache privacy, browser history, login progress, content search races, admin layout, media and existing public-content behavior. A new search test initially matched Next's route announcement as an error; its assertion was scoped to the main content and passed on rerun.
- 50 live staging checks passed, with no browser errors.
- Temporary staging verification account disabled and its sessions revoked after verification.

## Deployment and rollback

Current release: `/srv/nammaoffice-releases/20261001-proposal-ux-performance`.

Previous release retained: `/srv/nammaoffice-releases/20261001-rbac-proposals`.

Backup directory: `/srv/nammaoffice-backups/20261001-before-proposal-ux` contains consistent database dumps, the private environment backup and previous image IDs. Previous images are also tagged `nammaoffice-web:before-proposal-ux-20261001` and `nammaoffice-worker:before-proposal-ux-20261001`.

This release requires no new schema migration. An application rollback can preserve current database activity and the samples. Do not restore a database dump over subsequent user changes without reviewing them.
